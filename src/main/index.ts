import { app, BrowserWindow, dialog, globalShortcut, ipcMain, screen, shell, WebContentsView } from 'electron';
import { Menu, nativeImage, Tray } from 'electron';
import type * as Electron from 'electron';
import type {
  BrowserWindowConstructorOptions,
  HandlerDetails,
  Rectangle,
  WindowOpenHandlerResponse
} from 'electron';
import { randomUUID } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppSettingsStore } from './services/appSettingsStore';
import { AgentSettingsStore } from './services/agentSettingsStore';
import { AgentConversationStore } from './services/agentConversationStore';
import { AgentConversationService } from './services/agentConversationService';
import type { AgentConversationRunContext } from './services/agentConversationService';
import { createDocumentPreview } from './services/documentPreview';
import { sanitizeHotkeySettings } from './services/hotkeySettings';
import { ProjectFileStore } from './services/projectFileStore';
import { createProjectSharePackage } from './services/projectSharePackage';
import { askProjectAgent, selectAgentContextDocuments } from './services/projectAgent';
import {
  parseAddLocalDirectoryInput,
  parseAddLocalDocumentInput,
  parseAskAgentInput,
  parseCreateProjectInput,
  parseInspectDroppedPathInput,
  parseSendAgentConversationMessageInput
} from './services/ipcValidation';
import {
  extractOnlineDocumentTextFromLoadedPage,
  readOnlineDocumentText
} from './services/onlineDocumentReader';
import { onlineDocumentSessionService } from './services/onlineDocumentSessionService';
import {
  createSimpleModeDockWindowOptions,
  getSimpleModeDockBounds,
  getSimpleModeDockProjectLabel
} from './simpleModeDockWindow';
import { applyMainWindowLayoutMode } from './windowLayoutMode';
import { createMainWindowOptions, mainWindowBoundsForLayoutMode } from './windowOptions';
import {
  ONLINE_DOCUMENT_USER_AGENT,
  ONLINE_DOCUMENT_WEBVIEW_PARTITION,
  isAllowedOnlineDocumentAuthenticationNavigation,
  isAllowedOnlineDocumentReaderNavigation,
  shouldOpenOnlineDocumentAuthWindow,
  shouldUseOnlineDocumentNativeView
} from '../shared/onlinePreview';
import { AGENT_PROVIDER_PRESETS } from '../shared/agentProviders';
import type {
  AddOnlineDocumentInput,
  AddRemoteDirectoryInput,
  AppLayoutSettings,
  AgentConversationUpdateEvent,
  CancelAgentConversationRunInput,
  CreateAgentConversationInput,
  CreateDirectoryInput,
  DeleteAgentConversationInput,
  DocumentItem,
  EditAgentConversationMessageInput,
  HotkeySettings,
  OnlineDocumentAuthEvent,
  OnlineDocumentAuthState,
  OnlineDocumentViewBounds,
  RenameDirectoryInput,
  RenameDocumentInput,
  RenameAgentConversationInput,
  MoveDocumentInput,
  SimpleModeDockAction,
  SimpleModeDockMoveDelta,
  SimpleModeDockSnapshot,
  SimpleModeDockSnapshotInput,
  UpdateAgentSettingsInput
} from '../shared/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

type SimpleModeDockOptions = {
  hideMainWindow?: boolean;
};

const projectStore = new ProjectFileStore();
let settingsStore: AppSettingsStore;
let agentSettingsStore: AgentSettingsStore;
let agentConversationService: AgentConversationService;
let mainWindow: BrowserWindow | null = null;
let simpleModeDockWindow: BrowserWindow | null = null;
let appTray: Tray | null = null;
let isQuittingFromTray = false;
let simpleModeDockWindowLoadPromise: Promise<void> | null = null;
let onlineDocumentView: WebContentsView | null = null;
let onlineDocumentViewWindow: BrowserWindow | null = null;
let onlineDocumentViewUrl: string | null = null;
let onlineDocumentViewLoadedTargetUrl: string | null = null;
let onlineDocumentViewVisibleRequested = false;
let onlineDocumentViewIsNavigating = false;
let onlineDocumentViewNavigationVersion = 0;
const allowedAgentOnlineOriginsByConversation = new Map<string, Map<string, Set<string>>>();
const SIMPLE_MODE_DOCK_DELAY_MS = 450;
const SIMPLE_MODE_DOCUMENT_OPEN_DOCK_SUPPRESSION_MS = 3000;
const SIMPLE_MODE_MINIMIZE_DOCK_FOCUS_SUPPRESSION_MS = 1200;
const SIMPLE_MODE_RESTORE_REPAINT_DELAY_MS = 80;
const SIMPLE_MODE_DOCK_SLIDE_IN_DURATION_MS = 160;
const SIMPLE_MODE_DOCK_SLIDE_OUT_DURATION_MS = 220;
const SIMPLE_MODE_DOCK_SLIDE_STEP_MS = 8;
const SIMPLE_MODE_DOCK_STRIP_REVEAL_DELAY_MS = 60;
const SIMPLE_MODE_DOCK_STRIP_FADE_DURATION_MS = 90;
let currentLayoutMode: AppLayoutSettings['mode'] = 'normal';
let simpleModeEdgeSnapEnabled = true;
let simpleModeDocked = false;
let simpleModeDockInProgress = false;
let simpleModeDockRestoreBounds: Rectangle | null = null;
let simpleModeDockTimer: ReturnType<typeof setTimeout> | null = null;
let simpleModeDockSlideToken = 0;
let simpleModeDocumentOpenDockSuppressedUntil = 0;
let simpleModeMinimizeDockFocusSuppressedUntil = 0;
let simpleModeDockSnapshot: SimpleModeDockSnapshot = createSimpleModeDockSnapshot({
  projectName: null,
  errorMessage: null
});

function createSimpleModeDockSnapshot(input: SimpleModeDockSnapshotInput): SimpleModeDockSnapshot {
  const projectName = input.projectName?.trim() || null;
  const errorMessage = input.errorMessage?.trim() || null;

  return {
    projectName,
    projectLabel: getSimpleModeDockProjectLabel(projectName),
    errorMessage
  };
}

function loadRendererEntry(window: BrowserWindow, entryFileName: 'index.html' | 'dock.html'): Promise<void> {
  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) {
    if (entryFileName === 'index.html') {
      return window.loadURL(process.env.ELECTRON_RENDERER_URL);
    }

    const baseUrl = process.env.ELECTRON_RENDERER_URL.endsWith('/')
      ? process.env.ELECTRON_RENDERER_URL
      : `${process.env.ELECTRON_RENDERER_URL}/`;
    return window.loadURL(new URL(entryFileName, baseUrl).toString());
  }

  return window.loadFile(join(__dirname, '../renderer', entryFileName));
}

function getTrayIconPath(): string {
  if (app.isPackaged) {
    return join(process.resourcesPath, 'icon.ico');
  }

  return join(__dirname, '../../build/icon.ico');
}

function showMainWindowFromTray(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    mainWindow = ensureMainWindowForLayoutMode(currentLayoutMode);
    return;
  }

  if (currentLayoutMode === 'simple') {
    expandSimpleModeWindow(true);
    return;
  }

  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.show();
  mainWindow.focus();
}

function destroyAppTray(): void {
  if (!appTray) {
    return;
  }

  appTray.destroy();
  appTray = null;
}

async function authorizeAgentOnlineOrigin(
  projectId: string,
  conversationId: string,
  origin: string,
  providerId: string,
  providerBaseUrl: string,
  providerLabel: string,
  parentWindow: BrowserWindow | null,
  signal?: AbortSignal
): Promise<boolean> {
  if (signal?.aborted) {
    throw new Error('智能问答已取消');
  }
  const conversationKey = JSON.stringify([projectId, conversationId]);
  const providerKey = JSON.stringify([providerId, providerBaseUrl]);
  const allowedOrigins = allowedAgentOnlineOriginsByConversation.get(conversationKey)?.get(providerKey);
  if (allowedOrigins?.has(origin)) {
    return true;
  }

  const options: Electron.MessageBoxOptions = {
    type: 'question',
    title: '允许读取在线文档',
    message: `允许 ProjectDocs 读取 ${origin} 中当前账号有权访问的页面正文吗？`,
    detail: `本授权仅对当前问答会话、${providerLabel} 和该站点来源生效。读取到的正文会与本地项目内容一起发送到 ${providerLabel}。不会读取密码、Cookie、令牌、隐藏表单、跨域 iframe 或关联页面。`,
    buttons: ['暂不读取', '允许本次会话读取'],
    defaultId: 1,
    cancelId: 0,
    noLink: true
  };
  const result = parentWindow
    ? await dialog.showMessageBox(parentWindow, options)
    : await dialog.showMessageBox(options);
  if (signal?.aborted) {
    throw new Error('智能问答已取消');
  }
  if (result.response !== 1) {
    return false;
  }
  let providerOrigins = allowedAgentOnlineOriginsByConversation.get(conversationKey)?.get(providerKey);
  if (!providerOrigins) {
    providerOrigins = new Set<string>();
    const providerAuthorizations = allowedAgentOnlineOriginsByConversation.get(conversationKey)
      ?? new Map<string, Set<string>>();
    providerAuthorizations.set(providerKey, providerOrigins);
    allowedAgentOnlineOriginsByConversation.set(conversationKey, providerAuthorizations);
  }
  providerOrigins.add(origin);
  return true;
}

function clearAgentOnlineAuthorizations(projectId: string, conversationId: string): void {
  allowedAgentOnlineOriginsByConversation.delete(JSON.stringify([projectId, conversationId]));
}

function quitFromTray(): void {
  isQuittingFromTray = true;
  globalShortcut.unregisterAll();
  destroyAppTray();
  app.exit(0);
}

function ensureAppTray(): Tray {
  if (appTray) {
    return appTray;
  }

  appTray = new Tray(nativeImage.createFromPath(getTrayIconPath()));
  appTray.setToolTip('项目文档管理');
  appTray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '显示主窗口', click: showMainWindowFromTray },
      { type: 'separator' },
      { label: '退出', click: quitFromTray }
    ])
  );
  appTray.on('click', showMainWindowFromTray);
  appTray.on('double-click', showMainWindowFromTray);
  return appTray;
}

function createWindow(mode: AppLayoutSettings['mode'] = 'normal'): BrowserWindow {
  currentLayoutMode = mode;
  mainWindow = new BrowserWindow(createMainWindowOptions(__dirname, 'preload/index.mjs', mode));
  mainWindow.setMenu(null);
  mainWindow.on('focus', handleMainWindowFocus);
  mainWindow.on('blur', handleMainWindowBlur);
  mainWindow.on('minimize', handleMainWindowMinimize);
  mainWindow.on('close', handleMainWindowClose);

  void loadRendererEntry(mainWindow, 'index.html').catch((error) => {
    console.warn('Failed to load main renderer:', error);
  });

  mainWindow.on('closed', () => {
    clearSimpleModeDockTimer();
    simpleModeDocked = false;
    simpleModeDockRestoreBounds = null;
    hideOnlineDocumentView(mainWindow);
    if (simpleModeDockWindow && !simpleModeDockWindow.isDestroyed()) {
      simpleModeDockWindow.close();
    }
    mainWindow = null;
  });

  return mainWindow;
}

function ensureMainWindowForLayoutMode(mode: AppLayoutSettings['mode'] = 'normal'): BrowserWindow {
  if (mainWindow && !mainWindow.isDestroyed()) {
    currentLayoutMode = mode;
    return mainWindow;
  }

  return createWindow(mode);
}

function handleMainWindowClose(event: Electron.Event): void {
  if (isQuittingFromTray) {
    return;
  }

  event.preventDefault();
  if (currentLayoutMode === 'simple' && simpleModeEdgeSnapEnabled) {
    hideOnlineDocumentView(mainWindow);
    void dockMainWindowToEdge();
    return;
  }

  clearSimpleModeDockTimer();
  simpleModeDocked = false;
  simpleModeDockRestoreBounds = null;
  hideOnlineDocumentView(mainWindow);
  if (simpleModeDockWindow && !simpleModeDockWindow.isDestroyed()) {
    simpleModeDockWindow.hide();
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.hide();
  }
}

function handleOnlineDocumentWindowOpen(
  window: BrowserWindow,
  details: HandlerDetails
): WindowOpenHandlerResponse {
  if (shouldOpenOnlineDocumentAuthWindow(details.url)) {
    const targetDocumentUrl = onlineDocumentViewUrl;
    if (
      !targetDocumentUrl
      || !isAllowedOnlineDocumentAuthenticationNavigation(targetDocumentUrl, details.url)
    ) {
      sendOnlineDocumentAuthEvent(window, {
        type: 'auth-failed',
        url: details.url,
        reason: '认证地址与当前在线文档平台不一致'
      });
      return { action: 'deny' };
    }
    return {
      action: 'allow',
      outlivesOpener: true,
      createWindow: (options) => createOnlineDocumentAuthWindow(
        window,
        options,
        details.url,
        targetDocumentUrl
      ).webContents
    };
  }

  window.webContents.send('online-document:open-in-current-view', details.url);
  loadOnlineDocumentViewUrl(window, details.url);
  return { action: 'deny' };
}

function clearSimpleModeDockTimer(): void {
  if (simpleModeDockTimer) {
    clearTimeout(simpleModeDockTimer);
    simpleModeDockTimer = null;
  }
}

function suppressSimpleModeDocumentOpenDock(): void {
  simpleModeDocumentOpenDockSuppressedUntil = Date.now() + SIMPLE_MODE_DOCUMENT_OPEN_DOCK_SUPPRESSION_MS;
  clearSimpleModeDockTimer();
}

function isSimpleModeDocumentOpenDockSuppressed(): boolean {
  return Date.now() < simpleModeDocumentOpenDockSuppressedUntil;
}

function suppressSimpleModeMinimizeDockFocus(): void {
  simpleModeMinimizeDockFocusSuppressedUntil = Date.now() + SIMPLE_MODE_MINIMIZE_DOCK_FOCUS_SUPPRESSION_MS;
  clearSimpleModeDockTimer();
}

function isSimpleModeMinimizeDockFocusSuppressed(): boolean {
  return Date.now() < simpleModeMinimizeDockFocusSuppressedUntil;
}

function repaintMainWindowAfterDockRestore(window: BrowserWindow): void {
  const repaint = (): void => {
    if (window.isDestroyed() || window.webContents.isDestroyed() || !window.isVisible()) {
      return;
    }

    forceMainWindowNativeResize(window);
    window.webContents.invalidate();
    if (window.webContents.isLoading()) {
      window.webContents.once('did-finish-load', repaint);
      return;
    }

    void window.webContents
      .executeJavaScript("window.dispatchEvent(new Event('resize'));", true)
      .catch((error) => {
        console.warn('Failed to force main window repaint after dock restore:', error);
      });
  };

  repaint();
  setTimeout(() => {
    repaint();
  }, SIMPLE_MODE_RESTORE_REPAINT_DELAY_MS);
}

function forceMainWindowNativeResize(window: BrowserWindow): void {
  const bounds = window.getBounds();
  const [minimumWidth] = window.getMinimumSize();
  const nudgedWidth = bounds.width > minimumWidth ? bounds.width - 1 : bounds.width + 1;
  window.setBounds({ ...bounds, width: nudgedWidth });
  window.setBounds(bounds);
}

function emitSimpleModeDockState(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }

  mainWindow.webContents.send('window:simple-mode-dock-state-changed', simpleModeDocked);
}

function emitSimpleModeDockSnapshot(): void {
  if (!simpleModeDockWindow || simpleModeDockWindow.isDestroyed()) {
    return;
  }

  simpleModeDockWindow.webContents.send('window:simple-mode-dock-snapshot-changed', simpleModeDockSnapshot);
}

function isMainWindowSender(event: Electron.IpcMainInvokeEvent): boolean {
  const senderWindow = BrowserWindow.fromWebContents(event.sender);
  return Boolean(mainWindow && !mainWindow.isDestroyed() && senderWindow === mainWindow);
}

function assertMainWindowAgentRequest(event: Electron.IpcMainInvokeEvent): void {
  if (!isMainWindowSender(event)) {
    throw new Error('非法智能问答会话请求');
  }
}

/**
 * 智能问答读取在线文档：优先复用应用内在线预览里已登录、已渲染的页面
 * （URL 身份由 extractOnlineDocumentTextFromLoadedPage 校验），失败时回退到
 * 隐藏沙箱读取窗口，由它给出统一的失败原因。
 */
async function readAgentOnlineDocument(
  document: DocumentItem,
  signal?: AbortSignal
): Promise<Awaited<ReturnType<typeof readOnlineDocumentText>>> {
  const view = onlineDocumentView;
  if (
    document.url
    && view
    && !view.webContents.isDestroyed()
    && onlineDocumentViewLoadedTargetUrl
    && onlineDocumentViewLoadedTargetUrl === onlineDocumentViewUrl
  ) {
    try {
      const previewResult = await extractOnlineDocumentTextFromLoadedPage(view.webContents, document.url);
      if (previewResult) {
        return previewResult;
      }
    } catch (error) {
      console.warn('Failed to read online document from the preview view:', error);
    }
  }

  return readOnlineDocumentText(document, signal);
}

/**
 * Builds the run context shared by the send and edit handlers, wiring an `onUpdate`
 * callback that pushes incremental conversation snapshots to the renderer over the
 * `agent:conversations:update` channel so streaming tokens and steps appear live.
 */
async function createAgentConversationRunContext(
  event: Electron.IpcMainInvokeEvent,
  projectId: string,
  conversationId: string
): Promise<AgentConversationRunContext> {
  const details = await projectStore.loadProject(projectId);
  const conversation = await agentConversationService.get(projectId, conversationId);
  selectAgentContextDocuments(details, conversation.contextSelections);
  const settings = await agentSettingsStore.getSettings();
  const apiKey = await agentSettingsStore.getApiKey();
  const providerLabel = AGENT_PROVIDER_PRESETS[settings.provider].label;
  const parentWindow = BrowserWindow.fromWebContents(event.sender);
  return {
    details,
    model: {
      baseUrl: settings.baseUrl,
      model: settings.model,
      apiKey
    },
    runtime: {
      authorizeOnlineOrigin: (origin, signal) => authorizeAgentOnlineOrigin(
        details.project.id,
        conversationId,
        origin,
        settings.provider,
        settings.baseUrl,
        providerLabel,
        parentWindow,
        signal
      ),
      readOnlineDocument: readAgentOnlineDocument
    },
    onUpdate: (updated) => {
      if (event.sender.isDestroyed()) {
        return;
      }
      const payload: AgentConversationUpdateEvent = { conversation: updated };
      event.sender.send('agent:conversations:update', payload);
    }
  };
}

function isSimpleModeDockWindowSender(event: Electron.IpcMainInvokeEvent): boolean {
  const senderWindow = BrowserWindow.fromWebContents(event.sender);
  return Boolean(simpleModeDockWindow && !simpleModeDockWindow.isDestroyed() && senderWindow === simpleModeDockWindow);
}

function ensureSimpleModeDockWindow(): BrowserWindow | null {
  if (simpleModeDockWindow && !simpleModeDockWindow.isDestroyed()) {
    return simpleModeDockWindow;
  }

  simpleModeDockWindow = new BrowserWindow(createSimpleModeDockWindowOptions(__dirname, 'preload/index.mjs'));
  simpleModeDockWindow.setMenu(null);
  simpleModeDockWindow.on('closed', () => {
    simpleModeDockWindow = null;
    simpleModeDockWindowLoadPromise = null;
    if (simpleModeDocked) {
      simpleModeDocked = false;
      if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
        mainWindow.show();
      }
      emitSimpleModeDockState();
    }
  });
  simpleModeDockWindowLoadPromise = loadRendererEntry(simpleModeDockWindow, 'dock.html').then(() => {
    emitSimpleModeDockSnapshot();
  });
  return simpleModeDockWindow;
}

async function showSimpleModeDockWindow(sourceBounds: Rectangle): Promise<boolean> {
  const dockWindow = ensureSimpleModeDockWindow();
  if (!dockWindow || dockWindow.isDestroyed() || !simpleModeDockWindowLoadPromise) {
    return false;
  }

  const display = screen.getDisplayMatching(sourceBounds);
  dockWindow.setBounds(getSimpleModeDockBounds(sourceBounds, display.workArea));

  try {
    await simpleModeDockWindowLoadPromise;
  } catch (error) {
    console.warn('Failed to load simple mode dock renderer:', error);
    return false;
  }

  if (dockWindow.isDestroyed()) {
    return false;
  }

  dockWindow.setOpacity(0);
  dockWindow.showInactive();
  // showInactive 不会提升 Z 序：显式抬到高置顶层级，避免被其他置顶窗口遮挡。
  dockWindow.setAlwaysOnTop(true, 'screen-saver');
  dockWindow.moveTop();
  await new Promise((resolve) => setTimeout(resolve, SIMPLE_MODE_DOCK_STRIP_REVEAL_DELAY_MS));
  const fadeStartedAt = Date.now();
  for (;;) {
    if (dockWindow.isDestroyed()) {
      return false;
    }

    const fadeProgress = Math.min(1, (Date.now() - fadeStartedAt) / SIMPLE_MODE_DOCK_STRIP_FADE_DURATION_MS);
    dockWindow.setOpacity(fadeProgress);
    if (fadeProgress >= 1) {
      return true;
    }
    await waitForDockSlideStep();
  }
}

function moveSimpleModeDockAlongEdge(deltaY: number): void {
  const dockWindow = simpleModeDockWindow;
  if (!dockWindow || dockWindow.isDestroyed() || !simpleModeDocked || !Number.isFinite(deltaY)) {
    return;
  }

  const currentBounds = dockWindow.getBounds();
  const display = screen.getDisplayMatching(currentBounds);
  const maxY = display.workArea.y + Math.max(0, display.workArea.height - currentBounds.height);
  const x = display.workArea.x;
  const y = Math.max(display.workArea.y, Math.min(currentBounds.y + deltaY, maxY));
  dockWindow.setBounds({ x, y, width: currentBounds.width, height: currentBounds.height });
  dockWindow.moveTop();
}

function waitForDockSlideStep(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, SIMPLE_MODE_DOCK_SLIDE_STEP_MS));
}

function getSimpleModeDockEdgeHiddenBounds(bounds: Rectangle, workArea: Rectangle): Rectangle {
  return { ...bounds, x: workArea.x - bounds.width + 1 };
}

function isRectOnAnotherDisplay(rect: Rectangle, currentDisplay: Electron.Display): boolean {
  return screen.getAllDisplays().some((display) => {
    if (display.id === currentDisplay.id) {
      return false;
    }

    const bounds = display.bounds;
    return (
      rect.x < bounds.x + bounds.width &&
      rect.x + rect.width > bounds.x &&
      rect.y < bounds.y + bounds.height &&
      rect.y + rect.height > bounds.y
    );
  });
}

function cancelSimpleModeDockSlide(): number {
  simpleModeDockSlideToken += 1;
  return simpleModeDockSlideToken;
}

type DockSlideEasing = 'slide-in' | 'slide-out';
type DockSlideFade = 'in' | 'out';

function easeDockSlideProgress(progress: number, easing: DockSlideEasing): number {
  if (easing === 'slide-in') {
    return progress * progress * (3 - 2 * progress);
  }

  return 1 - (1 - progress) ** 4;
}

async function slideMainWindowHorizontally(
  window: BrowserWindow,
  fromBounds: Rectangle,
  toX: number,
  easing: DockSlideEasing,
  durationMs: number,
  fade?: DockSlideFade
): Promise<void> {
  const slideToken = cancelSimpleModeDockSlide();
  const startedAt = Date.now();
  if (!fade) {
    window.setOpacity(1);
  }

  for (;;) {
    if (slideToken !== simpleModeDockSlideToken || window.isDestroyed()) {
      return;
    }

    const progress = Math.min(1, (Date.now() - startedAt) / durationMs);
    const easedProgress = easeDockSlideProgress(progress, easing);
    const x = Math.round(fromBounds.x + (toX - fromBounds.x) * easedProgress);
    window.setBounds({ ...fromBounds, x });
    if (fade === 'out') {
      window.setOpacity(1 - progress);
    } else if (fade === 'in') {
      window.setOpacity(progress);
    }
    if (progress >= 1) {
      return;
    }
    await waitForDockSlideStep();
  }
}

function resetSimpleModeDockState(): void {
  clearSimpleModeDockTimer();
  cancelSimpleModeDockSlide();
  simpleModeDocked = false;
  simpleModeDockRestoreBounds = null;
  if (simpleModeDockWindow && !simpleModeDockWindow.isDestroyed()) {
    simpleModeDockWindow.hide();
  }
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
    mainWindow.setOpacity(1);
    mainWindow.show();
    repaintMainWindowAfterDockRestore(mainWindow);
  }
  emitSimpleModeDockState();
}

async function dockMainWindowToEdge(options: SimpleModeDockOptions = {}): Promise<void> {
  if (
    !mainWindow ||
    mainWindow.isDestroyed() ||
    currentLayoutMode !== 'simple' ||
    !simpleModeEdgeSnapEnabled ||
    simpleModeDocked ||
    simpleModeDockInProgress
  ) {
    return;
  }

  const window = mainWindow;
  const shouldHideMainWindow = options.hideMainWindow ?? true;
  clearSimpleModeDockTimer();
  simpleModeDockInProgress = true;
  const currentBounds = window.getBounds();

  try {
    if (shouldHideMainWindow && window.isVisible() && !window.isMinimized()) {
      const display = screen.getDisplayMatching(currentBounds);
      const edgeHiddenBounds = getSimpleModeDockEdgeHiddenBounds(currentBounds, display.workArea);
      if (isRectOnAnotherDisplay(edgeHiddenBounds, display)) {
        await slideMainWindowHorizontally(
          window,
          currentBounds,
          display.workArea.x,
          'slide-in',
          SIMPLE_MODE_DOCK_SLIDE_IN_DURATION_MS,
          'out'
        );
      } else {
        await slideMainWindowHorizontally(
          window,
          currentBounds,
          edgeHiddenBounds.x,
          'slide-in',
          SIMPLE_MODE_DOCK_SLIDE_IN_DURATION_MS
        );
      }
    }

    const isDockShown = await showSimpleModeDockWindow(currentBounds);
    if (!isDockShown) {
      if (!window.isDestroyed()) {
        window.setBounds(currentBounds);
        window.setOpacity(1);
      }
      return;
    }

    simpleModeDockRestoreBounds = currentBounds;
    simpleModeDocked = true;
    emitSimpleModeDockState();
    emitSimpleModeDockSnapshot();
    if (shouldHideMainWindow && !window.isDestroyed()) {
      window.setOpacity(0);
      window.hide();
      window.setBounds(currentBounds);
      window.setOpacity(1);
    }
  } catch (error) {
    console.warn('Failed to dock simple mode main window:', error);
  } finally {
    simpleModeDockInProgress = false;
  }
}

function expandSimpleModeWindow(focusWindow: boolean): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }

  if (currentLayoutMode !== 'simple') {
    resetSimpleModeDockState();
    return;
  }

  clearSimpleModeDockTimer();
  const wasDocked = simpleModeDocked;
  const simpleBounds = mainWindowBoundsForLayoutMode('simple');
  const restoreBounds = simpleModeDockRestoreBounds ?? mainWindow.getBounds();
  const display = screen.getDisplayMatching(restoreBounds);
  const width = Math.min(display.workArea.width, Math.max(simpleBounds.width, restoreBounds.width));
  const height = Math.min(display.workArea.height, Math.max(simpleBounds.height, restoreBounds.height));
  const maxX = display.workArea.x + Math.max(0, display.workArea.width - width);
  const maxY = display.workArea.y + Math.max(0, display.workArea.height - height);

  simpleModeDocked = false;
  simpleModeDockRestoreBounds = {
    x: Math.max(display.workArea.x, Math.min(restoreBounds.x, maxX)),
    y: Math.max(display.workArea.y, Math.min(restoreBounds.y, maxY)),
    width,
    height
  };
  mainWindow.setMinimumSize(simpleBounds.minWidth, simpleBounds.minHeight);
  const edgeHiddenBounds = getSimpleModeDockEdgeHiddenBounds(simpleModeDockRestoreBounds, display.workArea);
  const shouldFadeInFromEdge = wasDocked && isRectOnAnotherDisplay(edgeHiddenBounds, display);
  const slideStartBounds = wasDocked
    ? shouldFadeInFromEdge
      ? { ...simpleModeDockRestoreBounds, x: display.workArea.x }
      : edgeHiddenBounds
    : simpleModeDockRestoreBounds;
  mainWindow.setBounds(slideStartBounds);
  emitSimpleModeDockState();
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  if (shouldFadeInFromEdge) {
    mainWindow.setOpacity(0);
  }
  mainWindow.show();
  if (simpleModeDockWindow && !simpleModeDockWindow.isDestroyed()) {
    simpleModeDockWindow.hide();
  }
  if (wasDocked) {
    const window = mainWindow;
    const targetBounds = simpleModeDockRestoreBounds;
    void slideMainWindowHorizontally(
      window,
      slideStartBounds,
      targetBounds.x,
      'slide-out',
      SIMPLE_MODE_DOCK_SLIDE_OUT_DURATION_MS,
      shouldFadeInFromEdge ? 'in' : undefined
    ).then(() => {
      if (window.isDestroyed()) {
        return;
      }
      window.setBounds(targetBounds);
      window.setOpacity(1);
      repaintMainWindowAfterDockRestore(window);
    });
  } else {
    repaintMainWindowAfterDockRestore(mainWindow);
  }
  if (focusWindow) {
    mainWindow.focus();
  }
}

function scheduleSimpleModeDock(delayMs = SIMPLE_MODE_DOCK_DELAY_MS): void {
  if (
    !mainWindow ||
    mainWindow.isDestroyed() ||
    currentLayoutMode !== 'simple' ||
    !simpleModeEdgeSnapEnabled ||
    simpleModeDocked
  ) {
    return;
  }

  clearSimpleModeDockTimer();
  simpleModeDockTimer = setTimeout(() => {
    simpleModeDockTimer = null;
    if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isFocused()) {
      return;
    }
    void dockMainWindowToEdge();
  }, delayMs);
}

function handleMainWindowFocus(): void {
  if (currentLayoutMode === 'simple' && isSimpleModeMinimizeDockFocusSuppressed()) {
    clearSimpleModeDockTimer();
    return;
  }

  if (currentLayoutMode === 'simple' && simpleModeDocked) {
    expandSimpleModeWindow(false);
  }
  clearSimpleModeDockTimer();
}

function handleMainWindowBlur(): void {
  if (currentLayoutMode !== 'simple') {
    return;
  }

  if (isSimpleModeDocumentOpenDockSuppressed()) {
    const remainingSuppressionMs = simpleModeDocumentOpenDockSuppressedUntil - Date.now();
    scheduleSimpleModeDock(Math.max(SIMPLE_MODE_DOCK_DELAY_MS, remainingSuppressionMs));
    return;
  }

  scheduleSimpleModeDock();
}

function handleMainWindowMinimize(): void {
  if (!mainWindow || mainWindow.isDestroyed() || currentLayoutMode !== 'simple' || !simpleModeEdgeSnapEnabled) {
    return;
  }

  suppressSimpleModeMinimizeDockFocus();
  void dockMainWindowToEdge({ hideMainWindow: false });
}

function ensureMainWindowForDockAction(): BrowserWindow {
  if (mainWindow && !mainWindow.isDestroyed()) {
    return mainWindow;
  }

  currentLayoutMode = 'simple';
  const window = createWindow('simple');
  applyMainWindowLayoutMode(window, 'simple', { docked: false });
  return window;
}

function sendMainWindowDockAction(action: SimpleModeDockAction): void {
  const window = ensureMainWindowForDockAction();
  const sendAction = (): void => {
    if (!window.isDestroyed()) {
      window.webContents.send('window:simple-mode-dock-action', action);
    }
  };

  if (window.webContents.isLoading()) {
    window.webContents.once('did-finish-load', sendAction);
    return;
  }

  sendAction();
}

function showOnlineDocumentView(window: BrowserWindow, url: string, bounds: OnlineDocumentViewBounds): void {
  const nextBounds = sanitizeOnlineDocumentViewBounds(bounds);
  const view = ensureOnlineDocumentView(window);
  view.setBounds(nextBounds);
  onlineDocumentViewVisibleRequested = true;
  loadOnlineDocumentViewUrlInPlace(view, url);
}

function loadOnlineDocumentViewUrl(window: BrowserWindow, url: string): void {
  if (!onlineDocumentView || onlineDocumentViewWindow !== window || !url) {
    return;
  }

  loadOnlineDocumentViewUrlInPlace(onlineDocumentView, url);
}

function loadOnlineDocumentViewUrlInPlace(view: WebContentsView, url: string): void {
  if (onlineDocumentViewUrl === url) {
    if (onlineDocumentViewLoadedTargetUrl === url) {
      revealOnlineDocumentViewIfReady(view);
    }
    if (onlineDocumentViewIsNavigating) {
      return;
    }
  }

  onlineDocumentViewUrl = url;
  onlineDocumentViewLoadedTargetUrl = null;
  onlineDocumentViewIsNavigating = true;
  const navigationVersion = ++onlineDocumentViewNavigationVersion;
  view.setVisible(false);

  void view.webContents
    .loadURL(url)
    .then(() => {
      if (onlineDocumentView !== view || onlineDocumentViewNavigationVersion !== navigationVersion) {
        return;
      }

      onlineDocumentViewIsNavigating = false;
      onlineDocumentViewLoadedTargetUrl = url;
      revealOnlineDocumentViewIfReady(view);
    })
    .catch((error) => {
      if (onlineDocumentView === view && onlineDocumentViewNavigationVersion === navigationVersion) {
        onlineDocumentViewIsNavigating = false;
      }
      console.warn('Failed to load online document view:', error);
    });
}

function revealOnlineDocumentViewIfReady(view: WebContentsView): void {
  if (
    onlineDocumentView !== view ||
    !onlineDocumentViewVisibleRequested ||
    onlineDocumentViewIsNavigating ||
    onlineDocumentViewLoadedTargetUrl !== onlineDocumentViewUrl
  ) {
    return;
  }

  view.setVisible(true);
}

function setOnlineDocumentViewBounds(window: BrowserWindow, bounds: OnlineDocumentViewBounds): void {
  if (!onlineDocumentView || onlineDocumentViewWindow !== window) {
    return;
  }

  onlineDocumentView.setBounds(sanitizeOnlineDocumentViewBounds(bounds));
}

function setOnlineDocumentViewVisible(window: BrowserWindow, visible: boolean): void {
  if (!onlineDocumentView || onlineDocumentViewWindow !== window) {
    return;
  }

  onlineDocumentViewVisibleRequested = visible;
  if (!visible) {
    onlineDocumentView.setVisible(false);
    return;
  }

  revealOnlineDocumentViewIfReady(onlineDocumentView);
}

function hideOnlineDocumentView(window: BrowserWindow | null): void {
  if (!onlineDocumentView || (window && onlineDocumentViewWindow !== window)) {
    return;
  }

  if (onlineDocumentViewWindow && !onlineDocumentViewWindow.isDestroyed()) {
    onlineDocumentViewWindow.contentView.removeChildView(onlineDocumentView);
  }
  onlineDocumentView.webContents.close();
  onlineDocumentView = null;
  onlineDocumentViewWindow = null;
  onlineDocumentViewUrl = null;
  onlineDocumentViewLoadedTargetUrl = null;
  onlineDocumentViewVisibleRequested = false;
  onlineDocumentViewIsNavigating = false;
}

function ensureOnlineDocumentView(window: BrowserWindow): WebContentsView {
  if (onlineDocumentView && onlineDocumentViewWindow === window) {
    if (!window.contentView.children.includes(onlineDocumentView)) {
      window.contentView.addChildView(onlineDocumentView);
    }
    return onlineDocumentView;
  }

  hideOnlineDocumentView(onlineDocumentViewWindow);
  onlineDocumentView = new WebContentsView({
    webPreferences: {
      partition: ONLINE_DOCUMENT_WEBVIEW_PARTITION,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true
    }
  });
  onlineDocumentViewWindow = window;
  onlineDocumentView.setVisible(false);
  onlineDocumentView.webContents.setUserAgent(ONLINE_DOCUMENT_USER_AGENT);
  onlineDocumentView.webContents.setWindowOpenHandler((details) => handleOnlineDocumentWindowOpen(window, details));
  onlineDocumentView.webContents.on('did-finish-load', () => {
    const currentUrl = onlineDocumentView?.webContents.getURL() ?? '';
    if (shouldUseOnlineDocumentNativeView(currentUrl)) {
      void onlineDocumentSessionService.persist();
    }
  });
  window.contentView.addChildView(onlineDocumentView);
  return onlineDocumentView;
}

function sanitizeOnlineDocumentViewBounds(bounds: OnlineDocumentViewBounds): Rectangle {
  return {
    x: Math.max(0, Math.round(bounds.x)),
    y: Math.max(0, Math.round(bounds.y)),
    width: Math.max(1, Math.round(bounds.width)),
    height: Math.max(1, Math.round(bounds.height))
  };
}

function createOnlineDocumentAuthWindow(
  parentWindow: BrowserWindow,
  options: BrowserWindowConstructorOptions,
  initialUrl: string,
  targetDocumentUrl: string
): BrowserWindow {
  const authWindow = new BrowserWindow({
    ...options,
    parent: parentWindow,
    width: 560,
    height: 680,
    minWidth: 420,
    minHeight: 520,
    show: true,
    title: '在线文档认证',
    autoHideMenuBar: true,
    webPreferences: {
      ...options.webPreferences,
      partition: ONLINE_DOCUMENT_WEBVIEW_PARTITION,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true
    }
  });

  authWindow.webContents.setUserAgent(ONLINE_DOCUMENT_USER_AGENT);
  sendOnlineDocumentAuthEvent(parentWindow, { type: 'auth-window-created', url: initialUrl });
  let lastAuthWindowUrl = initialUrl;
  let targetReloadRequested = false;
  let verificationInProgress = false;
  let authenticationCompleted = false;

  const notifyReload = (): void => {
    if (!parentWindow.isDestroyed()) {
      parentWindow.webContents.send('online-document:reload-current-view');
    }
  };

  const preventUntrustedAuthenticationNavigation = (event: Electron.Event, url: string): void => {
    if (isAllowedOnlineDocumentAuthenticationNavigation(targetDocumentUrl, url)) {
      return;
    }

    event.preventDefault();
    sendOnlineDocumentAuthEvent(parentWindow, {
      type: 'auth-failed',
      url,
      reason: '认证页面尝试跳转到当前平台之外，已阻止'
    });
  };

  const verifyAuthenticationAfterDocumentLoad = async (): Promise<void> => {
    if (verificationInProgress || authenticationCompleted || parentWindow.isDestroyed()) {
      return;
    }

    verificationInProgress = true;
    sendOnlineDocumentAuthEvent(parentWindow, {
      type: 'auth-verification-started',
      url: targetDocumentUrl
    });
    try {
      const verification = await onlineDocumentSessionService.verifyLoadedDocument(
        authWindow.webContents,
        targetDocumentUrl
      );
      if (verification.status !== 'authenticated') {
        sendOnlineDocumentAuthEvent(parentWindow, {
          type: 'auth-failed',
          url: verification.finalUrl,
          platformId: verification.platformId ?? undefined,
          reason: verification.reason ?? '在线文档登录验证失败'
        });
        return;
      }

      authenticationCompleted = true;
      parentWindow.webContents.send('online-document:open-in-current-view', targetDocumentUrl);
      loadOnlineDocumentViewUrl(parentWindow, targetDocumentUrl);
      sendOnlineDocumentAuthEvent(parentWindow, {
        type: 'auth-session-persisted',
        url: verification.finalUrl,
        platformId: verification.platformId ?? undefined
      });

      if (!authWindow.isDestroyed()) {
        authWindow.close();
      }
    } catch (error) {
      sendOnlineDocumentAuthEvent(parentWindow, {
        type: 'auth-failed',
        url: authWindow.webContents.getURL(),
        reason: error instanceof Error
          ? `在线文档登录验证异常（${error.name}）`
          : '在线文档登录验证失败'
      });
    } finally {
      verificationInProgress = false;
    }
  };

  authWindow.webContents.on('will-navigate', preventUntrustedAuthenticationNavigation);
  authWindow.webContents.on('will-redirect', preventUntrustedAuthenticationNavigation);
  authWindow.webContents.setWindowOpenHandler((details) => {
    if (!isAllowedOnlineDocumentAuthenticationNavigation(targetDocumentUrl, details.url)) {
      sendOnlineDocumentAuthEvent(parentWindow, {
        type: 'auth-failed',
        url: details.url,
        reason: '认证弹窗尝试打开当前平台之外的地址，已阻止'
      });
      return { action: 'deny' };
    }

    void authWindow.webContents.loadURL(details.url);
    return { action: 'deny' };
  });
  authWindow.webContents.on('did-navigate', (_event, url) => {
    lastAuthWindowUrl = url;
    sendOnlineDocumentAuthEvent(parentWindow, { type: 'auth-window-navigated', url });
  });
  authWindow.webContents.on('did-finish-load', () => {
    const currentUrl = authWindow.webContents.getURL();
    lastAuthWindowUrl = currentUrl;
    sendOnlineDocumentAuthEvent(parentWindow, { type: 'auth-window-loaded', url: currentUrl });
    if (!shouldUseOnlineDocumentNativeView(currentUrl)) {
      targetReloadRequested = false;
      return;
    }

    if (!isAllowedOnlineDocumentReaderNavigation(targetDocumentUrl, currentUrl)) {
      if (!targetReloadRequested) {
        targetReloadRequested = true;
        void authWindow.webContents.loadURL(targetDocumentUrl);
      }
      return;
    }

    void verifyAuthenticationAfterDocumentLoad();
  });
  authWindow.on('closed', () => {
    sendOnlineDocumentAuthEvent(parentWindow, { type: 'auth-window-closed', url: lastAuthWindowUrl });
    notifyReload();
  });

  return authWindow;
}

function sendOnlineDocumentAuthEvent(
  parentWindow: BrowserWindow,
  event: Omit<OnlineDocumentAuthEvent, 'occurredAt'>
): void {
  if (parentWindow.isDestroyed()) {
    return;
  }

  parentWindow.webContents.send('online-document:auth-event', {
    ...event,
    url: event.url ? toSafeOnlineDocumentDisplayUrl(event.url) : undefined,
    occurredAt: new Date().toISOString()
  } satisfies OnlineDocumentAuthEvent);
}

function toSafeOnlineDocumentDisplayUrl(value: string): string {
  try {
    const url = new URL(value);
    return `${url.origin}${url.pathname}`;
  } catch {
    return '';
  }
}

function toggleMainWindow(): void {
  if (!mainWindow) {
    mainWindow = createWindow(currentLayoutMode);
    return;
  }

  if (currentLayoutMode === 'simple' && simpleModeEdgeSnapEnabled) {
    if (simpleModeDocked || mainWindow.isMinimized() || !mainWindow.isVisible()) {
      expandSimpleModeWindow(true);
      return;
    }

    void dockMainWindowToEdge();
    return;
  }

  if (mainWindow.isMinimized() || !mainWindow.isVisible()) {
    mainWindow.show();
    mainWindow.restore();
    mainWindow.focus();
    return;
  }

  if (mainWindow.isFocused()) {
    mainWindow.minimize();
    return;
  }

  mainWindow.show();
  mainWindow.focus();
}

async function registerToggleShortcut(settings: HotkeySettings): Promise<void> {
  globalShortcut.unregisterAll();
  const hotkey = sanitizeHotkeySettings(settings);

  if (!hotkey.enabled) {
    return;
  }

  const registered = globalShortcut.register(hotkey.toggleWindowShortcut, toggleMainWindow);
  if (!registered) {
    throw new Error(`快捷键注册失败，可能已被其他程序占用：${hotkey.toggleWindowShortcut}`);
  }
}

function registerIpcHandlers(): void {
  ipcMain.handle('settings:get', async () => settingsStore.getSettings());

  ipcMain.handle('settings:chooseWorkspace', async () => {
    const result = await dialog.showOpenDialog({
      title: '选择项目文档工作空间',
      properties: ['openDirectory', 'createDirectory']
    });

    if (result.canceled || result.filePaths.length === 0) {
      return settingsStore.getSettings();
    }

    const workspacePath = result.filePaths[0];
    await projectStore.initializeWorkspace(workspacePath);
    return settingsStore.updateSettings({ workspacePath, lastProjectId: null });
  });

  ipcMain.handle('settings:updateLayout', async (event, input: AppLayoutSettings) => {
    const previousLayoutMode = currentLayoutMode;
    const previousEdgeSnapEnabled = simpleModeEdgeSnapEnabled;
    const settings = await settingsStore.updateSettings({ layout: input });
    currentLayoutMode = settings.layout.mode;
    simpleModeEdgeSnapEnabled = settings.layout.edgeSnapEnabled;
    if (previousLayoutMode !== currentLayoutMode || (previousEdgeSnapEnabled && !simpleModeEdgeSnapEnabled)) {
      resetSimpleModeDockState();
    }
    applyMainWindowLayoutMode(BrowserWindow.fromWebContents(event.sender), settings.layout.mode, {
      docked: simpleModeDocked
    });
    return settings;
  });

  ipcMain.handle('settings:updateHotkey', async (_event, input: HotkeySettings) => {
    const previousSettings = await settingsStore.getSettings();
    const nextHotkey = sanitizeHotkeySettings(input);

    try {
      await registerToggleShortcut(nextHotkey);
    } catch (error) {
      await registerToggleShortcut(previousSettings.hotkey);
      throw error;
    }

    return settingsStore.updateSettings({ hotkey: nextHotkey });
  });

  ipcMain.handle('agent:getSettings', async () => agentSettingsStore.getSettings());

  ipcMain.handle('agent:updateSettings', async (_event, input: UpdateAgentSettingsInput) => {
    return agentSettingsStore.updateSettings(input);
  });

  ipcMain.handle('agent:ask', async (event, rawInput: unknown) => {
    if (!isMainWindowSender(event)) {
      throw new Error('非法智能问答请求');
    }
    const input = parseAskAgentInput(rawInput);
    const details = await projectStore.loadProject(input.projectId);
    const settings = await agentSettingsStore.getSettings();
    const apiKey = await agentSettingsStore.getApiKey();
    const providerLabel = AGENT_PROVIDER_PRESETS[settings.provider].label;
    const parentWindow = BrowserWindow.fromWebContents(event.sender);
    const authorizationSessionId = `legacy-${randomUUID()}`;
    try {
      return await askProjectAgent(details, input, {
        baseUrl: settings.baseUrl,
        model: settings.model,
        apiKey
      }, {
        authorizeOnlineOrigin: (origin, signal) => authorizeAgentOnlineOrigin(
          details.project.id,
          authorizationSessionId,
          origin,
          settings.provider,
          settings.baseUrl,
          providerLabel,
          parentWindow,
          signal
        ),
        readOnlineDocument: readAgentOnlineDocument
      });
    } finally {
      clearAgentOnlineAuthorizations(details.project.id, authorizationSessionId);
    }
  });

  ipcMain.handle('agent:conversations:list', async (event, projectId: string) => {
    assertMainWindowAgentRequest(event);
    await projectStore.loadProject(projectId);
    return agentConversationService.list(projectId);
  });

  ipcMain.handle('agent:conversations:create', async (event, input: CreateAgentConversationInput) => {
    assertMainWindowAgentRequest(event);
    const details = await projectStore.loadProject(input.projectId);
    selectAgentContextDocuments(details, input.contextSelections);
    return agentConversationService.create(input);
  });

  ipcMain.handle('agent:conversations:get', async (event, projectId: string, conversationId: string) => {
    assertMainWindowAgentRequest(event);
    await projectStore.loadProject(projectId);
    return agentConversationService.get(projectId, conversationId);
  });

  ipcMain.handle('agent:conversations:rename', async (event, input: RenameAgentConversationInput) => {
    assertMainWindowAgentRequest(event);
    await projectStore.loadProject(input.projectId);
    return agentConversationService.rename(input);
  });

  ipcMain.handle('agent:conversations:delete', async (event, input: DeleteAgentConversationInput) => {
    assertMainWindowAgentRequest(event);
    const details = await projectStore.loadProject(input.projectId);
    await agentConversationService.delete(input);
    clearAgentOnlineAuthorizations(details.project.id, input.conversationId);
  });

  ipcMain.handle('agent:conversations:send', async (event, rawInput: unknown) => {
    assertMainWindowAgentRequest(event);
    const input = parseSendAgentConversationMessageInput(rawInput);
    const runContext = await createAgentConversationRunContext(event, input.projectId, input.conversationId);
    return agentConversationService.sendMessage(input, runContext);
  });

  ipcMain.handle('agent:conversations:edit', async (event, input: EditAgentConversationMessageInput) => {
    assertMainWindowAgentRequest(event);
    const runContext = await createAgentConversationRunContext(event, input.projectId, input.conversationId);
    return agentConversationService.editMessage(input, runContext);
  });

  ipcMain.handle('agent:conversations:cancel', async (event, input: CancelAgentConversationRunInput) => {
    assertMainWindowAgentRequest(event);
    await projectStore.loadProject(input.projectId);
    return agentConversationService.cancel(input);
  });

  ipcMain.handle('window:set-simple-mode-docked', async (event, docked: boolean) => {
    if (!isMainWindowSender(event)) {
      return;
    }

    if (docked) {
      if (!simpleModeEdgeSnapEnabled) {
        return;
      }
      await dockMainWindowToEdge();
      return;
    }

    expandSimpleModeWindow(true);
  });

  ipcMain.handle('window:update-simple-mode-dock-snapshot', async (event, input: SimpleModeDockSnapshotInput) => {
    if (!isMainWindowSender(event)) {
      throw new Error('非法主窗口工具坞快照请求');
    }

    simpleModeDockSnapshot = createSimpleModeDockSnapshot(input);
    emitSimpleModeDockSnapshot();
  });

  ipcMain.handle('window:get-simple-mode-dock-snapshot', async (event) => {
    if (!isSimpleModeDockWindowSender(event)) {
      throw new Error('非法工具坞快照请求');
    }

    return simpleModeDockSnapshot;
  });

  ipcMain.handle('window:request-simple-mode-dock-action', async (event, action: SimpleModeDockAction) => {
    if (!isSimpleModeDockWindowSender(event)) {
      throw new Error('非法工具坞操作请求');
    }

    if (action !== 'expand' && action !== 'openProjectList' && action !== 'openSettings') {
      return;
    }

    ensureMainWindowForDockAction();
    expandSimpleModeWindow(true);
    if (action !== 'expand') {
      sendMainWindowDockAction(action);
    }
  });

  ipcMain.handle('window:move-simple-mode-dock-along-edge', async (event, delta: SimpleModeDockMoveDelta) => {
    if (!isSimpleModeDockWindowSender(event)) {
      throw new Error('非法工具坞移动请求');
    }

    moveSimpleModeDockAlongEdge(Number(delta?.deltaY));
  });

  ipcMain.handle('workspace:listProjects', async (_event, workspacePath: string) => {
    return projectStore.listProjects(workspacePath);
  });

  ipcMain.handle('project:create', async (_event, rawWorkspacePath: unknown, rawName: unknown) => {
    const { workspacePath, name } = parseCreateProjectInput(rawWorkspacePath, rawName);
    const project = await projectStore.createProject(workspacePath, name);
    await settingsStore.updateSettings({ workspacePath, lastProjectId: project.id });
    return project;
  });

  ipcMain.handle('project:open', async (_event, projectId: string) => {
    const settings = await settingsStore.getSettings();
    if (settings.workspacePath) {
      await projectStore.listProjects(settings.workspacePath);
    }
    const details = await projectStore.loadProject(projectId);
    await settingsStore.updateSettings({ lastProjectId: projectId });
    return details;
  });

  ipcMain.handle('project:share', async (_event, projectId: string) => {
    const details = await projectStore.loadProject(projectId);
    const sharePackage = await createProjectSharePackage(details);
    shell.showItemInFolder(sharePackage.zipPath);
  });

  ipcMain.handle('directory:create', async (_event, input: CreateDirectoryInput) => {
    return projectStore.createDirectory(input);
  });

  ipcMain.handle('directory:rename', async (_event, input: RenameDirectoryInput) => {
    return projectStore.renameDirectory(input);
  });

  ipcMain.handle(
    'directory:delete',
    async (_event, projectId: string, directoryId: string, allowNonEmpty: boolean) => {
      return projectStore.deleteDirectory(projectId, directoryId, allowNonEmpty);
    }
  );

  ipcMain.handle('directory:openInExplorer', async (_event, projectId: string, directoryId: string) => {
    const details = await projectStore.loadProject(projectId);
    const directory = details.treeNodes.find((candidate) => candidate.id === directoryId);
    if (!directory) {
      throw new Error('无法找到目录');
    }
    const errorMessage = await shell.openPath(projectStore.getDirectoryAbsolutePath(details, directory));
    if (errorMessage) {
      throw new Error(errorMessage);
    }
  });

  ipcMain.handle('directory:chooseAndAddLocal', async (_event, input) => {
    const result = await dialog.showOpenDialog({
      title: '选择要添加的本地目录',
      properties: ['openDirectory']
    });

    if (result.canceled || result.filePaths.length === 0) {
      return projectStore.loadProject(input.projectId);
    }

    return projectStore.addLocalDirectory({
      ...input,
      sourceDirectoryPath: result.filePaths[0]
    });
  });

  ipcMain.handle('directory:addLocalByPath', async (_event, input: unknown) => {
    return projectStore.addLocalDirectoryByPath(parseAddLocalDirectoryInput(input));
  });

  ipcMain.handle('directory:addRemote', async (_event, input: AddRemoteDirectoryInput) => {
    return projectStore.addRemoteDirectory(input);
  });

  ipcMain.handle('document:chooseAndAddLocal', async (_event, input) => {
    const result = await dialog.showOpenDialog({
      title: '选择要添加的本地文档',
      properties: ['openFile']
    });

    if (result.canceled || result.filePaths.length === 0) {
      return projectStore.loadProject(input.projectId);
    }

    await projectStore.addLocalDocument({
      ...input,
      sourceFilePath: result.filePaths[0]
    });
    return projectStore.loadProject(input.projectId);
  });

  ipcMain.handle('document:addLocalByPath', async (_event, input: unknown) => {
    return projectStore.addLocalDocumentByPath(parseAddLocalDocumentInput(input));
  });

  ipcMain.handle('document:addOnline', async (_event, input: AddOnlineDocumentInput) => {
    await projectStore.addOnlineDocument(input);
    return projectStore.loadProject(input.projectId);
  });

  ipcMain.handle('drag-drop:inspectPath', async (_event, path: unknown) => {
    const droppedPath = parseInspectDroppedPathInput(path);
    const pathStats = await stat(droppedPath);
    return {
      path: droppedPath,
      kind: pathStats.isDirectory() ? 'directory' : 'file',
      isRemote: isUncPath(droppedPath),
      name: basename(droppedPath)
    };
  });

  ipcMain.handle('online-document:suggestTitle', async (_event, url: string) => {
    return suggestOnlineDocumentTitle(url);
  });

  ipcMain.handle('document:open', async (event, projectId: string, documentId: string) => {
    const details = await projectStore.loadProject(projectId);
    const document = details.documents.find((candidate) => candidate.id === documentId);
    if (!document) {
      throw new Error('无法找到文档');
    }

    if (currentLayoutMode === 'simple' && isMainWindowSender(event)) {
      suppressSimpleModeDocumentOpenDock();
    }

    if (document.kind === 'online') {
      if (!document.url) {
        throw new Error('在线文档缺少访问地址');
      }
      await shell.openExternal(document.url);
    } else {
      const errorMessage = await shell.openPath(projectStore.getDocumentAbsolutePath(details, document));
      if (errorMessage) {
        throw new Error(errorMessage);
      }
    }

    return projectStore.markDocumentOpened(projectId, documentId);
  });

  ipcMain.handle('document:getPreview', async (_event, projectId: string, documentId: string) => {
    const details = await projectStore.loadProject(projectId);
    const document = details.documents.find((candidate) => candidate.id === documentId);
    if (!document) {
      throw new Error('无法找到文档');
    }
    return createDocumentPreview(details, document);
  });

  ipcMain.handle('document:openInExplorer', async (_event, projectId: string, documentId: string) => {
    const details = await projectStore.loadProject(projectId);
    const document = details.documents.find((candidate) => candidate.id === documentId);
    if (!document) {
      throw new Error('无法找到文档');
    }
    shell.showItemInFolder(projectStore.getDocumentAbsolutePath(details, document));
  });

  ipcMain.handle('document:rename', async (_event, input: RenameDocumentInput) => {
    return projectStore.renameDocument(input);
  });

  ipcMain.handle('document:move', async (_event, input: MoveDocumentInput) => {
    return projectStore.moveDocument(input);
  });

  ipcMain.handle('document:delete', async (_event, projectId: string, documentId: string) => {
    return projectStore.deleteDocument(projectId, documentId);
  });

  ipcMain.handle('document:toggleFavorite', async (_event, projectId: string, documentId: string) => {
    return projectStore.toggleFavorite(projectId, documentId);
  });

  ipcMain.handle('online-document-view:show', async (event, url: string, bounds: OnlineDocumentViewBounds) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (!window) {
      throw new Error('无法找到在线文档所属窗口');
    }
    showOnlineDocumentView(window, url, bounds);
  });

  ipcMain.handle('online-document-view:set-bounds', async (event, bounds: OnlineDocumentViewBounds) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (!window) {
      throw new Error('无法找到在线文档所属窗口');
    }
    setOnlineDocumentViewBounds(window, bounds);
  });

  ipcMain.handle('online-document-view:set-visible', async (event, visible: boolean) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (!window) {
      throw new Error('无法找到在线文档所属窗口');
    }
    setOnlineDocumentViewVisible(window, visible);
  });

  ipcMain.handle('online-document-view:hide', async (event) => {
    hideOnlineDocumentView(BrowserWindow.fromWebContents(event.sender));
  });

  ipcMain.handle('online-document-auth:clear-session', async (event, url: string) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (!window) {
      throw new Error('无法找到在线文档所属窗口');
    }

    const platformId = await onlineDocumentSessionService.clearPlatformData(url);
    const occurredAt = new Date().toISOString();
    sendOnlineDocumentAuthEvent(window, {
      type: 'auth-session-cleared',
      url,
      platformId
    });
    if (onlineDocumentView && onlineDocumentViewWindow === window && onlineDocumentViewUrl) {
      loadOnlineDocumentViewUrlInPlace(onlineDocumentView, onlineDocumentViewUrl);
    }

    return {
      status: 'cleared',
      platformId,
      occurredAt
    } satisfies OnlineDocumentAuthState;
  });
}

function isUncPath(path: string): boolean {
  return path.startsWith('\\\\');
}

async function suggestOnlineDocumentTitle(url: string): Promise<string> {
  const parsedUrl = new URL(url);
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error('在线文档地址必须是 http 或 https 链接');
  }

  const fallbackTitle = deriveUrlTitle(parsedUrl);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2500);
  try {
    const response = await fetch(parsedUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent': ONLINE_DOCUMENT_USER_AGENT
      }
    });
    const contentType = response.headers.get('content-type') ?? '';
    if (!response.ok || !contentType.toLocaleLowerCase().includes('text/html')) {
      return fallbackTitle;
    }

    const html = await response.text();
    const title = extractHtmlTitle(html);
    return title || fallbackTitle;
  } catch {
    return fallbackTitle;
  } finally {
    clearTimeout(timeout);
  }
}

function extractHtmlTitle(html: string): string | null {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch?.[1]
    ?.replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return title || null;
}

function deriveUrlTitle(url: URL): string {
  const lastPathSegment = decodeURIComponent(url.pathname.split('/').filter(Boolean).at(-1) ?? '');
  return lastPathSegment || url.hostname || url.href;
}

function showMainWindowFromSecondInstance(): void {
  if (!app.isReady()) {
    void app.whenReady().then(showMainWindowFromSecondInstance).catch((error) => {
      console.warn('Failed to show existing window after second instance:', error);
    });
    return;
  }

  showMainWindowFromTray();
}

function handleSecondInstance(): void {
  showMainWindowFromSecondInstance();
}

function startPrimaryApplication(): void {
  onlineDocumentSessionService.getSession();
  settingsStore = new AppSettingsStore(join(app.getPath('userData'), 'settings.json'));
  agentSettingsStore = new AgentSettingsStore(join(app.getPath('userData'), 'agent-settings.json'));
  agentConversationService = new AgentConversationService(
    new AgentConversationStore(join(app.getPath('userData'), 'agent-history', 'v1'))
  );
  registerIpcHandlers();
  ensureAppTray();
  void settingsStore
    .getSettings()
    .then((settings) => {
      void registerToggleShortcut(settings.hotkey).catch((error) => {
        console.warn('Failed to register global shortcut:', error);
      });
      simpleModeEdgeSnapEnabled = settings.layout.edgeSnapEnabled;
      mainWindow = ensureMainWindowForLayoutMode(settings.layout.mode);
      applyMainWindowLayoutMode(mainWindow, settings.layout.mode, { docked: simpleModeDocked });
    })
    .catch((error) => {
      console.warn('Failed to load settings before creating window:', error);
      mainWindow = ensureMainWindowForLayoutMode();
    });

  app.on('activate', handleAppActivate);
}

function handleAppActivate(): void {
  if (BrowserWindow.getAllWindows().length !== 0) {
    return;
  }

  void settingsStore
    .getSettings()
    .then((settings) => {
      simpleModeEdgeSnapEnabled = settings.layout.edgeSnapEnabled;
      mainWindow = ensureMainWindowForLayoutMode(settings.layout.mode);
      applyMainWindowLayoutMode(mainWindow, settings.layout.mode, { docked: simpleModeDocked });
    })
    .catch((error) => {
      console.warn('Failed to load settings before activating window:', error);
      mainWindow = ensureMainWindowForLayoutMode();
    });
}

function handleAppWillQuit(): void {
  globalShortcut.unregisterAll();
  destroyAppTray();
}

function handleWindowAllClosed(): void {
  if (process.platform !== 'darwin') {
    app.quit();
  }
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', handleSecondInstance);
  app.whenReady().then(startPrimaryApplication);
  app.on('will-quit', handleAppWillQuit);
  app.on('window-all-closed', handleWindowAllClosed);
}

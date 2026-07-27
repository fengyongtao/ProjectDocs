import { readFile } from 'node:fs/promises';
import { describe, expect, test } from 'vitest';

describe('main window dock policy', () => {
  test('keeps a minimized simple window minimized while showing the dock strip', async () => {
    const mainSource = await readFile('src/main/index.ts', 'utf-8');
    const minimizeHandler =
      mainSource.match(/function handleMainWindowMinimize\(\): void \{[\s\S]*?\n\}/)?.[0] ?? '';

    expect(mainSource).toContain("mainWindow.on('minimize', handleMainWindowMinimize);");
    expect(mainSource).toContain('type SimpleModeDockOptions = {');
    expect(minimizeHandler).toContain("currentLayoutMode !== 'simple'");
    expect(minimizeHandler).not.toContain('mainWindow.restore();');
    expect(minimizeHandler).toContain('void dockMainWindowToEdge({ hideMainWindow: false });');
  });

  test('does not expand the docked window from focus events caused by minimizing to dock', async () => {
    const mainSource = await readFile('src/main/index.ts', 'utf-8');
    const minimizeHandler =
      mainSource.match(/function handleMainWindowMinimize\(\): void \{[\s\S]*?\n\}/)?.[0] ?? '';
    const focusHandler =
      mainSource.match(/function handleMainWindowFocus\(\): void \{[\s\S]*?\n\}/)?.[0] ?? '';

    expect(mainSource).toContain('const SIMPLE_MODE_MINIMIZE_DOCK_FOCUS_SUPPRESSION_MS = 1200;');
    expect(mainSource).toContain('let simpleModeMinimizeDockFocusSuppressedUntil = 0;');
    expect(mainSource).toContain('function suppressSimpleModeMinimizeDockFocus(): void');
    expect(mainSource).toContain('function isSimpleModeMinimizeDockFocusSuppressed(): boolean');
    expect(minimizeHandler).toContain('suppressSimpleModeMinimizeDockFocus();');
    expect(minimizeHandler.indexOf('suppressSimpleModeMinimizeDockFocus();')).toBeLessThan(
      minimizeHandler.indexOf('void dockMainWindowToEdge({ hideMainWindow: false });')
    );
    expect(focusHandler).toContain("if (currentLayoutMode === 'simple' && isSimpleModeMinimizeDockFocusSuppressed())");
    expect(focusHandler).toContain('clearSimpleModeDockTimer();');
    expect(focusHandler.indexOf('isSimpleModeMinimizeDockFocusSuppressed()')).toBeLessThan(
      focusHandler.indexOf('expandSimpleModeWindow(false);')
    );
  });

  test('hides the main window and uses a dedicated frameless dock window for the docked state', async () => {
    const mainSource = await readFile('src/main/index.ts', 'utf-8');
    const dockHandler =
      mainSource.match(/async function dockMainWindowToEdge\(options: SimpleModeDockOptions = \{}\): Promise<void> \{[\s\S]*?\n\}\n\nfunction expandSimpleModeWindow/)?.[0] ?? '';

    expect(mainSource).toContain("from './simpleModeDockWindow'");
    expect(mainSource).toContain('let simpleModeDockWindow: BrowserWindow | null = null;');
    expect(mainSource).toContain('async function dockMainWindowToEdge(options: SimpleModeDockOptions = {}): Promise<void>');
    expect(dockHandler).toContain('const shouldHideMainWindow = options.hideMainWindow ?? true;');
    expect(dockHandler).toContain('await showSimpleModeDockWindow(currentBounds);');
    expect(dockHandler).toContain('if (shouldHideMainWindow && !window.isDestroyed())');
    expect(dockHandler).toContain('window.hide();');
    expect(dockHandler).not.toContain('width: SIMPLE_MODE_DOCK_WIDTH');
    expect(dockHandler).not.toContain('mainWindow.setBounds({');
  });

  test('keeps the main window visible when the dock renderer cannot be loaded', async () => {
    const mainSource = await readFile('src/main/index.ts', 'utf-8');
    const dockHandler =
      mainSource.match(/async function dockMainWindowToEdge\(options: SimpleModeDockOptions = \{}\): Promise<void> \{[\s\S]*?\n\}\n\nfunction expandSimpleModeWindow/)?.[0] ?? '';
    const showDockHandler =
      mainSource.match(/async function showSimpleModeDockWindow\(sourceBounds: Rectangle\): Promise<boolean> \{[\s\S]*?\n\}\n\nfunction resetSimpleModeDockState/)?.[0] ?? '';

    expect(dockHandler).toContain('const isDockShown = await showSimpleModeDockWindow(currentBounds);');
    expect(dockHandler).toContain('if (!isDockShown)');
    expect(showDockHandler).toContain('dockWindow.showInactive();');
    expect(dockHandler).toContain('window.hide();');
    expect(showDockHandler).toContain('await simpleModeDockWindowLoadPromise;');
    expect(showDockHandler).toContain("console.warn('Failed to load simple mode dock renderer:'");
    expect(showDockHandler).toContain('return false;');
  });

  test('validates main window and dock window IPC sources separately', async () => {
    const mainSource = await readFile('src/main/index.ts', 'utf-8');

    expect(mainSource).toContain('function isMainWindowSender(event: Electron.IpcMainInvokeEvent): boolean');
    expect(mainSource).toContain('function isSimpleModeDockWindowSender(event: Electron.IpcMainInvokeEvent): boolean');
    expect(mainSource).toMatch(/ipcMain\.handle\('window:update-simple-mode-dock-snapshot'[\s\S]*?if \(!isMainWindowSender\(event\)\)/);
    expect(mainSource).toMatch(/ipcMain\.handle\('window:get-simple-mode-dock-snapshot'[\s\S]*?if \(!isSimpleModeDockWindowSender\(event\)\)/);
    expect(mainSource).toMatch(/ipcMain\.handle\('window:request-simple-mode-dock-action'[\s\S]*?if \(!isSimpleModeDockWindowSender\(event\)\)/);
  });

  test('moves the dock strip only along the docked edge', async () => {
    const mainSource = await readFile('src/main/index.ts', 'utf-8');

    expect(mainSource).toContain('function moveSimpleModeDockAlongEdge(deltaY: number): void');
    expect(mainSource).toContain('const x = display.workArea.x;');
    expect(mainSource).toContain('const y = Math.max(display.workArea.y, Math.min(currentBounds.y + deltaY, maxY));');
    expect(mainSource).toContain('dockWindow.setBounds({ x, y, width: currentBounds.width, height: currentBounds.height });');
    expect(mainSource).toMatch(/ipcMain\.handle\('window:move-simple-mode-dock-along-edge'[\s\S]*?if \(!isSimpleModeDockWindowSender\(event\)\)/);
  });

  test('delays simple mode auto dock while opening a document and resumes it after suppression', async () => {
    const mainSource = await readFile('src/main/index.ts', 'utf-8');
    const blurHandler =
      mainSource.match(/function handleMainWindowBlur\(\): void \{[\s\S]*?\n\}/)?.[0] ?? '';
    const scheduleHandler =
      mainSource.match(/function scheduleSimpleModeDock\(delayMs = SIMPLE_MODE_DOCK_DELAY_MS\): void \{[\s\S]*?\n\}/)?.[0] ?? '';
    const documentOpenHandler =
      mainSource.match(/ipcMain\.handle\('document:open'[\s\S]*?ipcMain\.handle\('document:getPreview'/)?.[0] ?? '';

    expect(mainSource).toContain('const SIMPLE_MODE_DOCUMENT_OPEN_DOCK_SUPPRESSION_MS = 3000;');
    expect(mainSource).toContain('let simpleModeDocumentOpenDockSuppressedUntil = 0;');
    expect(mainSource).toContain('function suppressSimpleModeDocumentOpenDock(): void');
    expect(mainSource).toContain('function isSimpleModeDocumentOpenDockSuppressed(): boolean');
    expect(blurHandler).toContain('if (isSimpleModeDocumentOpenDockSuppressed())');
    expect(blurHandler).toContain('const remainingSuppressionMs = simpleModeDocumentOpenDockSuppressedUntil - Date.now();');
    expect(blurHandler).toContain('scheduleSimpleModeDock(Math.max(SIMPLE_MODE_DOCK_DELAY_MS, remainingSuppressionMs));');
    expect(blurHandler.indexOf('if (isSimpleModeDocumentOpenDockSuppressed())')).toBeLessThan(
      blurHandler.indexOf('scheduleSimpleModeDock();')
    );
    expect(scheduleHandler).toContain('if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isFocused())');
    expect(scheduleHandler).toContain('}, delayMs);');
    expect(documentOpenHandler).toContain("ipcMain.handle('document:open', async (event, projectId: string, documentId: string)");
    expect(documentOpenHandler).toContain("if (currentLayoutMode === 'simple' && isMainWindowSender(event))");
    expect(documentOpenHandler).toContain('suppressSimpleModeDocumentOpenDock();');
    expect(documentOpenHandler.indexOf('suppressSimpleModeDocumentOpenDock();')).toBeLessThan(
      documentOpenHandler.indexOf('shell.openExternal(document.url)')
    );
    expect(documentOpenHandler.indexOf('suppressSimpleModeDocumentOpenDock();')).toBeLessThan(
      documentOpenHandler.indexOf('shell.openPath(projectStore.getDocumentAbsolutePath(details, document))')
    );
  });

  test('forces renderer layout and repaint after showing a window restored from the dock strip', async () => {
    const mainSource = await readFile('src/main/index.ts', 'utf-8');
    const expandHandler =
      mainSource.match(/function expandSimpleModeWindow\(focusWindow: boolean\): void \{[\s\S]*?\n\}/)?.[0] ?? '';
    const repaintHandler =
      mainSource.match(/function repaintMainWindowAfterDockRestore\(window: BrowserWindow\): void \{[\s\S]*?\n\}/)?.[0] ?? '';

    expect(mainSource).toContain('function repaintMainWindowAfterDockRestore(window: BrowserWindow): void');
    expect(mainSource).toContain('window.webContents.invalidate();');
    expect(mainSource).toContain('function forceMainWindowNativeResize(window: BrowserWindow): void');
    expect(repaintHandler).toContain('forceMainWindowNativeResize(window);');
    expect(repaintHandler.indexOf('forceMainWindowNativeResize(window);')).toBeLessThan(
      repaintHandler.indexOf('window.webContents.invalidate();')
    );
    expect(mainSource).toContain('const [minimumWidth] = window.getMinimumSize();');
    expect(mainSource).toContain('window.setBounds({ ...bounds, width: nudgedWidth });');
    expect(mainSource).toContain('window.setBounds(bounds);');
    expect(repaintHandler).toContain("window.dispatchEvent(new Event('resize'));");
    expect(repaintHandler).toContain('setTimeout(() => {');
    expect(expandHandler).toContain('if (mainWindow.isMinimized())');
    expect(expandHandler).toContain('mainWindow.restore();');
    expect(expandHandler).toContain('mainWindow.show();');
    expect(expandHandler).toContain('repaintMainWindowAfterDockRestore(mainWindow);');
    expect(expandHandler.indexOf('mainWindow.restore();')).toBeLessThan(
      expandHandler.indexOf('mainWindow.show();')
    );
    expect(expandHandler.indexOf('mainWindow.show();')).toBeLessThan(
      expandHandler.indexOf('repaintMainWindowAfterDockRestore(mainWindow);')
    );
  });
});

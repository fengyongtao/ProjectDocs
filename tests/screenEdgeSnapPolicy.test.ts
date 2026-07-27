import { readFile } from 'node:fs/promises';
import { describe, expect, test } from 'vitest';

describe('screen edge snap policy', () => {
  test('slides the simple mode window into the edge before swapping to the dock strip', async () => {
    const mainSource = await readFile('src/main/index.ts', 'utf-8');
    const dockHandler =
      mainSource.match(/async function dockMainWindowToEdge\(options: SimpleModeDockOptions = \{}\): Promise<void> \{[\s\S]*?\n\}\n\nfunction expandSimpleModeWindow/)?.[0] ?? '';

    expect(mainSource).toContain('const SIMPLE_MODE_DOCK_SLIDE_IN_DURATION_MS = 160;');
    expect(mainSource).toContain('const SIMPLE_MODE_DOCK_SLIDE_OUT_DURATION_MS = 220;');
    expect(mainSource).toContain('const SIMPLE_MODE_DOCK_SLIDE_STEP_MS = 8;');
    expect(mainSource).toContain('async function slideMainWindowHorizontally(');
    expect(mainSource).toContain('function getSimpleModeDockEdgeHiddenBounds(bounds: Rectangle, workArea: Rectangle): Rectangle');
    expect(mainSource).toContain('function easeDockSlideProgress(progress: number, easing: DockSlideEasing): number');
    expect(mainSource).toContain('return progress * progress * (3 - 2 * progress);');
    expect(mainSource).toContain('return 1 - (1 - progress) ** 4;');
    expect(mainSource).toContain('const progress = Math.min(1, (Date.now() - startedAt) / durationMs);');
    expect(dockHandler).toContain('await slideMainWindowHorizontally(');
    expect(dockHandler).toContain('const edgeHiddenBounds = getSimpleModeDockEdgeHiddenBounds(currentBounds, display.workArea);');
    expect(dockHandler).toContain('edgeHiddenBounds.x,');
    expect(dockHandler).toContain("'slide-in',");
    expect(dockHandler).toContain('SIMPLE_MODE_DOCK_SLIDE_IN_DURATION_MS');
    expect(dockHandler.indexOf('await slideMainWindowHorizontally(')).toBeLessThan(
      dockHandler.indexOf('await showSimpleModeDockWindow(currentBounds);')
    );
    expect(dockHandler).toContain('window.setBounds(currentBounds);');
  });

  test('hides the docked window without a repaint flash or focus steal', async () => {
    const mainSource = await readFile('src/main/index.ts', 'utf-8');
    const dockHandler =
      mainSource.match(/async function dockMainWindowToEdge\(options: SimpleModeDockOptions = \{}\): Promise<void> \{[\s\S]*?\n\}\n\nfunction expandSimpleModeWindow/)?.[0] ?? '';
    const showDockHandler =
      mainSource.match(/async function showSimpleModeDockWindow\(sourceBounds: Rectangle\): Promise<boolean> \{[\s\S]*?\n\}/)?.[0] ?? '';

    expect(showDockHandler).toContain('dockWindow.showInactive();');
    expect(showDockHandler).not.toContain('dockWindow.show();');
    expect(showDockHandler).toContain("dockWindow.setAlwaysOnTop(true, 'screen-saver');");
    expect(showDockHandler).toContain('dockWindow.moveTop();');
    expect(showDockHandler.indexOf('dockWindow.showInactive();')).toBeLessThan(
      showDockHandler.indexOf("dockWindow.setAlwaysOnTop(true, 'screen-saver');")
    );
    expect(showDockHandler).toContain('dockWindow.setOpacity(0);');
    expect(showDockHandler.indexOf('dockWindow.setOpacity(0);')).toBeLessThan(
      showDockHandler.indexOf('dockWindow.showInactive();')
    );
    expect(showDockHandler).toContain(
      'await new Promise((resolve) => setTimeout(resolve, SIMPLE_MODE_DOCK_STRIP_REVEAL_DELAY_MS));'
    );
    expect(showDockHandler).toContain('SIMPLE_MODE_DOCK_STRIP_FADE_DURATION_MS');
    expect(showDockHandler).toContain('dockWindow.setOpacity(fadeProgress);');
    expect(showDockHandler.indexOf('dockWindow.showInactive();')).toBeLessThan(
      showDockHandler.indexOf('dockWindow.setOpacity(fadeProgress);')
    );
    expect(mainSource).toContain('const SIMPLE_MODE_DOCK_STRIP_REVEAL_DELAY_MS = 60;');
    expect(mainSource).toContain('const SIMPLE_MODE_DOCK_STRIP_FADE_DURATION_MS = 90;');
    expect(dockHandler).toContain('window.setOpacity(0);');
    expect(dockHandler).toContain('window.setOpacity(1);');
    expect(dockHandler.indexOf('window.setOpacity(0);')).toBeLessThan(dockHandler.indexOf('window.hide();'));
    expect(dockHandler.indexOf('window.hide();')).toBeLessThan(dockHandler.indexOf('window.setBounds(currentBounds);\n      window.setOpacity(1);'));
  });

  test('keeps the slide inside the current display on multi-monitor setups', async () => {
    const mainSource = await readFile('src/main/index.ts', 'utf-8');
    const dockHandler =
      mainSource.match(/async function dockMainWindowToEdge\(options: SimpleModeDockOptions = \{}\): Promise<void> \{[\s\S]*?\n\}\n\nfunction expandSimpleModeWindow/)?.[0] ?? '';
    const expandHandler =
      mainSource.match(/function expandSimpleModeWindow\(focusWindow: boolean\): void \{[\s\S]*?\n\}/)?.[0] ?? '';

    expect(mainSource).toContain('function isRectOnAnotherDisplay(rect: Rectangle, currentDisplay: Electron.Display): boolean');
    expect(mainSource).toContain('return screen.getAllDisplays().some((display) => {');
    expect(dockHandler).toContain('if (isRectOnAnotherDisplay(edgeHiddenBounds, display))');
    expect(dockHandler).toContain('display.workArea.x,');
    expect(dockHandler).toContain("'out'");
    expect(expandHandler).toContain('const shouldFadeInFromEdge = wasDocked && isRectOnAnotherDisplay(edgeHiddenBounds, display);');
    expect(expandHandler).toContain('{ ...simpleModeDockRestoreBounds, x: display.workArea.x }');
    expect(expandHandler).toContain('mainWindow.setOpacity(0);');
    expect(expandHandler).toContain("shouldFadeInFromEdge ? 'in' : undefined");
    expect(expandHandler).toContain('window.setOpacity(1);');
  });

  test('slides the window out from the edge when expanding from the dock strip', async () => {
    const mainSource = await readFile('src/main/index.ts', 'utf-8');
    const expandHandler =
      mainSource.match(/function expandSimpleModeWindow\(focusWindow: boolean\): void \{[\s\S]*?\n\}/)?.[0] ?? '';

    expect(expandHandler).toContain('const wasDocked = simpleModeDocked;');
    expect(expandHandler).toContain('getSimpleModeDockEdgeHiddenBounds(simpleModeDockRestoreBounds, display.workArea)');
    expect(expandHandler).toContain('mainWindow.setBounds(slideStartBounds);');
    expect(expandHandler).toContain('void slideMainWindowHorizontally(');
    expect(expandHandler).toContain("'slide-out',");
    expect(expandHandler).toContain('SIMPLE_MODE_DOCK_SLIDE_OUT_DURATION_MS');
    expect(expandHandler).toContain('window.setBounds(targetBounds);');
    expect(expandHandler).toContain('repaintMainWindowAfterDockRestore(window);');
    expect(expandHandler.indexOf('mainWindow.show();')).toBeLessThan(
      expandHandler.indexOf('simpleModeDockWindow.hide();')
    );
    expect(expandHandler.indexOf('mainWindow.show();')).toBeLessThan(
      expandHandler.indexOf('void slideMainWindowHorizontally(')
    );
  });

  test('keeps edge snapping opt-out across blur, minimize, close, toggle and manual dock requests', async () => {
    const mainSource = await readFile('src/main/index.ts', 'utf-8');
    const scheduleHandler =
      mainSource.match(/function scheduleSimpleModeDock\(delayMs = SIMPLE_MODE_DOCK_DELAY_MS\): void \{[\s\S]*?\n\}/)?.[0] ?? '';
    const dockHandler =
      mainSource.match(/async function dockMainWindowToEdge\(options: SimpleModeDockOptions = \{}\): Promise<void> \{[\s\S]*?\n\}\n\nfunction expandSimpleModeWindow/)?.[0] ?? '';
    const minimizeHandler =
      mainSource.match(/function handleMainWindowMinimize\(\): void \{[\s\S]*?\n\}/)?.[0] ?? '';
    const closeHandler =
      mainSource.match(/function handleMainWindowClose\(event: Electron\.Event\): void \{[\s\S]*?\n\}/)?.[0] ?? '';
    const toggleHandler =
      mainSource.match(/function toggleMainWindow\(\): void \{[\s\S]*?\n\}/)?.[0] ?? '';
    const setDockedHandler =
      mainSource.match(/ipcMain\.handle\('window:set-simple-mode-docked'[\s\S]*?\n  \}\);/)?.[0] ?? '';

    expect(mainSource).toContain('let simpleModeEdgeSnapEnabled = true;');
    expect(scheduleHandler).toContain('!simpleModeEdgeSnapEnabled');
    expect(dockHandler).toContain('!simpleModeEdgeSnapEnabled ||');
    expect(minimizeHandler).toContain('!simpleModeEdgeSnapEnabled');
    expect(closeHandler).toContain("currentLayoutMode === 'simple' && simpleModeEdgeSnapEnabled");
    expect(toggleHandler).toContain("currentLayoutMode === 'simple' && simpleModeEdgeSnapEnabled");
    expect(setDockedHandler).toContain('if (!simpleModeEdgeSnapEnabled)');
  });

  test('applies the persisted edge snap setting at startup and on layout updates', async () => {
    const mainSource = await readFile('src/main/index.ts', 'utf-8');
    const updateLayoutHandler =
      mainSource.match(/ipcMain\.handle\('settings:updateLayout'[\s\S]*?\n  \}\);/)?.[0] ?? '';

    expect(mainSource.match(/simpleModeEdgeSnapEnabled = settings\.layout\.edgeSnapEnabled;/g)?.length).toBeGreaterThanOrEqual(2);
    expect(updateLayoutHandler).toContain('const previousEdgeSnapEnabled = simpleModeEdgeSnapEnabled;');
    expect(updateLayoutHandler).toContain('simpleModeEdgeSnapEnabled = settings.layout.edgeSnapEnabled;');
    expect(updateLayoutHandler).toContain(
      'if (previousLayoutMode !== currentLayoutMode || (previousEdgeSnapEnabled && !simpleModeEdgeSnapEnabled))'
    );
    expect(updateLayoutHandler).toContain('resetSimpleModeDockState();');
  });

  test('offers an edge snap toggle in settings and hides the dock button when disabled', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');

    expect(rendererSource).toContain('屏幕边缘吸附');
    expect(rendererSource).toContain('edgeSnapEnabledDraft: boolean;');
    expect(rendererSource).toContain('onEdgeSnapEnabledChange: (value: boolean) => void;');
    expect(rendererSource).toContain(
      'const [settingsEdgeSnapDraft, setSettingsEdgeSnapDraft] = useState<boolean>(DEFAULT_LAYOUT_SETTINGS.edgeSnapEnabled);'
    );
    expect(rendererSource).toContain('setSettingsEdgeSnapDraft(settings.layout.edgeSnapEnabled);');
    expect(rendererSource).toContain('edgeSnapEnabled: settingsEdgeSnapDraft');
    expect(rendererSource).toContain('{settings.layout.edgeSnapEnabled && (');
  });
});

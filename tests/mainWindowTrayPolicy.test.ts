import { readFile } from 'node:fs/promises';
import { describe, expect, test } from 'vitest';

describe('main window tray policy', () => {
  test('keeps the simple-mode dock visible when the main window is closed', async () => {
    const mainSource = await readFile('src/main/index.ts', 'utf-8');
    const closeHandler =
      mainSource.match(/function handleMainWindowClose\(event: Electron\.Event\): void \{[\s\S]*?\n\}/)?.[0] ?? '';

    expect(closeHandler).toMatch(
      /if \(currentLayoutMode === 'simple' && simpleModeEdgeSnapEnabled\) \{\s*hideOnlineDocumentView\(mainWindow\);\s*void dockMainWindowToEdge\(\);\s*return;\s*\}/
    );
    expect(closeHandler.indexOf("if (currentLayoutMode === 'simple' && simpleModeEdgeSnapEnabled)")).toBeLessThan(
      closeHandler.indexOf('simpleModeDocked = false;')
    );
  });

  test('keeps the main window alive in the tray when the close button is pressed', async () => {
    const mainSource = await readFile('src/main/index.ts', 'utf-8');
    const closeHandler =
      mainSource.match(/function handleMainWindowClose\(event: Electron\.Event\): void \{[\s\S]*?\n\}/)?.[0] ?? '';

    expect(mainSource).toContain('let appTray: Tray | null = null;');
    expect(mainSource).toContain('let isQuittingFromTray = false;');
    expect(mainSource).toContain("mainWindow.on('close', handleMainWindowClose);");
    expect(closeHandler).toContain('if (isQuittingFromTray)');
    expect(closeHandler).toContain('event.preventDefault();');
    expect(closeHandler).toContain('hideOnlineDocumentView(mainWindow);');
    expect(closeHandler).toContain('simpleModeDockWindow.hide();');
    expect(closeHandler).toContain('mainWindow.hide();');
    expect(closeHandler).not.toContain('mainWindow.close();');
    expect(closeHandler).not.toContain('app.quit();');
  });

  test('only exits from the explicit tray quit action', async () => {
    const mainSource = await readFile('src/main/index.ts', 'utf-8');
    const trayHandler =
      mainSource.match(/function ensureAppTray\(\): Tray \{[\s\S]*?\n\}/)?.[0] ?? '';
    const quitHandler =
      mainSource.match(/function quitFromTray\(\): void \{[\s\S]*?\n\}/)?.[0] ?? '';

    expect(mainSource).toContain('function getTrayIconPath(): string');
    expect(mainSource).toContain('function showMainWindowFromTray(): void');
    expect(mainSource).toContain('function destroyAppTray(): void');
    expect(mainSource).toContain('function quitFromTray(): void');
    expect(mainSource).toContain('function ensureAppTray(): Tray');
    expect(trayHandler).toContain('new Tray(nativeImage.createFromPath(getTrayIconPath()))');
    expect(trayHandler).toContain('Menu.buildFromTemplate');
    expect(trayHandler).toContain("label: '显示主窗口'");
    expect(trayHandler).toContain("label: '退出'");
    expect(trayHandler).toContain("appTray.on('click', showMainWindowFromTray);");
    expect(trayHandler).toContain("appTray.on('double-click', showMainWindowFromTray);");
    expect(quitHandler).toContain('isQuittingFromTray = true;');
    expect(quitHandler).toContain('globalShortcut.unregisterAll();');
    expect(quitHandler).toContain('destroyAppTray();');
    expect(quitHandler).toContain('app.exit(0);');
    expect(quitHandler).not.toContain('app.quit();');
  });

  test('packages the tray icon as an app resource', async () => {
    const packageJson = JSON.parse(await readFile('package.json', 'utf-8')) as {
      build?: {
        extraResources?: Array<{ from?: string; to?: string }>;
      };
    };

    expect(packageJson.build?.extraResources ?? []).toContainEqual({
      from: 'build/icon.ico',
      to: 'icon.ico'
    });
  });
});

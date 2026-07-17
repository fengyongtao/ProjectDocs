import { readFile } from 'node:fs/promises';
import { describe, expect, test } from 'vitest';

describe('single instance policy', () => {
  test('requests the Electron single-instance lock before creating windows', async () => {
    const mainSource = await readFile('src/main/index.ts', 'utf-8');
    const lockIndex = mainSource.indexOf('const gotSingleInstanceLock = app.requestSingleInstanceLock();');
    const readyIndex = mainSource.indexOf('app.whenReady().then(startPrimaryApplication);');

    expect(lockIndex).toBeGreaterThanOrEqual(0);
    expect(readyIndex).toBeGreaterThan(lockIndex);
    expect(mainSource).toMatch(/if \(!gotSingleInstanceLock\) \{\s*app\.quit\(\);\s*\} else \{/);
    expect(mainSource).toContain("app.on('second-instance', handleSecondInstance);");
  });

  test('reuses the existing application surface for repeated launches', async () => {
    const mainSource = await readFile('src/main/index.ts', 'utf-8');
    const secondInstanceHandler =
      mainSource.match(/function handleSecondInstance\(\): void \{[\s\S]*?\n\}/)?.[0] ?? '';
    const showFromSecondInstance =
      mainSource.match(/function showMainWindowFromSecondInstance\(\): void \{[\s\S]*?\n\}/)?.[0] ?? '';
    const ensureMainWindow =
      mainSource.match(
        /function ensureMainWindowForLayoutMode\(mode: AppLayoutSettings\['mode'\] = 'normal'\): BrowserWindow \{[\s\S]*?\n\}/
      )?.[0] ?? '';
    const startupHandler =
      mainSource.match(/function startPrimaryApplication\(\): void \{[\s\S]*?\n\}\n\nfunction handleAppWillQuit/)?.[0] ??
      '';

    expect(secondInstanceHandler).toContain('showMainWindowFromSecondInstance();');
    expect(showFromSecondInstance).toContain('showMainWindowFromTray();');
    expect(showFromSecondInstance).toContain('app.whenReady().then(showMainWindowFromSecondInstance)');
    expect(ensureMainWindow).toContain('if (mainWindow && !mainWindow.isDestroyed())');
    expect(ensureMainWindow).toContain('return mainWindow;');
    expect(ensureMainWindow).toContain('return createWindow(mode);');
    expect(startupHandler).toContain('mainWindow = ensureMainWindowForLayoutMode(settings.layout.mode);');
    expect(startupHandler).not.toContain('mainWindow = createWindow(settings.layout.mode);');
  });
});

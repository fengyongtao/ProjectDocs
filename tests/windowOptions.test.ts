import { describe, expect, test } from 'vitest';
import { createMainWindowOptions, mainWindowBoundsForLayoutMode } from '../src/main/windowOptions';

describe('createMainWindowOptions', () => {
  test('disables renderer sandbox so the preload bridge runs in Electron', () => {
    const options = createMainWindowOptions('C:/app/out/main', 'preload/index.mjs');

    expect(options.webPreferences?.contextIsolation).toBe(true);
    expect(options.webPreferences?.nodeIntegration).toBe(false);
    expect(options.webPreferences?.sandbox).toBe(false);
    expect(options.webPreferences?.preload).toContain('preload');
  });

  test('keeps renderer webview tags disabled because online documents use native views', () => {
    const options = createMainWindowOptions('C:/app/out/main', 'preload/index.mjs');

    expect(options.webPreferences?.webviewTag).toBe(false);
  });

  test('hides the native Electron menu bar', () => {
    const options = createMainWindowOptions('C:/app/out/main', 'preload/index.mjs');

    expect(options.autoHideMenuBar).toBe(true);
  });

  test('uses a readable window title for the application shell', () => {
    const options = createMainWindowOptions('C:/app/out/main', 'preload/index.mjs');

    expect(options.title).toBe('\u9879\u76ee\u6587\u6863\u7ba1\u7406');
  });

  test('treats simple mode as a floating utility window', () => {
    const options = createMainWindowOptions('C:/app/out/main', 'preload/index.mjs', 'simple');

    expect(options.alwaysOnTop).toBe(true);
    expect(options.skipTaskbar).toBe(true);
  });

  test('uses a narrow minimum width for simple mode', () => {
    expect(mainWindowBoundsForLayoutMode('normal')).toEqual({
      width: 1280,
      height: 820,
      minWidth: 1040,
      minHeight: 680
    });
    expect(mainWindowBoundsForLayoutMode('simple')).toEqual({
      width: 420,
      height: 720,
      minWidth: 320,
      minHeight: 480
    });
  });

  test('can create the main window directly in simple mode', () => {
    const options = createMainWindowOptions('C:/app/out/main', 'preload/index.mjs', 'simple');

    expect(options.width).toBe(420);
    expect(options.height).toBe(720);
    expect(options.minWidth).toBe(320);
    expect(options.minHeight).toBe(480);
  });
});

import type { BrowserWindowConstructorOptions } from 'electron';
import { join } from 'node:path';
import type { AppLayoutMode } from '../shared/types';

export type MainWindowBounds = {
  width: number;
  height: number;
  minWidth: number;
  minHeight: number;
};

const NORMAL_WINDOW_BOUNDS: MainWindowBounds = {
  width: 1280,
  height: 820,
  minWidth: 1040,
  minHeight: 680
};

const SIMPLE_WINDOW_BOUNDS: MainWindowBounds = {
  width: 420,
  height: 720,
  minWidth: 320,
  minHeight: 480
};

export function mainWindowBoundsForLayoutMode(mode: AppLayoutMode): MainWindowBounds {
  return mode === 'simple' ? SIMPLE_WINDOW_BOUNDS : NORMAL_WINDOW_BOUNDS;
}

export function createMainWindowOptions(
  mainOutputDirectory: string,
  preloadRelativePath: string,
  mode: AppLayoutMode = 'normal'
): BrowserWindowConstructorOptions {
  const bounds = mainWindowBoundsForLayoutMode(mode);
  const isSimpleMode = mode === 'simple';
  return {
    width: bounds.width,
    height: bounds.height,
    minWidth: bounds.minWidth,
    minHeight: bounds.minHeight,
    autoHideMenuBar: true,
    title: '项目文档管理',
    alwaysOnTop: isSimpleMode,
    skipTaskbar: isSimpleMode,
    webPreferences: {
      preload: join(mainOutputDirectory, '..', preloadRelativePath),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webviewTag: false
    }
  };
}

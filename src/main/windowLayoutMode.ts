import type { Rectangle } from 'electron';
import type { AppLayoutSettings } from '../shared/types';
import { mainWindowBoundsForLayoutMode } from './windowOptions';

export type LayoutModeWindow = {
  isDestroyed: () => boolean;
  isMaximized: () => boolean;
  isFullScreen: () => boolean;
  getBounds: () => Rectangle;
  setMinimumSize: (width: number, height: number) => void;
  setFullScreen: (flag: boolean) => void;
  unmaximize: () => void;
  setSize: (width: number, height: number) => void;
  setAlwaysOnTop: (flag: boolean) => void;
  setSkipTaskbar: (flag: boolean) => void;
};

export function applyMainWindowLayoutMode(
  window: LayoutModeWindow | null,
  mode: AppLayoutSettings['mode'],
  options?: { docked?: boolean }
): void {
  if (!window || window.isDestroyed()) {
    return;
  }

  const bounds = mainWindowBoundsForLayoutMode(mode);
  const currentBounds = window.getBounds();
  void options;
  window.setMinimumSize(bounds.minWidth, bounds.minHeight);
  window.setAlwaysOnTop(mode === 'simple');
  window.setSkipTaskbar(mode === 'simple');
  if (mode === 'simple') {
    if (window.isFullScreen()) {
      window.setFullScreen(false);
    }
    if (window.isMaximized()) {
      window.unmaximize();
    }
    window.setSize(bounds.width, Math.max(currentBounds.height, bounds.minHeight));
    return;
  }

  if (currentBounds.width < bounds.minWidth || currentBounds.height < bounds.minHeight) {
    window.setSize(Math.max(bounds.width, currentBounds.width), Math.max(bounds.height, currentBounds.height));
  }
}

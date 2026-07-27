import type { BrowserWindowConstructorOptions, Rectangle } from 'electron';
import { join } from 'node:path';

export const SIMPLE_MODE_DOCK_BOUNDS = {
  width: 14,
  height: 214
} as const;

const DEFAULT_PROJECT_LABEL = '项目';
const PROJECT_LABEL_MAX_LENGTH = 6;

export function createSimpleModeDockWindowOptions(
  mainOutputDirectory: string,
  preloadRelativePath: string
): BrowserWindowConstructorOptions {
  return {
    width: SIMPLE_MODE_DOCK_BOUNDS.width,
    height: SIMPLE_MODE_DOCK_BOUNDS.height,
    minWidth: SIMPLE_MODE_DOCK_BOUNDS.width,
    minHeight: SIMPLE_MODE_DOCK_BOUNDS.height,
    maxWidth: SIMPLE_MODE_DOCK_BOUNDS.width,
    maxHeight: SIMPLE_MODE_DOCK_BOUNDS.height,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    closable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    autoHideMenuBar: true,
    show: false,
    title: 'ProjectDocs Dock',
    webPreferences: {
      preload: join(mainOutputDirectory, '..', preloadRelativePath),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webviewTag: false,
      backgroundThrottling: false
    }
  };
}

export function getSimpleModeDockBounds(sourceBounds: Rectangle, workArea: Rectangle): Rectangle {
  const preferredY = Math.round(sourceBounds.y + sourceBounds.height / 2 - SIMPLE_MODE_DOCK_BOUNDS.height / 2);
  const maxY = workArea.y + Math.max(0, workArea.height - SIMPLE_MODE_DOCK_BOUNDS.height);

  return {
    x: workArea.x,
    y: Math.max(workArea.y, Math.min(preferredY, maxY)),
    width: SIMPLE_MODE_DOCK_BOUNDS.width,
    height: SIMPLE_MODE_DOCK_BOUNDS.height
  };
}

export function getSimpleModeDockProjectLabel(projectName: string | null): string {
  const normalizedName = projectName?.trim();
  if (!normalizedName) {
    return DEFAULT_PROJECT_LABEL;
  }

  return Array.from(normalizedName).slice(0, PROJECT_LABEL_MAX_LENGTH).join('');
}

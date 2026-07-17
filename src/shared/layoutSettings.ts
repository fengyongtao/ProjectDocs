import type { AppLayoutMode, AppLayoutSettings } from './types';

export const SIDEBAR_WIDTH_MIN = 220;
export const SIDEBAR_WIDTH_MAX = 560;

export const DEFAULT_LAYOUT_SETTINGS: AppLayoutSettings = {
  sidebarWidth: 286,
  sidebarOpen: true,
  documentDetailsOpen: true,
  inspectorOpen: true,
  mode: 'simple'
};

function sanitizeLayoutMode(value: unknown): AppLayoutMode {
  return value === 'simple' || value === 'normal' ? value : DEFAULT_LAYOUT_SETTINGS.mode;
}

export function sanitizeLayoutSettings(value: Partial<AppLayoutSettings> | undefined): AppLayoutSettings {
  const requestedWidth = Number(value?.sidebarWidth);
  const sidebarWidth = Number.isFinite(requestedWidth)
    ? Math.round(requestedWidth)
    : DEFAULT_LAYOUT_SETTINGS.sidebarWidth;

  return {
    sidebarWidth: Math.min(SIDEBAR_WIDTH_MAX, Math.max(SIDEBAR_WIDTH_MIN, sidebarWidth)),
    sidebarOpen: typeof value?.sidebarOpen === 'boolean' ? value.sidebarOpen : DEFAULT_LAYOUT_SETTINGS.sidebarOpen,
    documentDetailsOpen:
      typeof value?.documentDetailsOpen === 'boolean'
        ? value.documentDetailsOpen
        : DEFAULT_LAYOUT_SETTINGS.documentDetailsOpen,
    inspectorOpen: typeof value?.inspectorOpen === 'boolean' ? value.inspectorOpen : DEFAULT_LAYOUT_SETTINGS.inspectorOpen,
    mode: sanitizeLayoutMode(value?.mode)
  };
}

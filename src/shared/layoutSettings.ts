import type { AppLayoutMode, AppLayoutSettings } from './types';

export const SIDEBAR_WIDTH_MIN = 220;
export const SIDEBAR_WIDTH_MAX = 560;
export const AGENT_PANEL_WIDTH_MIN = 300;
export const AGENT_PANEL_WIDTH_MAX = 720;

export const DEFAULT_LAYOUT_SETTINGS: AppLayoutSettings = {
  sidebarWidth: 286,
  agentPanelWidth: 400,
  sidebarOpen: true,
  documentDetailsOpen: true,
  inspectorOpen: true,
  mode: 'simple',
  edgeSnapEnabled: true
};

function sanitizeLayoutMode(value: unknown): AppLayoutMode {
  return value === 'simple' || value === 'normal' ? value : DEFAULT_LAYOUT_SETTINGS.mode;
}

export function sanitizeLayoutSettings(value: Partial<AppLayoutSettings> | undefined): AppLayoutSettings {
  const requestedWidth = Number(value?.sidebarWidth);
  const sidebarWidth = Number.isFinite(requestedWidth)
    ? Math.round(requestedWidth)
    : DEFAULT_LAYOUT_SETTINGS.sidebarWidth;
  const requestedAgentPanelWidth = Number(value?.agentPanelWidth);
  const agentPanelWidth = Number.isFinite(requestedAgentPanelWidth)
    ? Math.round(requestedAgentPanelWidth)
    : DEFAULT_LAYOUT_SETTINGS.agentPanelWidth;

  return {
    sidebarWidth: Math.min(SIDEBAR_WIDTH_MAX, Math.max(SIDEBAR_WIDTH_MIN, sidebarWidth)),
    agentPanelWidth: Math.min(AGENT_PANEL_WIDTH_MAX, Math.max(AGENT_PANEL_WIDTH_MIN, agentPanelWidth)),
    sidebarOpen: typeof value?.sidebarOpen === 'boolean' ? value.sidebarOpen : DEFAULT_LAYOUT_SETTINGS.sidebarOpen,
    documentDetailsOpen:
      typeof value?.documentDetailsOpen === 'boolean'
        ? value.documentDetailsOpen
        : DEFAULT_LAYOUT_SETTINGS.documentDetailsOpen,
    inspectorOpen: typeof value?.inspectorOpen === 'boolean' ? value.inspectorOpen : DEFAULT_LAYOUT_SETTINGS.inspectorOpen,
    mode: sanitizeLayoutMode(value?.mode),
    edgeSnapEnabled:
      typeof value?.edgeSnapEnabled === 'boolean' ? value.edgeSnapEnabled : DEFAULT_LAYOUT_SETTINGS.edgeSnapEnabled
  };
}

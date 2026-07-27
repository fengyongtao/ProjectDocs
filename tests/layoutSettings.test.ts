import { describe, expect, test } from 'vitest';
import { DEFAULT_LAYOUT_SETTINGS, sanitizeLayoutSettings } from '../src/shared/layoutSettings';

describe('layout settings', () => {
  test('defaults to a readable sidebar width', () => {
    expect(DEFAULT_LAYOUT_SETTINGS).toEqual({
      sidebarWidth: 286,
      agentPanelWidth: 400,
      sidebarOpen: true,
      documentDetailsOpen: true,
      inspectorOpen: true,
      mode: 'simple',
      edgeSnapEnabled: true
    });
    expect(sanitizeLayoutSettings(undefined)).toEqual(DEFAULT_LAYOUT_SETTINGS);
  });

  test('clamps sidebar width to usable bounds', () => {
    expect(sanitizeLayoutSettings({ sidebarWidth: 120 })).toEqual({
      sidebarWidth: 220,
      agentPanelWidth: 400,
      sidebarOpen: true,
      documentDetailsOpen: true,
      inspectorOpen: true,
      mode: 'simple',
      edgeSnapEnabled: true
    });
    expect(sanitizeLayoutSettings({ sidebarWidth: 900 })).toEqual({
      sidebarWidth: 560,
      agentPanelWidth: 400,
      sidebarOpen: true,
      documentDetailsOpen: true,
      inspectorOpen: true,
      mode: 'simple',
      edgeSnapEnabled: true
    });
  });

  test('clamps agent panel width to usable bounds', () => {
    expect(sanitizeLayoutSettings({ agentPanelWidth: 100 }).agentPanelWidth).toBe(300);
    expect(sanitizeLayoutSettings({ agentPanelWidth: 999 }).agentPanelWidth).toBe(720);
    expect(sanitizeLayoutSettings({ agentPanelWidth: 520 }).agentPanelWidth).toBe(520);
    expect(sanitizeLayoutSettings({ agentPanelWidth: Number.NaN }).agentPanelWidth).toBe(400);
  });

  test('persists right panel visibility flags', () => {
    expect(
      sanitizeLayoutSettings({
        sidebarWidth: 320,
        agentPanelWidth: 460,
        sidebarOpen: false,
        documentDetailsOpen: false,
        inspectorOpen: false,
        mode: 'simple',
        edgeSnapEnabled: false
      })
    ).toEqual({
      sidebarWidth: 320,
      agentPanelWidth: 460,
      sidebarOpen: false,
      documentDetailsOpen: false,
      inspectorOpen: false,
      mode: 'simple',
      edgeSnapEnabled: false
    });
  });

  test('falls back to simple mode for unknown layout modes', () => {
    expect(sanitizeLayoutSettings({ mode: 'compact' as never }).mode).toBe('simple');
  });

  test('keeps screen edge snap enabled unless it is explicitly turned off', () => {
    expect(sanitizeLayoutSettings({}).edgeSnapEnabled).toBe(true);
    expect(sanitizeLayoutSettings({ edgeSnapEnabled: 'no' as never }).edgeSnapEnabled).toBe(true);
    expect(sanitizeLayoutSettings({ edgeSnapEnabled: false }).edgeSnapEnabled).toBe(false);
  });
});

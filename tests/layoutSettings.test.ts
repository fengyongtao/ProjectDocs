import { describe, expect, test } from 'vitest';
import { DEFAULT_LAYOUT_SETTINGS, sanitizeLayoutSettings } from '../src/shared/layoutSettings';

describe('layout settings', () => {
  test('defaults to a readable sidebar width', () => {
    expect(DEFAULT_LAYOUT_SETTINGS).toEqual({
      sidebarWidth: 286,
      sidebarOpen: true,
      documentDetailsOpen: true,
      inspectorOpen: true,
      mode: 'simple'
    });
    expect(sanitizeLayoutSettings(undefined)).toEqual(DEFAULT_LAYOUT_SETTINGS);
  });

  test('clamps sidebar width to usable bounds', () => {
    expect(sanitizeLayoutSettings({ sidebarWidth: 120 })).toEqual({
      sidebarWidth: 220,
      sidebarOpen: true,
      documentDetailsOpen: true,
      inspectorOpen: true,
      mode: 'simple'
    });
    expect(sanitizeLayoutSettings({ sidebarWidth: 900 })).toEqual({
      sidebarWidth: 560,
      sidebarOpen: true,
      documentDetailsOpen: true,
      inspectorOpen: true,
      mode: 'simple'
    });
  });

  test('persists right panel visibility flags', () => {
    expect(
      sanitizeLayoutSettings({
        sidebarWidth: 320,
        sidebarOpen: false,
        documentDetailsOpen: false,
        inspectorOpen: false,
        mode: 'simple'
      })
    ).toEqual({
      sidebarWidth: 320,
      sidebarOpen: false,
      documentDetailsOpen: false,
      inspectorOpen: false,
      mode: 'simple'
    });
  });

  test('falls back to simple mode for unknown layout modes', () => {
    expect(sanitizeLayoutSettings({ mode: 'compact' as never }).mode).toBe('simple');
  });
});

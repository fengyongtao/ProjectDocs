import { describe, expect, test } from 'vitest';
import { normalizeShortcut, sanitizeHotkeySettings } from '../src/main/services/hotkeySettings';

describe('hotkey settings', () => {
  test('defaults to enabled toggle shortcut', () => {
    const settings = sanitizeHotkeySettings(undefined);

    expect(settings).toEqual({
      enabled: true,
      toggleWindowShortcut: 'CommandOrControl+Alt+D'
    });
  });

  test('normalizes user shortcut parts into Electron accelerator format', () => {
    expect(normalizeShortcut('ctrl + shift + space')).toBe('CommandOrControl+Shift+Space');
    expect(normalizeShortcut('commandorcontrol+alt+d')).toBe('CommandOrControl+Alt+D');
  });

  test('falls back when shortcut is empty or lacks a key', () => {
    expect(sanitizeHotkeySettings({ enabled: true, toggleWindowShortcut: '' })).toEqual({
      enabled: true,
      toggleWindowShortcut: 'CommandOrControl+Alt+D'
    });
    expect(sanitizeHotkeySettings({ enabled: true, toggleWindowShortcut: 'Ctrl+Alt' })).toEqual({
      enabled: true,
      toggleWindowShortcut: 'CommandOrControl+Alt+D'
    });
  });

  test('rejects shortcuts with multiple non-modifier keys', () => {
    expect(normalizeShortcut('ctrl + alt + a + b')).toBeNull();
    expect(sanitizeHotkeySettings({ enabled: true, toggleWindowShortcut: 'ctrl + alt + a + b' })).toEqual({
      enabled: true,
      toggleWindowShortcut: 'CommandOrControl+Alt+D'
    });
  });
});

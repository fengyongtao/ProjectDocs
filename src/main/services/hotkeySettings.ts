import type { HotkeySettings } from '../../shared/types';

export const DEFAULT_HOTKEY_SETTINGS: HotkeySettings = {
  enabled: true,
  toggleWindowShortcut: 'CommandOrControl+Alt+D'
};

const MODIFIER_ALIASES: Record<string, string> = {
  ctrl: 'CommandOrControl',
  control: 'CommandOrControl',
  commandorcontrol: 'CommandOrControl',
  cmdorctrl: 'CommandOrControl',
  cmd: 'Command',
  command: 'Command',
  alt: 'Alt',
  option: 'Alt',
  shift: 'Shift',
  super: 'Super',
  meta: 'Super'
};

const KEY_ALIASES: Record<string, string> = {
  space: 'Space',
  enter: 'Enter',
  return: 'Enter',
  esc: 'Esc',
  escape: 'Esc',
  tab: 'Tab'
};

const MODIFIER_VALUES = new Set(['CommandOrControl', 'Command', 'Alt', 'Shift', 'Super']);

export function sanitizeHotkeySettings(value: Partial<HotkeySettings> | undefined): HotkeySettings {
  const normalizedShortcut = normalizeShortcut(value?.toggleWindowShortcut ?? '');

  return {
    enabled: value?.enabled ?? DEFAULT_HOTKEY_SETTINGS.enabled,
    toggleWindowShortcut: normalizedShortcut ?? DEFAULT_HOTKEY_SETTINGS.toggleWindowShortcut
  };
}

export function normalizeShortcut(value: string): string | null {
  const parts = value
    .split('+')
    .map((part) => part.trim())
    .filter(Boolean);

  if (parts.length < 2) {
    return null;
  }

  const normalizedParts = parts.map(normalizeShortcutPart);
  const hasModifier = normalizedParts.some((part) => MODIFIER_VALUES.has(part));
  const keyCount = normalizedParts.filter((part) => !MODIFIER_VALUES.has(part)).length;

  if (!hasModifier || keyCount !== 1) {
    return null;
  }

  return Array.from(new Set(normalizedParts)).join('+');
}

function normalizeShortcutPart(part: string): string {
  const lower = part.toLocaleLowerCase();
  const modifier = MODIFIER_ALIASES[lower];
  if (modifier) {
    return modifier;
  }

  const key = KEY_ALIASES[lower];
  if (key) {
    return key;
  }

  if (/^f\d{1,2}$/i.test(part)) {
    return part.toLocaleUpperCase();
  }

  if (part.length === 1) {
    return part.toLocaleUpperCase();
  }

  return `${part.charAt(0).toLocaleUpperCase()}${part.slice(1)}`;
}

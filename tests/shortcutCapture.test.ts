import { describe, expect, test } from 'vitest';
import { acceleratorFromKeyboardEvent } from '../src/renderer/src/shortcutCapture';

type ShortcutTestEvent = Parameters<typeof acceleratorFromKeyboardEvent>[0];

function keyboardEvent(input: Partial<ShortcutTestEvent>): ShortcutTestEvent {
  return {
    key: '',
    code: '',
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    ...input
  };
}

describe('shortcut capture', () => {
  test('captures space as an accelerator key', () => {
    expect(acceleratorFromKeyboardEvent(keyboardEvent({ key: ' ', code: 'Space', ctrlKey: true }))).toBe(
      'CommandOrControl+Space'
    );
  });

  test('captures arrows and letters with modifiers', () => {
    expect(acceleratorFromKeyboardEvent(keyboardEvent({ key: 'ArrowUp', code: 'ArrowUp', altKey: true }))).toBe(
      'Alt+Up'
    );
    expect(acceleratorFromKeyboardEvent(keyboardEvent({ key: 'k', code: 'KeyK', ctrlKey: true, shiftKey: true }))).toBe(
      'CommandOrControl+Shift+K'
    );
  });

  test('ignores incomplete shortcut key presses', () => {
    expect(acceleratorFromKeyboardEvent(keyboardEvent({ key: 'Control', code: 'ControlLeft', ctrlKey: true }))).toBeNull();
    expect(acceleratorFromKeyboardEvent(keyboardEvent({ key: ' ', code: 'Space' }))).toBeNull();
  });
});

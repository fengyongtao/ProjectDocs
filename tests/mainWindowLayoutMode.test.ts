import { describe, expect, test } from 'vitest';
import { applyMainWindowLayoutMode, type LayoutModeWindow } from '../src/main/windowLayoutMode';

function createLayoutModeWindow(options?: {
  destroyed?: boolean;
  maximized?: boolean;
  fullScreen?: boolean;
  width?: number;
  height?: number;
}): LayoutModeWindow & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    isDestroyed: () => options?.destroyed ?? false,
    isMaximized: () => options?.maximized ?? false,
    isFullScreen: () => options?.fullScreen ?? false,
    getBounds: () => ({
      x: 0,
      y: 0,
      width: options?.width ?? 1280,
      height: options?.height ?? 820
    }),
    setMinimumSize: (width, height) => {
      calls.push(`setMinimumSize:${width}:${height}`);
    },
    setFullScreen: (value) => {
      calls.push(`setFullScreen:${String(value)}`);
    },
    unmaximize: () => {
      calls.push('unmaximize');
    },
    setSize: (width, height) => {
      calls.push(`setSize:${width}:${height}`);
    },
    setAlwaysOnTop: (value) => {
      calls.push(`setAlwaysOnTop:${String(value)}`);
    },
    setSkipTaskbar: (value) => {
      calls.push(`setSkipTaskbar:${String(value)}`);
    }
  };
}

describe('applyMainWindowLayoutMode', () => {
  test('leaves maximized and fullscreen states before applying simple mode size', () => {
    const window = createLayoutModeWindow({
      maximized: true,
      fullScreen: true,
      width: 1860,
      height: 1080
    });

    applyMainWindowLayoutMode(window, 'simple');

    expect(window.calls).toEqual([
      'setMinimumSize:320:480',
      'setAlwaysOnTop:true',
      'setSkipTaskbar:true',
      'setFullScreen:false',
      'unmaximize',
      'setSize:420:1080'
    ]);
  });

  test('keeps the main window at the readable simple size even while the dock strip is showing', () => {
    const window = createLayoutModeWindow({
      width: 44,
      height: 720
    });

    applyMainWindowLayoutMode(window, 'simple', { docked: true });

    expect(window.calls).toEqual([
      'setMinimumSize:320:480',
      'setAlwaysOnTop:true',
      'setSkipTaskbar:true',
      'setSize:420:720'
    ]);
  });

  test('expands a narrow simple window when switching back to normal mode', () => {
    const window = createLayoutModeWindow({
      width: 360,
      height: 720
    });

    applyMainWindowLayoutMode(window, 'normal');

    expect(window.calls).toEqual([
      'setMinimumSize:1040:680',
      'setAlwaysOnTop:false',
      'setSkipTaskbar:false',
      'setSize:1280:820'
    ]);
  });
});

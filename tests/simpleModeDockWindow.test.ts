import { describe, expect, test } from 'vitest';
import {
  SIMPLE_MODE_DOCK_BOUNDS,
  createSimpleModeDockWindowOptions,
  getSimpleModeDockBounds,
  getSimpleModeDockProjectLabel
} from '../src/main/simpleModeDockWindow';

describe('simple mode dock window', () => {
  test('uses a fixed frameless utility window for the narrow dock strip', () => {
    const options = createSimpleModeDockWindowOptions('C:/app/out/main', 'preload/index.mjs');

    expect(SIMPLE_MODE_DOCK_BOUNDS).toEqual({
      width: 14,
      height: 214
    });
    expect(options.width).toBe(14);
    expect(options.height).toBe(214);
    expect(options.minWidth).toBe(14);
    expect(options.minHeight).toBe(214);
    expect(options.maxWidth).toBe(14);
    expect(options.maxHeight).toBe(214);
    expect(options.frame).toBe(false);
    expect(options.resizable).toBe(false);
    expect(options.maximizable).toBe(false);
    expect(options.minimizable).toBe(false);
    expect(options.closable).toBe(false);
    expect(options.alwaysOnTop).toBe(true);
    expect(options.skipTaskbar).toBe(true);
    expect(options.show).toBe(false);
    expect(options.webPreferences?.preload).toContain('preload');
    expect(options.webPreferences?.backgroundThrottling).toBe(false);
  });

  test('positions the dock strip on the left edge of the current display work area', () => {
    const bounds = getSimpleModeDockBounds(
      { x: 200, y: 520, width: 360, height: 720 },
      { x: 10, y: 20, width: 1200, height: 800 }
    );

    expect(bounds).toEqual({
      x: 10,
      y: 606,
      width: 14,
      height: 214
    });
  });

  test('uses a short readable project label in the dock strip', () => {
    expect(getSimpleModeDockProjectLabel('  VeryLongProjectName  ')).toBe('VeryLo');
    expect(getSimpleModeDockProjectLabel('')).toBe('项目');
    expect(getSimpleModeDockProjectLabel(null)).toBe('项目');
  });
});

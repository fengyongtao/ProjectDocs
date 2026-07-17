import { readFile } from 'node:fs/promises';
import { describe, expect, test } from 'vitest';

describe('root directory context menu', () => {
  test('opens root directory creation from blank directory tree space', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');

    expect(rendererSource).toContain("'directory-root'");
    expect(rendererSource).toContain('onBlankContextMenu');
    expect(rendererSource).toContain("openActionDialog({ type: 'create-directory', directoryId: null");
    expect(rendererSource).toContain('event.stopPropagation();');
    expect(rendererSource).toContain('新建根目录');
  });
});

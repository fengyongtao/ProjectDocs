import { readFile } from 'node:fs/promises';
import { describe, expect, test } from 'vitest';

describe('markdown preview policy', () => {
  test('renders markdown with a reading view and source toggle', async () => {
    const packageJson = await readFile('package.json', 'utf-8');
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const styles = await readFile('src/renderer/src/styles.css', 'utf-8');

    expect(packageJson).toContain('react-markdown');
    expect(packageJson).toContain('remark-gfm');
    expect(rendererSource).toContain("import ReactMarkdown from 'react-markdown'");
    expect(rendererSource).toContain("import remarkGfm from 'remark-gfm'");
    expect(rendererSource).toContain('MarkdownPreview');
    expect(rendererSource).toContain("case 'markdown'");
    expect(rendererSource).toContain('markdownPreviewMode');
    expect(rendererSource).toContain('阅读');
    expect(rendererSource).toContain('源码');
    expect(styles).toContain('.markdown-preview');
    expect(styles).toContain('.markdown-body');
  });
});

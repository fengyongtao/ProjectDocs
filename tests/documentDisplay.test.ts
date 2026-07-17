import { describe, expect, test } from 'vitest';
import { documentDisplayName, documentStorageDisplayLabel } from '../src/renderer/src/documentDisplay';
import type { DocumentItem } from '../src/shared/types';

describe('document display helpers', () => {
  test('shows the file extension when a document title omits it', () => {
    const document = createDocument({
      title: 'AGENTS',
      storageType: 'MarkdownFile',
      projectRelativePath: '需求阶段/AGENTS.md'
    });

    expect(documentDisplayName(document)).toBe('AGENTS.md');
    expect(documentStorageDisplayLabel(document)).toBe('Markdown (.md)');
  });

  test('does not duplicate an extension already present in the title', () => {
    const document = createDocument({
      title: '说明.md',
      storageType: 'MarkdownFile',
      projectRelativePath: '需求阶段/说明.md'
    });

    expect(documentDisplayName(document)).toBe('说明.md');
  });

  test('shows shortcut and remote file suffixes in labels', () => {
    const onlineDocument = createDocument({
      title: '在线需求',
      kind: 'online',
      storageType: 'OnlineShortcut',
      projectRelativePath: '需求阶段/在线需求.url'
    });
    const remoteDocument = createDocument({
      title: 'column',
      storageType: 'RemoteFile',
      projectRelativePath: '需求阶段/模型.url/column.vsdx'
    });

    expect(documentDisplayName(onlineDocument)).toBe('在线需求.url');
    expect(documentStorageDisplayLabel(onlineDocument)).toBe('在线链接 (.url)');
    expect(documentDisplayName(remoteDocument)).toBe('column.vsdx');
    expect(documentStorageDisplayLabel(remoteDocument)).toBe('远程文件 (.vsdx)');
  });
});

function createDocument(update: Partial<DocumentItem>): DocumentItem {
  const createdAt = '2026-06-17T00:00:00.000Z';
  return {
    id: 'document-1',
    title: '文档',
    kind: 'local',
    storageType: 'ImportedLocalFile',
    directoryId: 'directory-1',
    projectRelativePath: '需求阶段/文档.txt',
    tags: [],
    note: '',
    createdAt,
    updatedAt: createdAt,
    lastOpenedAt: null,
    favorite: false,
    ...update
  };
}

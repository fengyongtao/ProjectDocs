import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, expect, test } from 'vitest';
import { createDocumentPreview } from '../src/main/services/documentPreview';
import type { DocumentItem, ProjectDetails, ProjectInfo, TreeNode } from '../src/shared/types';

describe('createDocumentPreview', () => {
  test('returns an embeddable online preview for online documents', async () => {
    const details = createProjectDetails('/workspace/demo');
    const document = createDocument({
      kind: 'online',
      storageType: 'OnlineShortcut',
      projectRelativePath: 'requirements/spec.url',
      url: 'https://example.com/spec'
    });

    await expect(createDocumentPreview(details, document)).resolves.toMatchObject({
      documentId: document.id,
      kind: 'online',
      title: document.title,
      url: 'https://example.com/spec'
    });
  });

  test('uses a native Electron preview for enterprise WeChat documents', async () => {
    const details = createProjectDetails('/workspace/demo');
    const document = createDocument({
      kind: 'online',
      storageType: 'OnlineShortcut',
      projectRelativePath: 'requirements/spec.url',
      url: 'https://doc.weixin.qq.com/smartpage/a1_ARsASgYwAFoCNxjZ1mte1QC20XJj4?scode=AP8Axwf9AB'
    });

    await expect(createDocumentPreview(details, document)).resolves.toMatchObject({
      documentId: document.id,
      kind: 'online-native',
      title: document.title,
      url: document.url
    });
  });

  test('returns markdown documents as markdown previews', async () => {
    const projectPath = await mkdtemp(join(tmpdir(), 'project-docs-preview-'));
    const details = createProjectDetails(projectPath);
    await mkdir(join(projectPath, 'requirements'), { recursive: true });
    await writeFile(join(projectPath, 'requirements', 'notes.md'), '# Notes\n\nBody', 'utf-8');
    const document = createDocument({
      storageType: 'MarkdownFile',
      projectRelativePath: 'requirements/notes.md'
    });

    await expect(createDocumentPreview(details, document)).resolves.toMatchObject({
      kind: 'markdown',
      content: '# Notes\n\nBody',
      mimeType: 'text/markdown'
    });
  });

  test.each(['../outside.md', '..\\outside.md'])(
    'rejects a tampered project-relative path that escapes the project root: %s',
    async (projectRelativePath) => {
      const sandboxPath = await mkdtemp(join(tmpdir(), 'project-docs-preview-boundary-'));
      const projectPath = join(sandboxPath, 'project');
      await mkdir(projectPath, { recursive: true });
      await writeFile(join(sandboxPath, 'outside.md'), '# outside project secret', 'utf-8');
      const details = createProjectDetails(projectPath);
      const document = createDocument({
        storageType: 'MarkdownFile',
        projectRelativePath
      });

      try {
        await expect(createDocumentPreview(details, document)).rejects.toThrow(
          '项目文档路径必须位于项目目录内'
        );
      } finally {
        await rm(sandboxPath, { recursive: true, force: true });
      }
    }
  );

  test('rejects a local text file whose directory link resolves outside the project root', async () => {
    const sandboxPath = await mkdtemp(join(tmpdir(), 'project-docs-preview-link-boundary-'));
    const projectPath = join(sandboxPath, 'project');
    const outsidePath = join(sandboxPath, 'outside');
    await mkdir(projectPath, { recursive: true });
    await mkdir(outsidePath, { recursive: true });
    await writeFile(join(outsidePath, 'secret.md'), '# linked outside secret', 'utf-8');
    await symlink(outsidePath, join(projectPath, 'linked'), 'junction');
    const details = createProjectDetails(projectPath);
    const document = createDocument({
      storageType: 'MarkdownFile',
      projectRelativePath: 'linked/secret.md'
    });

    try {
      await expect(createDocumentPreview(details, document)).rejects.toThrow(
        '项目文档路径必须位于项目目录内'
      );
    } finally {
      await rm(sandboxPath, { recursive: true, force: true });
    }
  });

  test('reads linked remote markdown documents from their original path', async () => {
    const projectPath = await mkdtemp(join(tmpdir(), 'project-docs-preview-'));
    const remoteDirectoryPath = await mkdtemp(join(tmpdir(), 'project-docs-remote-preview-'));
    const remoteFilePath = join(remoteDirectoryPath, 'linked.md');
    const details = createProjectDetails(projectPath);
    await writeFile(remoteFilePath, '# linked remote', 'utf-8');
    const document = createDocument({
      storageType: 'RemoteFile',
      projectRelativePath: 'requirements/RemoteSpecs.url/linked.md',
      originalPath: remoteFilePath
    });

    await expect(createDocumentPreview(details, document)).resolves.toMatchObject({
      kind: 'markdown',
      content: '# linked remote',
      externalPath: remoteFilePath
    });
  });

  test('returns data urls for image previews', async () => {
    const projectPath = await mkdtemp(join(tmpdir(), 'project-docs-preview-'));
    const details = createProjectDetails(projectPath);
    await mkdir(join(projectPath, 'requirements'), { recursive: true });
    await writeFile(join(projectPath, 'requirements', 'screenshot.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const document = createDocument({
      storageType: 'ImageFile',
      projectRelativePath: 'requirements/screenshot.png'
    });

    const preview = await createDocumentPreview(details, document);

    expect(preview.kind).toBe('image');
    expect(preview.dataUrl).toBe('data:image/png;base64,iVBORw==');
  });

  test('falls back to external opening for unsupported local document types', async () => {
    const details = createProjectDetails('C:/workspace/demo');
    const document = createDocument({
      storageType: 'ImportedLocalFile',
      projectRelativePath: 'requirements/flow.vsdx'
    });

    await expect(createDocumentPreview(details, document)).resolves.toMatchObject({
      kind: 'unsupported',
      externalPath: join('C:/workspace/demo', 'requirements/flow.vsdx')
    });
  });
});

function createProjectDetails(projectPath: string): ProjectDetails {
  const createdAt = '2026-06-17T00:00:00.000Z';
  const project: ProjectInfo = {
    id: 'project-1',
    name: 'demo',
    path: projectPath,
    createdAt,
    updatedAt: createdAt
  };
  const treeNode: TreeNode = {
    id: 'stage-requirements',
    name: 'Requirements',
    parentId: null,
    stageType: 'requirements',
    relativePath: 'requirements',
    isFixed: true,
    sortOrder: 10,
    createdAt,
    updatedAt: createdAt
  };
  return { project, treeNodes: [treeNode], documents: [] };
}

function createDocument(update: Partial<DocumentItem>): DocumentItem {
  const createdAt = '2026-06-17T00:00:00.000Z';
  return {
    id: 'document-1',
    title: 'Notes',
    kind: 'local',
    storageType: 'ImportedLocalFile',
    directoryId: 'stage-requirements',
    projectRelativePath: 'requirements/notes.txt',
    tags: [],
    note: '',
    createdAt,
    updatedAt: createdAt,
    lastOpenedAt: null,
    favorite: false,
    ...update
  };
}

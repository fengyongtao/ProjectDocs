import { mkdir, mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { ProjectFileStore } from '../src/main/services/projectFileStore';
import { FIXED_STAGE_DEFINITIONS } from '../src/shared/stages';

describe('ProjectFileStore', () => {
  let workspacePath: string;
  let store: ProjectFileStore;

  beforeEach(async () => {
    workspacePath = await mkdtemp(join(tmpdir(), 'project-docs-'));
    store = new ProjectFileStore();
  });

  afterEach(() => {
    workspacePath = '';
  });

  test('creates a project with all fixed stage directories', async () => {
    const project = await store.createProject(workspacePath, '结构一体化平台');
    const details = await store.loadProject(project.id);

    expect(details.project.name).toBe('结构一体化平台');
    expect(details.treeNodes.map((node) => node.name)).toEqual(
      FIXED_STAGE_DEFINITIONS.map((stage) => stage.name)
    );

    for (const stage of FIXED_STAGE_DEFINITIONS) {
      const stagePath = join(project.path, stage.name);
      await expect(stat(stagePath)).resolves.toMatchObject({ isDirectory: expect.any(Function) });
    }
  });

  test('rejects a project index whose canonical project path was tampered', async () => {
    const project = await store.createProject(workspacePath, '路径边界');
    const details = await store.loadProject(project.id);
    details.project.path = workspacePath;
    await writeFile(
      join(project.path, '.project-docs', 'project.json'),
      `${JSON.stringify(details, null, 2)}\n`,
      'utf-8'
    );

    await expect(store.loadProject(project.id)).rejects.toThrow(
      '项目索引中的项目路径与工作空间登记路径不一致'
    );
  });

  test('rejects a project index containing a document path outside the project', async () => {
    const project = await store.createProject(workspacePath, '文档路径边界');
    const details = await store.loadProject(project.id);
    details.documents.push({
      id: 'tampered-document',
      title: '越界文档',
      kind: 'local',
      storageType: 'MarkdownFile',
      directoryId: details.treeNodes[0].id,
      projectRelativePath: '../outside-secret.md',
      tags: [],
      note: '',
      createdAt: details.project.createdAt,
      updatedAt: details.project.updatedAt,
      lastOpenedAt: null,
      favorite: false
    });
    await writeFile(
      join(project.path, '.project-docs', 'project.json'),
      `${JSON.stringify(details, null, 2)}\n`,
      'utf-8'
    );

    await expect(store.loadProject(project.id)).rejects.toThrow(
      '项目文档路径必须位于项目目录内'
    );
  });

  test('rejects project names that cannot produce a valid folder name', async () => {
    await expect(store.createProject(workspacePath, '...')).rejects.toThrow(
      '项目名称不能生成有效文件名'
    );
  });

  test('copies a local document into the selected project directory', async () => {
    const project = await store.createProject(workspacePath, '需求归档');
    const details = await store.loadProject(project.id);
    const requirementStage = details.treeNodes.find((node) => node.name === '需求阶段');
    const sourceFile = join(workspacePath, 'source-requirement.md');
    await writeFile(sourceFile, '# 原始需求', 'utf-8');

    const document = await store.addLocalDocument({
      projectId: project.id,
      directoryId: requirementStage!.id,
      sourceFilePath: sourceFile,
      title: '登录需求',
      tags: ['需求', '登录'],
      note: '第一版需求'
    });

    expect(document.title).toBe('登录需求');
    expect(document.storageType).toBe('MarkdownFile');
    expect(document.originalPath).toBe(sourceFile);
    expect(document.projectRelativePath).toBe('需求阶段/登录需求.md');
    await expect(readFile(join(project.path, document.projectRelativePath), 'utf-8')).resolves.toBe(
      '# 原始需求'
    );
  });

  test('adds a dropped local document by path without opening a file picker', async () => {
    const project = await store.createProject(workspacePath, 'drop-file-import');
    const details = await store.loadProject(project.id);
    const requirementStage = details.treeNodes[0];
    const sourceFile = join(workspacePath, 'dropped-spec.txt');
    await writeFile(sourceFile, 'dropped file content', 'utf-8');

    const afterDrop = await store.addLocalDocumentByPath({
      projectId: project.id,
      directoryId: requirementStage.id,
      sourceFilePath: sourceFile,
      title: 'DroppedSpec'
    });

    const importedDocument = afterDrop.documents.find((document) => document.title === 'DroppedSpec')!;
    expect(importedDocument.projectRelativePath).toBe(`${requirementStage.relativePath}/DroppedSpec.txt`);
    expect(importedDocument.originalPath).toBe(sourceFile);
    await expect(readFile(join(project.path, importedDocument.projectRelativePath), 'utf-8')).resolves.toBe(
      'dropped file content'
    );
  });

  test('copies a local directory tree into the selected project directory and registers files', async () => {
    const project = await store.createProject(workspacePath, '目录导入');
    const details = await store.loadProject(project.id);
    const requirementStage = details.treeNodes.find((node) => node.name === '需求阶段')!;
    const sourceDirectory = join(workspacePath, 'source-specs');
    await mkdir(join(sourceDirectory, '子目录'), { recursive: true });
    await writeFile(join(sourceDirectory, '总说明.md'), '# 总说明', 'utf-8');
    await writeFile(join(sourceDirectory, '子目录', '接口.txt'), '接口说明', 'utf-8');

    const afterImport = await store.addLocalDirectory({
      projectId: project.id,
      directoryId: requirementStage.id,
      sourceDirectoryPath: sourceDirectory
    });

    const importedRoot = afterImport.treeNodes.find((node) => node.parentId === requirementStage.id && node.name === 'source-specs')!;
    const importedChild = afterImport.treeNodes.find((node) => node.parentId === importedRoot.id && node.name === '子目录')!;

    expect(importedRoot.relativePath).toBe('需求阶段/source-specs');
    expect(importedChild.relativePath).toBe('需求阶段/source-specs/子目录');
    expect(afterImport.documents.map((document) => document.title).sort()).toEqual(['总说明', '接口']);
    expect(afterImport.documents.find((document) => document.title === '总说明')?.directoryId).toBe(importedRoot.id);
    expect(afterImport.documents.find((document) => document.title === '接口')?.directoryId).toBe(importedChild.id);
    await expect(readFile(join(project.path, '需求阶段/source-specs/总说明.md'), 'utf-8')).resolves.toBe('# 总说明');
    await expect(readFile(join(project.path, '需求阶段/source-specs/子目录/接口.txt'), 'utf-8')).resolves.toBe('接口说明');
  });

  test('adds a dropped local directory by path without opening a folder picker', async () => {
    const project = await store.createProject(workspacePath, 'drop-directory-import');
    const details = await store.loadProject(project.id);
    const requirementStage = details.treeNodes[0];
    const sourceDirectory = join(workspacePath, 'dropped-folder');
    await mkdir(join(sourceDirectory, 'nested'), { recursive: true });
    await writeFile(join(sourceDirectory, 'nested', 'note.md'), '# dropped directory', 'utf-8');

    const afterDrop = await store.addLocalDirectoryByPath({
      projectId: project.id,
      directoryId: requirementStage.id,
      sourceDirectoryPath: sourceDirectory
    });

    const importedRoot = afterDrop.treeNodes.find(
      (node) => node.parentId === requirementStage.id && node.name === 'dropped-folder'
    )!;
    const importedChild = afterDrop.treeNodes.find((node) => node.parentId === importedRoot.id && node.name === 'nested')!;
    const importedDocument = afterDrop.documents.find((document) => document.directoryId === importedChild.id)!;
    expect(importedDocument.title).toBe('note');
    await expect(readFile(join(project.path, importedDocument.projectRelativePath), 'utf-8')).resolves.toBe(
      '# dropped directory'
    );
  });

  test('adds a remote directory shortcut without copying remote files', async () => {
    const project = await store.createProject(workspacePath, '远程资料');
    const details = await store.loadProject(project.id);
    const requirementStage = details.treeNodes.find((node) => node.name === '需求阶段')!;
    const remoteDirectoryPath = await mkdtemp(join(tmpdir(), 'project-docs-remote-shortcut-'));

    const afterAdd = await store.addRemoteDirectory({
      projectId: project.id,
      parentId: requirementStage.id,
      name: '共享资料',
      remotePath: remoteDirectoryPath
    });

    const remoteNode = afterAdd.treeNodes.find((node) => node.parentId === requirementStage.id && node.name === '共享资料')!;

    expect(remoteNode.directoryKind).toBe('remote');
    expect(remoteNode.remotePath).toBe(remoteDirectoryPath);
    expect(remoteNode.relativePath).toBe('需求阶段/共享资料.url');
    await expect(readFile(join(project.path, remoteNode.relativePath), 'utf-8')).resolves.toContain(
      `URL=file:///${remoteDirectoryPath.replaceAll('\\', '/')}`
    );
    expect(afterAdd.documents).toHaveLength(0);
  });

  test('registers readable linked directory contents as expandable remote nodes', async () => {
    const project = await store.createProject(workspacePath, 'remote-linked-tree');
    const details = await store.loadProject(project.id);
    const requirementStage = details.treeNodes[0];
    const remoteDirectoryPath = await mkdtemp(join(tmpdir(), 'project-docs-remote-'));
    await mkdir(join(remoteDirectoryPath, 'models'), { recursive: true });
    await writeFile(join(remoteDirectoryPath, 'readme.md'), '# remote readme', 'utf-8');
    await writeFile(join(remoteDirectoryPath, 'models', 'column.vsdx'), 'diagram', 'utf-8');

    const afterAdd = await store.addRemoteDirectory({
      projectId: project.id,
      parentId: requirementStage.id,
      name: 'RemoteSpecs',
      remotePath: remoteDirectoryPath
    });

    const remoteRoot = afterAdd.treeNodes.find((node) => node.parentId === requirementStage.id && node.name === 'RemoteSpecs')!;
    const remoteChild = afterAdd.treeNodes.find((node) => node.parentId === remoteRoot.id && node.name === 'models')!;
    const rootDocument = afterAdd.documents.find((document) => document.directoryId === remoteRoot.id && document.title === 'readme')!;
    const childDocument = afterAdd.documents.find((document) => document.directoryId === remoteChild.id && document.title === 'column')!;

    expect(remoteRoot.directoryKind).toBe('remote');
    expect(remoteRoot.remotePath).toBe(remoteDirectoryPath);
    expect(remoteChild.directoryKind).toBe('remote');
    expect(remoteChild.remotePath).toBe(join(remoteDirectoryPath, 'models'));
    expect(rootDocument.storageType).toBe('RemoteFile');
    expect(rootDocument.originalPath).toBe(join(remoteDirectoryPath, 'readme.md'));
    expect(store.getDocumentAbsolutePath(afterAdd, rootDocument)).toBe(join(remoteDirectoryPath, 'readme.md'));
    expect(childDocument.storageType).toBe('RemoteFile');
    expect(childDocument.originalPath).toBe(join(remoteDirectoryPath, 'models', 'column.vsdx'));
  });

  test('hydrates existing remote shortcuts without registered children when loading a project', async () => {
    const project = await store.createProject(workspacePath, 'remote-hydrate-tree');
    const details = await store.loadProject(project.id);
    const requirementStage = details.treeNodes[0];
    const remoteDirectoryPath = await mkdtemp(join(tmpdir(), 'project-docs-remote-hydrate-'));
    await mkdir(join(remoteDirectoryPath, 'drawings'), { recursive: true });
    await writeFile(join(remoteDirectoryPath, 'drawings', 'layout.md'), '# layout', 'utf-8');

    const createdAt = new Date().toISOString();
    const remoteRoot = {
      id: 'legacy-remote-root',
      name: 'LegacyRemote',
      parentId: requirementStage.id,
      stageType: requirementStage.stageType,
      relativePath: `${requirementStage.relativePath}/LegacyRemote.url`,
      directoryKind: 'remote' as const,
      remotePath: remoteDirectoryPath,
      isFixed: false,
      sortOrder: 20,
      createdAt,
      updatedAt: createdAt
    };
    const staleDetails = {
      ...details,
      treeNodes: [...details.treeNodes, remoteRoot]
    };
    await mkdir(join(project.path, '.project-docs'), { recursive: true });
    await writeFile(join(project.path, '.project-docs', 'project.json'), `${JSON.stringify(staleDetails, null, 2)}\n`, 'utf-8');

    const reloaded = await store.loadProject(project.id);

    const hydratedChild = reloaded.treeNodes.find((node) => node.parentId === remoteRoot.id && node.name === 'drawings')!;
    const hydratedDocument = reloaded.documents.find((document) => document.directoryId === hydratedChild.id && document.title === 'layout')!;
    expect(hydratedChild.directoryKind).toBe('remote');
    expect(hydratedDocument.storageType).toBe('RemoteFile');
    expect(hydratedDocument.originalPath).toBe(join(remoteDirectoryPath, 'drawings', 'layout.md'));
  });

  test('creates a Windows url shortcut for an online document', async () => {
    const project = await store.createProject(workspacePath, '在线资料');
    const details = await store.loadProject(project.id);
    const requirementStage = details.treeNodes.find((node) => node.name === '需求阶段');

    const document = await store.addOnlineDocument({
      projectId: project.id,
      directoryId: requirementStage!.id,
      title: '在线需求说明',
      url: 'https://example.com/spec',
      tags: ['在线文档'],
      note: '外部协作文档'
    });

    expect(document.storageType).toBe('OnlineShortcut');
    expect(document.url).toBe('https://example.com/spec');
    expect(document.projectRelativePath).toBe('需求阶段/在线需求说明.url');
    await expect(readFile(join(project.path, document.projectRelativePath), 'utf-8')).resolves.toContain(
      'URL=https://example.com/spec'
    );
  });

  test('rejects invalid online document urls', async () => {
    const project = await store.createProject(workspacePath, '在线资料');
    const details = await store.loadProject(project.id);
    const requirementStage = details.treeNodes.find((node) => node.name === '需求阶段');

    await expect(
      store.addOnlineDocument({
        projectId: project.id,
        directoryId: requirementStage!.id,
        title: '本地路径',
        url: 'file:///C:/tmp/spec.md'
      })
    ).rejects.toThrow('在线文档地址必须是 http 或 https 链接');
  });

  test('renames a directory and updates descendant document paths', async () => {
    const project = await store.createProject(workspacePath, '目录维护');
    const details = await store.loadProject(project.id);
    const requirementStage = details.treeNodes.find((node) => node.name === '需求阶段')!;
    const afterCreate = await store.createDirectory({
      projectId: project.id,
      parentId: requirementStage.id,
      name: '接口'
    });
    const apiDirectory = afterCreate.treeNodes.find((node) => node.name === '接口')!;
    await store.addOnlineDocument({
      projectId: project.id,
      directoryId: apiDirectory.id,
      title: '鉴权说明',
      url: 'https://example.com/auth'
    });

    const afterRename = await store.renameDirectory({
      projectId: project.id,
      directoryId: apiDirectory.id,
      name: '接口归档'
    });

    const renamedDirectory = afterRename.treeNodes.find((node) => node.id === apiDirectory.id)!;
    expect(renamedDirectory.relativePath).toBe('需求阶段/接口归档');
    expect(afterRename.documents[0].projectRelativePath).toBe('需求阶段/接口归档/鉴权说明.url');
    await expect(stat(join(project.path, afterRename.documents[0].projectRelativePath))).resolves.toBeDefined();
  });

  test('protects fixed directories and requires confirmation before deleting non-empty custom directories', async () => {
    const project = await store.createProject(workspacePath, '阶段保护');
    const details = await store.loadProject(project.id);
    const requirementStage = details.treeNodes.find((node) => node.name === '需求阶段')!;

    await expect(store.deleteDirectory(project.id, requirementStage.id, true)).rejects.toThrow(
      '固定阶段目录不能删除'
    );

    const afterCreate = await store.createDirectory({
      projectId: project.id,
      parentId: requirementStage.id,
      name: '待确认'
    });
    const customDirectory = afterCreate.treeNodes.find((node) => node.name === '待确认')!;
    await store.addOnlineDocument({
      projectId: project.id,
      directoryId: customDirectory.id,
      title: '待删链接',
      url: 'https://example.com/delete'
    });

    await expect(store.deleteDirectory(project.id, customDirectory.id, false)).rejects.toThrow(
      '目录非空，删除前需要确认'
    );

    const afterDelete = await store.deleteDirectory(project.id, customDirectory.id, true);
    expect(afterDelete.treeNodes.some((node) => node.id === customDirectory.id)).toBe(false);
    expect(afterDelete.documents).toHaveLength(0);
  });

  test('deletes a confirmed non-empty directory tree with descendant folders and documents', async () => {
    const project = await store.createProject(workspacePath, 'delete-directory-tree');
    const details = await store.loadProject(project.id);
    const requirementStage = details.treeNodes[0];
    const afterParentCreate = await store.createDirectory({
      projectId: project.id,
      parentId: requirementStage.id,
      name: 'parent'
    });
    const parentDirectory = afterParentCreate.treeNodes.find((node) => node.name === 'parent')!;
    const afterChildCreate = await store.createDirectory({
      projectId: project.id,
      parentId: parentDirectory.id,
      name: 'child'
    });
    const childDirectory = afterChildCreate.treeNodes.find((node) => node.parentId === parentDirectory.id && node.name === 'child')!;
    await store.addOnlineDocument({
      projectId: project.id,
      directoryId: childDirectory.id,
      title: 'nested-doc',
      url: 'https://example.com/nested-doc'
    });

    await expect(store.deleteDirectory(project.id, parentDirectory.id, false)).rejects.toThrow();

    const afterDelete = await store.deleteDirectory(project.id, parentDirectory.id, true);

    expect(afterDelete.treeNodes.some((node) => node.id === parentDirectory.id || node.id === childDirectory.id)).toBe(false);
    expect(afterDelete.documents.some((document) => document.directoryId === childDirectory.id)).toBe(false);
    await expect(stat(join(project.path, parentDirectory.relativePath))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  test('renames, favorites, opens, and deletes documents', async () => {
    const project = await store.createProject(workspacePath, '文档维护');
    const details = await store.loadProject(project.id);
    const requirementStage = details.treeNodes.find((node) => node.name === '需求阶段')!;
    const document = await store.addOnlineDocument({
      projectId: project.id,
      directoryId: requirementStage.id,
      title: '原始说明',
      url: 'https://example.com/original'
    });

    const afterRename = await store.renameDocument({
      projectId: project.id,
      documentId: document.id,
      title: '更新后的说明'
    });
    expect(afterRename.documents[0].title).toBe('更新后的说明');
    expect(afterRename.documents[0].projectRelativePath).toBe('需求阶段/更新后的说明.url');

    const afterFavorite = await store.toggleFavorite(project.id, document.id);
    expect(afterFavorite.documents[0].favorite).toBe(true);

    const afterOpen = await store.markDocumentOpened(project.id, document.id);
    expect(afterOpen.documents[0].lastOpenedAt).toEqual(expect.any(String));

    const afterDelete = await store.deleteDocument(project.id, document.id);
    expect(afterDelete.documents).toHaveLength(0);
    await expect(stat(join(project.path, '需求阶段/更新后的说明.url'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  test('moves a project document to another writable directory and updates its stored path', async () => {
    const project = await store.createProject(workspacePath, 'move-document');
    const details = await store.loadProject(project.id);
    const sourceDirectory = details.treeNodes[0];
    const targetDirectory = details.treeNodes[1];
    const document = await store.addOnlineDocument({
      projectId: project.id,
      directoryId: sourceDirectory.id,
      title: 'MoveMe',
      url: 'https://example.com/move-me'
    });

    const moved = await store.moveDocument({
      projectId: project.id,
      documentId: document.id,
      targetDirectoryId: targetDirectory.id
    });
    const movedDocument = moved.documents.find((candidate) => candidate.id === document.id)!;

    expect(movedDocument.directoryId).toBe(targetDirectory.id);
    expect(movedDocument.projectRelativePath).toBe(`${targetDirectory.relativePath}/MoveMe.url`);
    await expect(stat(join(project.path, sourceDirectory.relativePath, 'MoveMe.url'))).rejects.toMatchObject({
      code: 'ENOENT'
    });
    await expect(readFile(join(project.path, movedDocument.projectRelativePath), 'utf-8')).resolves.toContain(
      'https://example.com/move-me'
    );
  });

  test('searches documents by title, tags, note, path, and url', async () => {
    const project = await store.createProject(workspacePath, '检索项目');
    const details = await store.loadProject(project.id);
    const requirementStage = details.treeNodes.find((node) => node.name === '需求阶段');
    await store.addOnlineDocument({
      projectId: project.id,
      directoryId: requirementStage!.id,
      title: '接口需求',
      url: 'https://example.com/api-requirement',
      tags: ['接口'],
      note: '包含鉴权说明'
    });

    await expect(store.searchDocuments(project.id, '鉴权')).resolves.toHaveLength(1);
    await expect(store.searchDocuments(project.id, '接口')).resolves.toHaveLength(1);
    await expect(store.searchDocuments(project.id, 'api-requirement')).resolves.toHaveLength(1);
    await expect(store.searchDocuments(project.id, '不存在')).resolves.toHaveLength(0);
  });
});

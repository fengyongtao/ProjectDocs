import { describe, expect, test } from 'vitest';
import { createProjectDocsClient } from '../src/renderer/src/projectDocsClient';
import type { ProjectDocsApi } from '../src/shared/types';

describe('createProjectDocsClient', () => {
  test('uses electron preload api when it is available', async () => {
    const electronApi = {
      getRuntimeMode: () => 'electron'
    } as unknown as ProjectDocsApi;

    const client = createProjectDocsClient(electronApi);

    expect(client.runtimeMode).toBe('electron');
    expect(client.api).toBe(electronApi);
  });

  test('preload api exposes path-based drag import operations', async () => {
    const preloadSource = await import('node:fs/promises').then((fs) => fs.readFile('src/preload/index.ts', 'utf-8'));
    const typesSource = await import('node:fs/promises').then((fs) => fs.readFile('src/shared/types.ts', 'utf-8'));
    const mainSource = await import('node:fs/promises').then((fs) => fs.readFile('src/main/index.ts', 'utf-8'));

    expect(typesSource).toContain('addLocalDocumentByPath');
    expect(typesSource).toContain('addLocalDirectoryByPath');
    expect(typesSource).toContain('shareProject');
    expect(typesSource).toContain('inspectDroppedPath');
    expect(typesSource).toContain('getPathForFile');
    expect(typesSource).toContain('moveDocument');
    expect(typesSource).toContain('clearOnlineDocumentSession');
    expect(preloadSource).toContain('webUtils.getPathForFile');
    expect(preloadSource).toContain("ipcRenderer.invoke('project:share'");
    expect(preloadSource).toContain("ipcRenderer.invoke('document:addLocalByPath'");
    expect(preloadSource).toContain("ipcRenderer.invoke('directory:addLocalByPath'");
    expect(preloadSource).toContain("ipcRenderer.invoke('drag-drop:inspectPath'");
    expect(preloadSource).toContain("ipcRenderer.invoke('document:move'");
    expect(preloadSource).toContain("ipcRenderer.invoke('online-document-auth:clear-session'");
    expect(mainSource).toContain("ipcMain.handle('drag-drop:inspectPath'");
    expect(mainSource).toContain("ipcMain.handle('project:share'");
    expect(mainSource).toContain('createProjectSharePackage(details)');
    expect(mainSource).toContain('shell.showItemInFolder(sharePackage.zipPath)');
    expect(mainSource).toContain("ipcMain.handle('document:addLocalByPath'");
    expect(mainSource).toContain("ipcMain.handle('directory:addLocalByPath'");
    expect(mainSource).toContain("ipcMain.handle('document:move'");
    expect(mainSource).toContain("ipcMain.handle('online-document-auth:clear-session'");
  });

  test('provides browser demo api when preload api is missing', async () => {
    const client = createProjectDocsClient(undefined);

    expect(client.runtimeMode).toBe('browser-demo');
    const settings = await client.api.getSettings();
    expect(settings.workspacePath).toBe('BrowserDemoWorkspace');

    const project = await client.api.createProject('BrowserDemoWorkspace', '演示项目');
    const details = await client.api.openProject(project.id);
    expect(details.treeNodes.map((node) => node.name)).toEqual(['需求阶段', '开发阶段', '测试阶段', '运维阶段']);
  });

  test('browser demo api keeps directory and document operations consistent', async () => {
    const client = createProjectDocsClient(undefined);
    const project = await client.api.createProject('BrowserDemoWorkspace', '演示项目');
    const details = await client.api.openProject(project.id);
    const requirementStage = details.treeNodes.find((node) => node.name === '需求阶段')!;

    const afterCreate = await client.api.createDirectory({
      projectId: project.id,
      parentId: requirementStage.id,
      name: '接口'
    });
    const apiDirectory = afterCreate.treeNodes.find((node) => node.name === '接口')!;

    await client.api.addOnlineDocument({
      projectId: project.id,
      directoryId: apiDirectory.id,
      title: '鉴权说明',
      url: 'https://example.com/auth'
    });

    await expect(client.api.deleteDirectory(project.id, apiDirectory.id, false)).rejects.toThrow(
      '目录非空，删除前需要确认'
    );

    const afterDirectoryRename = await client.api.renameDirectory({
      projectId: project.id,
      directoryId: apiDirectory.id,
      name: '接口归档'
    });
    expect(afterDirectoryRename.treeNodes.find((node) => node.id === apiDirectory.id)?.relativePath).toBe(
      '需求阶段/接口归档'
    );
    expect(afterDirectoryRename.documents[0].projectRelativePath).toBe('需求阶段/接口归档/鉴权说明.url');

    const afterDocumentRename = await client.api.renameDocument({
      projectId: project.id,
      documentId: afterDirectoryRename.documents[0].id,
      title: '更新后的说明'
    });
    expect(afterDocumentRename.documents[0].projectRelativePath).toBe('需求阶段/接口归档/更新后的说明.url');

    const afterDocumentMove = await client.api.moveDocument({
      projectId: project.id,
      documentId: afterDocumentRename.documents[0].id,
      targetDirectoryId: requirementStage.id
    });
    expect(afterDocumentMove.documents[0].directoryId).toBe(requirementStage.id);

    const afterFavorite = await client.api.toggleFavorite(project.id, afterDocumentMove.documents[0].id);
    expect(afterFavorite.documents[0].favorite).toBe(true);

    const afterOpen = await client.api.openDocument(project.id, afterDocumentMove.documents[0].id);
    expect(afterOpen.documents[0].lastOpenedAt).toEqual(expect.any(String));

    const afterDelete = await client.api.deleteDocument(project.id, afterDocumentMove.documents[0].id);
    expect(afterDelete.documents).toHaveLength(0);
    await expect(client.api.shareProject(project.id)).resolves.toBeUndefined();
  });
});

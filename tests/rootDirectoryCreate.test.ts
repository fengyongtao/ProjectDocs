import { mkdir, mkdtemp, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, test } from 'vitest';
import { ProjectFileStore } from '../src/main/services/projectFileStore';

describe('root directory creation', () => {
  let workspacePath: string;
  let store: ProjectFileStore;

  beforeEach(async () => {
    workspacePath = await mkdtemp(join(tmpdir(), 'project-docs-root-'));
    store = new ProjectFileStore();
  });

  test('creates custom directories at the project root', async () => {
    const project = await store.createProject(workspacePath, 'root-custom-directory');

    const afterCreate = await store.createDirectory({
      projectId: project.id,
      parentId: null,
      name: 'project-assets'
    });

    const rootDirectory = afterCreate.treeNodes.find(
      (node) => node.parentId === null && node.name === 'project-assets'
    );

    expect(rootDirectory).toBeDefined();
    expect(rootDirectory?.isFixed).toBe(false);
    expect(rootDirectory?.relativePath).toBe('project-assets');
    await expect(stat(join(project.path, 'project-assets'))).resolves.toMatchObject({
      isDirectory: expect.any(Function)
    });
  });

  test('rejects duplicate custom root directory names', async () => {
    const project = await store.createProject(workspacePath, 'root-duplicate-directory');
    await mkdir(join(project.path, 'project-assets'));

    await expect(
      store.createDirectory({
        projectId: project.id,
        parentId: null,
        name: 'project-assets'
      })
    ).rejects.toThrow();
  });
});

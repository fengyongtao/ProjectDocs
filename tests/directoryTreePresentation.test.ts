import { describe, expect, test } from 'vitest';
import type { DocumentItem, ProjectDetails, TreeNode } from '../src/shared/types';
import {
  compareTreeDirectories,
  compareTreeDocuments,
  findAddedTreeItems
} from '../src/renderer/src/directoryTreePresentation';

describe('directory tree presentation', () => {
  test('keeps fixed stages in business order and naturally sorts custom directories', () => {
    const directories = [
      createTreeNode({ id: 'custom-10', name: '目录10', sortOrder: 60 }),
      createTreeNode({ id: 'testing', name: '测试阶段', sortOrder: 30, isFixed: true }),
      createTreeNode({ id: 'custom-2', name: '目录2', sortOrder: 50 }),
      createTreeNode({ id: 'requirements', name: '需求阶段', sortOrder: 10, isFixed: true })
    ];

    expect([...directories].sort(compareTreeDirectories).map((node) => node.id)).toEqual([
      'requirements',
      'testing',
      'custom-2',
      'custom-10'
    ]);
  });

  test('sorts tree documents by their visible names without hidden favorite pinning', () => {
    const documents = [
      createDocument({ id: 'file-10', title: '文件10', favorite: true }),
      createDocument({ id: 'file-2', title: '文件2', favorite: false })
    ];

    expect([...documents].sort(compareTreeDocuments).map((document) => document.id)).toEqual([
      'file-2',
      'file-10'
    ]);
  });

  test('finds a directly added document and ignores normal refreshes', () => {
    const previous = createProjectDetails({ documents: [createDocument({ id: 'existing' })] });
    const next = createProjectDetails({
      documents: [createDocument({ id: 'existing' }), createDocument({ id: 'added' })]
    });

    const added = findAddedTreeItems(previous, next);
    expect([...added.documentIds]).toEqual(['added']);
    expect(added.targetId).toBe('added');
    expect(findAddedTreeItems(next, next).targetId).toBeNull();
  });

  test('highlights only the visible root when importing a directory tree', () => {
    const previous = createProjectDetails();
    const importedRoot = createTreeNode({ id: 'imported', parentId: 'stage' });
    const importedChild = createTreeNode({ id: 'nested', parentId: 'imported' });
    const next = createProjectDetails({
      treeNodes: [...previous.treeNodes, importedRoot, importedChild],
      documents: [createDocument({ id: 'nested-file', directoryId: 'nested' })]
    });

    const added = findAddedTreeItems(previous, next);
    expect([...added.directoryIds]).toEqual(['imported']);
    expect([...added.documentIds]).toEqual([]);
    expect(added.targetId).toBe('imported');
  });
});

function createProjectDetails(update: Partial<ProjectDetails> = {}): ProjectDetails {
  return {
    project: {
      id: 'project',
      name: '项目',
      path: 'C:/workspace/project',
      createdAt: '2026-07-15T00:00:00.000Z',
      updatedAt: '2026-07-15T00:00:00.000Z'
    },
    treeNodes: [createTreeNode({ id: 'stage', name: '需求阶段', isFixed: true, sortOrder: 10 })],
    documents: [],
    ...update
  };
}

function createTreeNode(update: Partial<TreeNode> = {}): TreeNode {
  return {
    id: 'directory',
    name: '目录',
    parentId: null,
    stageType: 'requirements',
    relativePath: '目录',
    directoryKind: 'local',
    isFixed: false,
    sortOrder: 20,
    createdAt: '2026-07-15T00:00:00.000Z',
    updatedAt: '2026-07-15T00:00:00.000Z',
    ...update
  };
}

function createDocument(update: Partial<DocumentItem> = {}): DocumentItem {
  return {
    id: 'document',
    title: '文件',
    kind: 'local',
    storageType: 'ImportedLocalFile',
    directoryId: 'stage',
    projectRelativePath: '需求阶段/文件.txt',
    tags: [],
    note: '',
    createdAt: '2026-07-15T00:00:00.000Z',
    updatedAt: '2026-07-15T00:00:00.000Z',
    lastOpenedAt: null,
    favorite: false,
    ...update
  };
}

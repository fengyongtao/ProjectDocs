import { describe, expect, test } from 'vitest';
import type { DocumentItem, TreeNode } from '../src/shared/types';
import {
  filterDirectoryTreeForSearch,
  resolveDirectoryTreeExpandedIds,
  toggleSearchDirectoryCollapsedIds
} from '../src/renderer/src/directoryTreeSearch';

describe('filterDirectoryTreeForSearch', () => {
  test('keeps document matches with their parent directory path and expands the path', () => {
    const nodes = [
      createTreeNode({ id: 'requirements', name: '需求阶段', parentId: null, relativePath: '需求阶段', sortOrder: 1 }),
      createTreeNode({
        id: 'drawing',
        name: '布置图需求',
        parentId: 'requirements',
        relativePath: '需求阶段/布置图需求',
        sortOrder: 1
      }),
      createTreeNode({ id: 'testing', name: '测试阶段', parentId: null, relativePath: '测试阶段', sortOrder: 3 })
    ];
    const documents = [
      createDocument({
        id: 'section-rule',
        title: '截面类型和有无槽口判定和定义',
        directoryId: 'drawing',
        projectRelativePath: '需求阶段/布置图需求/截面类型和有无槽口判定和定义.url'
      }),
      createDocument({
        id: 'unrelated',
        title: '测试记录',
        directoryId: 'testing',
        projectRelativePath: '测试阶段/测试记录.md'
      })
    ];

    const result = filterDirectoryTreeForSearch(nodes, documents, '槽口');

    expect(result.nodes.map((node) => node.id)).toEqual(['requirements', 'drawing']);
    expect(result.documents.map((document) => document.id)).toEqual(['section-rule']);
    expect([...result.expandedDirectoryIds].sort()).toEqual(['drawing', 'requirements']);
  });

  test('requires all query tokens to match before including a document', () => {
    const nodes = [
      createTreeNode({ id: 'requirements', name: 'requirements', parentId: null, relativePath: 'requirements', sortOrder: 1 }),
      createTreeNode({
        id: 'design',
        name: 'design',
        parentId: 'requirements',
        relativePath: 'requirements/design',
        sortOrder: 1
      })
    ];
    const documents = [
      createDocument({
        id: 'beam-alpha',
        title: 'beam',
        directoryId: 'design',
        projectRelativePath: 'requirements/design/beam.md',
        note: 'alpha'
      }),
      createDocument({
        id: 'anchor-only',
        title: 'anchor',
        directoryId: 'design',
        projectRelativePath: 'requirements/design/anchor.md',
        note: 'alpha'
      }),
      createDocument({
        id: 'beam-beta',
        title: 'beam',
        directoryId: 'design',
        projectRelativePath: 'requirements/design/beam.md',
        note: 'beta'
      })
    ];

    const result = filterDirectoryTreeForSearch(nodes, documents, 'beam alpha');

    expect(result.documents.map((document) => document.id)).toEqual(['beam-alpha']);
  });

  test('does not match every descendant only because an ancestor path contains the query', () => {
    const nodes = [
      createTreeNode({ id: 'requirements', name: '需求阶段', parentId: null, relativePath: '需求阶段', sortOrder: 1 }),
      createTreeNode({
        id: 'drawing',
        name: '布置图需求',
        parentId: 'requirements',
        relativePath: '需求阶段/布置图需求',
        sortOrder: 1
      }),
      createTreeNode({
        id: 'attributes',
        name: 'attributes',
        parentId: 'drawing',
        relativePath: '需求阶段/布置图需求/attributes',
        sortOrder: 1
      })
    ];
    const documents = [
      createDocument({
        id: 'snapshot',
        title: 'D058abe12.dpm',
        directoryId: 'attributes',
        projectRelativePath: '需求阶段/布置图需求/attributes/D058abe12.dpm'
      })
    ];

    const result = filterDirectoryTreeForSearch(nodes, documents, '需求');

    expect(result.nodes.map((node) => node.id)).toEqual(['requirements', 'drawing']);
    expect(result.documents).toEqual([]);
    expect([...result.expandedDirectoryIds].sort()).toEqual(['drawing', 'requirements']);
  });

  test('uses only matched paths while searching instead of keeping every previously expanded directory', () => {
    const currentExpandedDirectoryIds = new Set<string>(['requirements', 'drawing', 'testing']);
    const searchExpandedDirectoryIds = new Set<string>(['requirements', 'drawing']);

    const result = resolveDirectoryTreeExpandedIds(
      true,
      currentExpandedDirectoryIds,
      searchExpandedDirectoryIds,
      new Set<string>()
    );

    expect([...result].sort()).toEqual(['drawing', 'requirements']);
  });

  test('keeps manually collapsed matched directories collapsed during the current search', () => {
    const result = resolveDirectoryTreeExpandedIds(
      true,
      new Set<string>(['requirements', 'drawing']),
      new Set<string>(['requirements', 'drawing']),
      new Set<string>(['drawing'])
    );

    expect([...result].sort()).toEqual(['requirements']);
  });

  test('removes collapsed search descendants from the effective expanded set', () => {
    const nodes = [
      createTreeNode({ id: 'requirements', name: '需求阶段', parentId: null, relativePath: '需求阶段', sortOrder: 1 }),
      createTreeNode({ id: 'drawing', name: '布置图需求', parentId: 'requirements', relativePath: '需求阶段/布置图需求', sortOrder: 1 }),
      createTreeNode({ id: 'snapshots', name: 'snapshots', parentId: 'drawing', relativePath: '需求阶段/布置图需求/snapshots', sortOrder: 1 })
    ];

    const result = resolveDirectoryTreeExpandedIds(
      true,
      new Set<string>(),
      new Set<string>(['requirements', 'drawing', 'snapshots']),
      new Set<string>(['drawing']),
      nodes
    );

    expect([...result].sort()).toEqual(['requirements']);
  });

  test('collapses a searched directory with its descendants and expands only the clicked directory back', () => {
    const nodes = [
      createTreeNode({ id: 'requirements', name: '需求阶段', parentId: null, relativePath: '需求阶段', sortOrder: 1 }),
      createTreeNode({ id: 'drawing', name: '布置图需求', parentId: 'requirements', relativePath: '需求阶段/布置图需求', sortOrder: 1 }),
      createTreeNode({ id: 'snapshots', name: 'snapshots', parentId: 'drawing', relativePath: '需求阶段/布置图需求/snapshots', sortOrder: 1 })
    ];

    const collapsed = toggleSearchDirectoryCollapsedIds(nodes, new Set<string>(), 'drawing');
    const expandedAgain = toggleSearchDirectoryCollapsedIds(nodes, collapsed, 'drawing');

    expect([...collapsed].sort()).toEqual(['drawing', 'snapshots']);
    expect([...expandedAgain].sort()).toEqual(['snapshots']);
  });
});

function createTreeNode(update: Pick<TreeNode, 'id' | 'name' | 'parentId' | 'relativePath' | 'sortOrder'>): TreeNode {
  return {
    stageType: 'requirements',
    directoryKind: 'local',
    remotePath: undefined,
    isFixed: false,
    createdAt: '2026-06-30T00:00:00.000Z',
    updatedAt: '2026-06-30T00:00:00.000Z',
    ...update
  };
}

function createDocument(
  update: Pick<DocumentItem, 'id' | 'title' | 'directoryId' | 'projectRelativePath'> &
    Partial<Pick<DocumentItem, 'note'>>
): DocumentItem {
  return {
    kind: 'online',
    storageType: 'OnlineShortcut',
    originalPath: undefined,
    url: undefined,
    tags: [],
    note: '',
    createdAt: '2026-06-30T00:00:00.000Z',
    updatedAt: '2026-06-30T00:00:00.000Z',
    lastOpenedAt: null,
    favorite: false,
    ...update
  };
}

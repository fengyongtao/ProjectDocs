import type { DocumentItem, TreeNode } from '../../shared/types';
import { documentDisplayName } from './documentDisplay';

export interface DirectoryTreeSearchResult {
  nodes: TreeNode[];
  documents: DocumentItem[];
  expandedDirectoryIds: Set<string>;
}

export function filterDirectoryTreeForSearch(
  nodes: TreeNode[],
  documents: DocumentItem[],
  query: string
): DirectoryTreeSearchResult {
  const normalizedQueries = normalizeDirectoryTreeSearchQuery(query);
  if (normalizedQueries.length === 0) {
    return {
      nodes,
      documents,
      expandedDirectoryIds: new Set<string>()
    };
  }

  const nodeById = new Map<string, TreeNode>(nodes.map((node) => [node.id, node]));
  const includedNodeIds = new Set<string>();
  const includedDocumentIds = new Set<string>();
  const expandedDirectoryIds = new Set<string>();

  for (const node of nodes) {
    if (matchesDirectory(node, normalizedQueries)) {
      includeDirectoryPath(node.id, nodeById, includedNodeIds, expandedDirectoryIds);
    }
  }

  for (const document of documents) {
    if (matchesDirectoryDocument(document, normalizedQueries)) {
      includedDocumentIds.add(document.id);
      includeDirectoryPath(document.directoryId, nodeById, includedNodeIds, expandedDirectoryIds);
    }
  }

  return {
    nodes: nodes.filter((node) => includedNodeIds.has(node.id)),
    documents: documents.filter((document) => includedDocumentIds.has(document.id)),
    expandedDirectoryIds
  };
}

export function resolveDirectoryTreeExpandedIds(
  isSearchingTree: boolean,
  currentExpandedDirectoryIds: Set<string>,
  searchExpandedDirectoryIds: Set<string>,
  searchCollapsedDirectoryIds: Set<string>,
  treeNodes: TreeNode[] = []
): Set<string> {
  if (!isSearchingTree) {
    return currentExpandedDirectoryIds;
  }

  const collapsedDirectoryIds = collectDirectoryIdsWithDescendants(treeNodes, searchCollapsedDirectoryIds);
  return new Set<string>(
    [...searchExpandedDirectoryIds].filter((directoryId) => !collapsedDirectoryIds.has(directoryId))
  );
}

export function toggleSearchDirectoryCollapsedIds(
  nodes: TreeNode[],
  currentCollapsedDirectoryIds: Set<string>,
  directoryId: string
): Set<string> {
  const nextCollapsedDirectoryIds = new Set<string>(currentCollapsedDirectoryIds);
  if (nextCollapsedDirectoryIds.has(directoryId)) {
    nextCollapsedDirectoryIds.delete(directoryId);
    return nextCollapsedDirectoryIds;
  }

  for (const collapsedDirectoryId of collectDirectoryIdsWithDescendants(nodes, new Set<string>([directoryId]))) {
    nextCollapsedDirectoryIds.add(collapsedDirectoryId);
  }
  return nextCollapsedDirectoryIds;
}

function normalizeDirectoryTreeSearchQuery(query: string): string[] {
  return query
    .trim()
    .toLocaleLowerCase()
    .split(/[\s,，;；|\\/]+/)
    .map((token) => token.trim())
    .filter((token) => token.length > 0);
}

function matchesDirectory(node: TreeNode, normalizedQueries: string[]): boolean {
  return matchesAllQueries(
    [node.name, pathLeafName(node.remotePath ?? '')],
    normalizedQueries
  );
}

function matchesDirectoryDocument(document: DocumentItem, normalizedQueries: string[]): boolean {
  return matchesAllQueries(
    [
      documentDisplayName(document),
      document.title,
      pathLeafName(document.projectRelativePath),
      pathLeafName(document.originalPath ?? ''),
      document.url ?? '',
      document.note,
      ...document.tags
    ],
    normalizedQueries
  );
}

function matchesAllQueries(fields: string[], normalizedQueries: string[]): boolean {
  const searchableText = fields.map((field) => field.toLocaleLowerCase()).join(' ');
  return normalizedQueries.every((normalizedQuery) => searchableText.includes(normalizedQuery));
}

function pathLeafName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;
}

function collectDirectoryIdsWithDescendants(nodes: TreeNode[], directoryIds: Set<string>): Set<string> {
  const collectedDirectoryIds = new Set<string>(directoryIds);
  if (nodes.length === 0 || directoryIds.size === 0) {
    return collectedDirectoryIds;
  }

  const childIdsByParentId = new Map<string, string[]>();
  for (const node of nodes) {
    if (!node.parentId) {
      continue;
    }
    childIdsByParentId.set(node.parentId, [...(childIdsByParentId.get(node.parentId) ?? []), node.id]);
  }

  const collectDescendants = (directoryId: string): void => {
    for (const childId of childIdsByParentId.get(directoryId) ?? []) {
      if (collectedDirectoryIds.has(childId)) {
        continue;
      }
      collectedDirectoryIds.add(childId);
      collectDescendants(childId);
    }
  };

  for (const directoryId of directoryIds) {
    collectDescendants(directoryId);
  }
  return collectedDirectoryIds;
}

function includeDirectoryPath(
  directoryId: string,
  nodeById: Map<string, TreeNode>,
  includedNodeIds: Set<string>,
  expandedDirectoryIds: Set<string>
): void {
  let currentNode = nodeById.get(directoryId) ?? null;

  while (currentNode) {
    includedNodeIds.add(currentNode.id);
    expandedDirectoryIds.add(currentNode.id);
    currentNode = currentNode.parentId ? nodeById.get(currentNode.parentId) ?? null : null;
  }
}

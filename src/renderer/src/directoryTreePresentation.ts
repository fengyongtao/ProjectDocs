import type { DocumentItem, ProjectDetails, TreeNode } from '../../shared/types';
import { documentDisplayName } from './documentDisplay';

const treeItemNameCollator = new Intl.Collator('zh-CN', {
  numeric: true,
  sensitivity: 'base'
});

export interface AddedTreeItems {
  directoryIds: Set<string>;
  documentIds: Set<string>;
  targetId: string | null;
}

export type TreeItemReference = {
  kind: 'directory' | 'document';
  id: string;
};

export type ProjectTreeSnapshot = {
  projectId: string;
  directoryIds: ReadonlySet<string>;
  documentIds: ReadonlySet<string>;
};

export interface TreeAdditions {
  directoryIds: string[];
  documentIds: string[];
  directoryIdsToExpand: string[];
  primaryItem: TreeItemReference | null;
}

export function compareTreeDirectories(left: TreeNode, right: TreeNode): number {
  if (left.isFixed && right.isFixed && left.sortOrder !== right.sortOrder) {
    return left.sortOrder - right.sortOrder;
  }
  if (left.isFixed !== right.isFixed) {
    return left.isFixed ? -1 : 1;
  }

  return (
    treeItemNameCollator.compare(left.name, right.name) ||
    left.sortOrder - right.sortOrder ||
    left.id.localeCompare(right.id)
  );
}

export function compareTreeDocuments(left: DocumentItem, right: DocumentItem): number {
  return (
    treeItemNameCollator.compare(documentDisplayName(left), documentDisplayName(right)) ||
    left.id.localeCompare(right.id)
  );
}

export function findAddedTreeItems(
  previousDetails: ProjectDetails | null,
  nextDetails: ProjectDetails
): AddedTreeItems {
  if (!previousDetails || previousDetails.project.id !== nextDetails.project.id) {
    return emptyAddedTreeItems();
  }

  const previousDirectoryIds = new Set<string>(previousDetails.treeNodes.map((node) => node.id));
  const previousDocumentIds = new Set<string>(previousDetails.documents.map((document) => document.id));
  const allAddedDirectoryIds = new Set<string>(
    nextDetails.treeNodes.filter((node) => !previousDirectoryIds.has(node.id)).map((node) => node.id)
  );

  // Imported directory trees can add many descendants at once. Highlight their visible root
  // instead of flashing every file nested inside the new subtree.
  const addedDirectories = nextDetails.treeNodes.filter(
    (node) => allAddedDirectoryIds.has(node.id) && (!node.parentId || !allAddedDirectoryIds.has(node.parentId))
  );
  const addedDocuments = nextDetails.documents.filter(
    (document) =>
      !previousDocumentIds.has(document.id) && !allAddedDirectoryIds.has(document.directoryId)
  );
  const directoryIds = new Set<string>(addedDirectories.map((node) => node.id));
  const documentIds = new Set<string>(addedDocuments.map((document) => document.id));

  return {
    directoryIds,
    documentIds,
    targetId: addedDirectories[0]?.id ?? addedDocuments[0]?.id ?? null
  };
}

export function snapshotProjectTree(details: ProjectDetails | null): ProjectTreeSnapshot | null {
  if (!details) {
    return null;
  }

  return {
    projectId: details.project.id,
    directoryIds: new Set<string>(details.treeNodes.map((node) => node.id)),
    documentIds: new Set<string>(details.documents.map((document) => document.id))
  };
}

export function findTreeAdditions(
  previous: ProjectTreeSnapshot | null,
  nextDetails: ProjectDetails
): TreeAdditions {
  if (!previous || previous.projectId !== nextDetails.project.id) {
    return emptyTreeAdditions();
  }

  const allAddedDirectoryIds = new Set<string>(
    nextDetails.treeNodes.filter((node) => !previous.directoryIds.has(node.id)).map((node) => node.id)
  );
  const addedDirectories = nextDetails.treeNodes.filter(
    (node) => allAddedDirectoryIds.has(node.id) && (!node.parentId || !allAddedDirectoryIds.has(node.parentId))
  );
  const addedDocuments = nextDetails.documents.filter(
    (document) => !previous.documentIds.has(document.id) && !allAddedDirectoryIds.has(document.directoryId)
  );
  const primaryItem: TreeItemReference | null = addedDirectories[0]
    ? { kind: 'directory', id: addedDirectories[0].id }
    : addedDocuments[0]
      ? { kind: 'document', id: addedDocuments[0].id }
      : null;

  return {
    directoryIds: addedDirectories.map((node) => node.id),
    documentIds: addedDocuments.map((document) => document.id),
    directoryIdsToExpand: collectDirectoriesToExpand(nextDetails, addedDirectories, addedDocuments),
    primaryItem
  };
}

function collectDirectoriesToExpand(
  details: ProjectDetails,
  addedDirectories: TreeNode[],
  addedDocuments: DocumentItem[]
): string[] {
  const directoriesById = new Map<string, TreeNode>(details.treeNodes.map((node) => [node.id, node]));
  const directoryIds = new Set<string>();
  const startingDirectoryIds = [
    ...addedDirectories.map((node) => node.parentId),
    ...addedDocuments.map((document) => document.directoryId)
  ];

  for (const startingDirectoryId of startingDirectoryIds) {
    let currentDirectoryId = startingDirectoryId;
    while (currentDirectoryId) {
      directoryIds.add(currentDirectoryId);
      currentDirectoryId = directoriesById.get(currentDirectoryId)?.parentId ?? null;
    }
  }

  return [...directoryIds];
}

function emptyTreeAdditions(): TreeAdditions {
  return {
    directoryIds: [],
    documentIds: [],
    directoryIdsToExpand: [],
    primaryItem: null
  };
}

function emptyAddedTreeItems(): AddedTreeItems {
  return {
    directoryIds: new Set<string>(),
    documentIds: new Set<string>(),
    targetId: null
  };
}

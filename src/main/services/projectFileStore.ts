import { copyFile, cp, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { FIXED_STAGE_DEFINITIONS } from '../../shared/stages';
import {
  assertRealPathInsideRoot,
  resolveDocumentAbsolutePath,
  resolveProjectRelativePath
} from './projectPath';
import type {
  AddLocalDirectoryInput,
  AddLocalDocumentInput,
  AddOnlineDocumentInput,
  AddRemoteDirectoryInput,
  CreateDirectoryInput,
  DocumentItem,
  DocumentStorageType,
  ProjectDetails,
  ProjectInfo,
  RenameDirectoryInput,
  RenameDocumentInput,
  MoveDocumentInput,
  TreeNode
} from '../../shared/types';

interface WorkspaceRegistry {
  projects: ProjectInfo[];
}

const WORKSPACE_META_DIR = '.project-docs';
const WORKSPACE_REGISTRY_FILE = 'projects.json';
const PROJECT_META_FILE = 'project.json';
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.bmp', '.webp', '.svg']);
const MARKDOWN_EXTENSIONS = new Set(['.md', '.markdown']);
const REMOTE_DIRECTORY_SCAN_TIMEOUT_MS = 5000;

interface DirectoryEntry {
  name: string;
  isDirectory: () => boolean;
  isFile: () => boolean;
}

export class ProjectFileStore {
  private readonly projectPaths: Map<string, string> = new Map<string, string>();

  async initializeWorkspace(workspacePath: string): Promise<void> {
    await mkdir(this.workspaceMetaPath(workspacePath), { recursive: true });

    try {
      await stat(this.workspaceRegistryPath(workspacePath));
    } catch {
      await this.writeRegistry(workspacePath, { projects: [] });
    }
  }

  async listProjects(workspacePath: string): Promise<ProjectInfo[]> {
    await this.initializeWorkspace(workspacePath);
    const registry = await this.readRegistry(workspacePath);
    const existingProjects: ProjectInfo[] = [];

    for (const project of registry.projects) {
      try {
        await stat(this.projectMetadataPath(project.path));
        await assertRealPathInsideRoot(workspacePath, project.path, '项目路径必须位于工作空间内');
        this.projectPaths.set(project.id, project.path);
        existingProjects.push(project);
      } catch {
        // Missing project folders are ignored so stale settings never block startup.
      }
    }

    if (existingProjects.length !== registry.projects.length) {
      await this.writeRegistry(workspacePath, { projects: existingProjects });
    }

    return existingProjects;
  }

  async createProject(workspacePath: string, name: string): Promise<ProjectInfo> {
    await this.initializeWorkspace(workspacePath);

    const createdAt = nowIso();
    const project: ProjectInfo = {
      id: randomUUID(),
      name: requireName(name, '项目名称'),
      path: await this.createUniqueProjectPath(workspacePath, name),
      createdAt,
      updatedAt: createdAt
    };

    await mkdir(this.projectMetaPath(project.path), { recursive: true });
    const treeNodes = await this.createFixedStageNodes(project.path, createdAt);
    const details: ProjectDetails = { project, treeNodes, documents: [] };
    await this.writeProject(details);

    const registry = await this.readRegistry(workspacePath);
    registry.projects.push(project);
    await this.writeRegistry(workspacePath, registry);
    this.projectPaths.set(project.id, project.path);

    return project;
  }

  async loadProject(projectId: string): Promise<ProjectDetails> {
    const projectPath = this.resolveProjectPath(projectId);
    const details = JSON.parse(await readFile(this.projectMetadataPath(projectPath), 'utf-8')) as ProjectDetails;
    validateLoadedProject(details, projectId, projectPath);
    this.projectPaths.set(projectId, projectPath);
    if (await hydrateExistingRemoteDirectories(details)) {
      touchProject(details);
      await this.writeProject(details);
    }
    return details;
  }

  async createDirectory(input: CreateDirectoryInput): Promise<ProjectDetails> {
    const details = await this.loadProject(input.projectId);
    const parent = input.parentId ? findTreeNode(details, input.parentId) : null;
    if (parent) {
      assertWritableProjectDirectory(parent);
    }
    const createdAt = nowIso();
    const directoryName = requireName(input.name, '目录名称');
    const parentRelativePath = parent?.relativePath ?? '';
    const relativePath = toProjectRelativePath(parentRelativePath, requireSafeFileName(directoryName, '目录名称'));
    const directoryPath = join(details.project.path, relativePath);

    await ensureUniquePath(directoryPath);
    await mkdir(directoryPath, { recursive: false });

    details.treeNodes.push({
      id: randomUUID(),
      name: directoryName,
      parentId: parent?.id ?? null,
      stageType: parent?.stageType ?? FIXED_STAGE_DEFINITIONS[0].type,
      relativePath,
      isFixed: false,
      sortOrder: nextSortOrder(details.treeNodes, parent?.id ?? null),
      createdAt,
      updatedAt: createdAt
    });
    touchProject(details);
    await this.writeProject(details);
    return details;
  }

  async renameDirectory(input: RenameDirectoryInput): Promise<ProjectDetails> {
    const details = await this.loadProject(input.projectId);
    const node = findTreeNode(details, input.directoryId);

    if (node.isFixed) {
      throw new Error('固定阶段目录不能重命名');
    }

    const newName = requireName(input.name, '目录名称');
    const parentRelativePath = node.parentId ? findTreeNode(details, node.parentId).relativePath : '';
    if (isRemoteDirectory(node)) {
      const isShortcutRoot = isRemoteShortcutPath(node.relativePath);
      const newRelativePath = isShortcutRoot
        ? toProjectRelativePath(
            parentRelativePath,
            await uniqueFileName(
              join(details.project.path, parentRelativePath),
              `${requireSafeFileName(newName, '目录名称')}.url`,
              basename(node.relativePath)
            )
          )
        : toProjectRelativePath(parentRelativePath, requireSafeFileName(newName, '目录名称'));
      const oldPrefix = `${node.relativePath}/`;
      const newPrefix = `${newRelativePath}/`;

      if (isShortcutRoot) {
        await rename(join(details.project.path, node.relativePath), join(details.project.path, newRelativePath));
      }

      for (const child of details.treeNodes) {
        if (child.id === node.id) {
          child.name = newName;
          child.relativePath = newRelativePath;
          child.updatedAt = nowIso();
        } else if (child.relativePath.startsWith(oldPrefix)) {
          child.relativePath = `${newPrefix}${child.relativePath.slice(oldPrefix.length)}`;
          child.updatedAt = nowIso();
        }
      }
      for (const document of details.documents) {
        if (document.projectRelativePath.startsWith(oldPrefix)) {
          document.projectRelativePath = `${newPrefix}${document.projectRelativePath.slice(oldPrefix.length)}`;
          document.updatedAt = nowIso();
        }
      }
      touchProject(details);
      await this.writeProject(details);
      return details;
    }

    const newRelativePath = toProjectRelativePath(parentRelativePath, requireSafeFileName(newName, '目录名称'));
    const oldAbsolutePath = join(details.project.path, node.relativePath);
    const newAbsolutePath = join(details.project.path, newRelativePath);

    await ensureUniquePath(newAbsolutePath);
    await rename(oldAbsolutePath, newAbsolutePath);

    const oldPrefix = `${node.relativePath}/`;
    const newPrefix = `${newRelativePath}/`;
    for (const child of details.treeNodes) {
      if (child.id === node.id) {
        child.name = newName;
        child.relativePath = newRelativePath;
        child.updatedAt = nowIso();
      } else if (child.relativePath.startsWith(oldPrefix)) {
        child.relativePath = `${newPrefix}${child.relativePath.slice(oldPrefix.length)}`;
        child.updatedAt = nowIso();
      }
    }
    for (const document of details.documents) {
      if (document.projectRelativePath.startsWith(oldPrefix)) {
        document.projectRelativePath = `${newPrefix}${document.projectRelativePath.slice(oldPrefix.length)}`;
        document.updatedAt = nowIso();
      }
    }

    touchProject(details);
    await this.writeProject(details);
    return details;
  }

  async deleteDirectory(projectId: string, directoryId: string, allowNonEmpty: boolean): Promise<ProjectDetails> {
    const details = await this.loadProject(projectId);
    const node = findTreeNode(details, directoryId);

    if (node.isFixed) {
      throw new Error('固定阶段目录不能删除');
    }

    const descendantIds = collectDescendantDirectoryIds(details.treeNodes, node.id);
    const affectedIds = new Set<string>([node.id, ...descendantIds]);
    const hasChildren = details.treeNodes.some((candidate) => affectedIds.has(candidate.parentId ?? ''));
    const hasDocuments = details.documents.some((document) => affectedIds.has(document.directoryId));

    if ((hasChildren || hasDocuments) && !allowNonEmpty) {
      throw new Error('目录非空，删除前需要确认');
    }

    if (isRemoteDirectory(node)) {
      if (isRemoteShortcutPath(node.relativePath)) {
        await rm(join(details.project.path, node.relativePath), { force: true });
      }
    } else {
      await rm(join(details.project.path, node.relativePath), { recursive: true, force: true });
    }
    details.treeNodes = details.treeNodes.filter((candidate) => !affectedIds.has(candidate.id));
    details.documents = details.documents.filter((document) => !affectedIds.has(document.directoryId));
    touchProject(details);
    await this.writeProject(details);
    return details;
  }

  async addLocalDocument(input: AddLocalDocumentInput): Promise<DocumentItem> {
    const details = await this.loadProject(input.projectId);
    const directory = findTreeNode(details, input.directoryId);
    assertWritableProjectDirectory(directory);
    const sourcePath = input.sourceFilePath;
    const sourceExtension = extname(sourcePath);
    const title = requireName(input.title || basename(sourcePath, sourceExtension), '文档标题');
    const safeTitle = requireSafeFileName(title, '文档标题');
    const fileName = await uniqueFileName(join(details.project.path, directory.relativePath), `${safeTitle}${sourceExtension}`);
    const projectRelativePath = toProjectRelativePath(directory.relativePath, fileName);
    const targetPath = join(details.project.path, projectRelativePath);

    await copyFile(sourcePath, targetPath);

    const createdAt = nowIso();
    const document: DocumentItem = {
      id: randomUUID(),
      title,
      kind: 'local',
      storageType: detectStorageType(sourceExtension),
      directoryId: directory.id,
      projectRelativePath,
      originalPath: sourcePath,
      tags: normalizeTags(input.tags),
      note: input.note?.trim() ?? '',
      createdAt,
      updatedAt: createdAt,
      lastOpenedAt: null,
      favorite: false
    };

    details.documents.push(document);
    touchProject(details);
    await this.writeProject(details);
    return document;
  }

  async addLocalDocumentByPath(input: AddLocalDocumentInput): Promise<ProjectDetails> {
    await this.addLocalDocument(input);
    return this.loadProject(input.projectId);
  }

  async addLocalDirectory(input: AddLocalDirectoryInput): Promise<ProjectDetails> {
    const details = await this.loadProject(input.projectId);
    const parent = findTreeNode(details, input.directoryId);
    assertWritableProjectDirectory(parent);

    const sourceDirectoryPath = resolve(input.sourceDirectoryPath);
    const sourceStats = await stat(sourceDirectoryPath);
    if (!sourceStats.isDirectory()) {
      throw new Error('选择的路径不是有效目录');
    }

    const sourceDirectoryName = requireSafeFileName(directoryBaseName(sourceDirectoryPath), '目录名称');
    const parentAbsolutePath = join(details.project.path, parent.relativePath);
    const targetDirectoryName = await uniqueDirectoryName(parentAbsolutePath, sourceDirectoryName);
    const targetRelativePath = toProjectRelativePath(parent.relativePath, targetDirectoryName);
    const targetAbsolutePath = join(details.project.path, targetRelativePath);
    assertTargetNotInsideSource(sourceDirectoryPath, targetAbsolutePath);

    await cp(sourceDirectoryPath, targetAbsolutePath, {
      recursive: true,
      force: false,
      errorOnExist: true
    });

    const createdAt = nowIso();
    const rootDirectory: TreeNode = {
      id: randomUUID(),
      name: targetDirectoryName,
      parentId: parent.id,
      stageType: parent.stageType,
      relativePath: targetRelativePath,
      directoryKind: 'local',
      isFixed: false,
      sortOrder: nextSortOrder(details.treeNodes, parent.id),
      createdAt,
      updatedAt: createdAt
    };
    details.treeNodes.push(rootDirectory);
    await registerImportedDirectoryContents(details, rootDirectory, targetAbsolutePath, sourceDirectoryPath);
    touchProject(details);
    await this.writeProject(details);
    return details;
  }

  async addLocalDirectoryByPath(input: AddLocalDirectoryInput): Promise<ProjectDetails> {
    return this.addLocalDirectory(input);
  }

  async addRemoteDirectory(input: AddRemoteDirectoryInput): Promise<ProjectDetails> {
    const details = await this.loadProject(input.projectId);
    const parent = findTreeNode(details, input.parentId);
    assertWritableProjectDirectory(parent);

    const remotePath = requireRemoteDirectoryPath(input.remotePath);
    const remoteName = requireName(input.name || deriveRemoteDirectoryName(remotePath), '目录名称');
    const shortcutFileName = await uniqueFileName(
      join(details.project.path, parent.relativePath),
      `${requireSafeFileName(remoteName, '目录名称')}.url`
    );
    const shortcutRelativePath = toProjectRelativePath(parent.relativePath, shortcutFileName);
    await writeFile(join(details.project.path, shortcutRelativePath), createRemoteDirectoryShortcut(remotePath), 'utf-8');

    const createdAt = nowIso();
    const remoteDirectory: TreeNode = {
      id: randomUUID(),
      name: remoteName,
      parentId: parent.id,
      stageType: parent.stageType,
      relativePath: shortcutRelativePath,
      directoryKind: 'remote',
      remotePath,
      isFixed: false,
      sortOrder: nextSortOrder(details.treeNodes, parent.id),
      createdAt,
      updatedAt: createdAt
    };
    details.treeNodes.push(remoteDirectory);
    await registerRemoteDirectoryContents(details, remoteDirectory, remotePath);
    touchProject(details);
    await this.writeProject(details);
    return details;
  }

  async addOnlineDocument(input: AddOnlineDocumentInput): Promise<DocumentItem> {
    const details = await this.loadProject(input.projectId);
    const directory = findTreeNode(details, input.directoryId);
    assertWritableProjectDirectory(directory);
    const title = requireName(input.title, '文档标题');
    const url = requireUrl(input.url);
    const safeTitle = requireSafeFileName(title, '文档标题');
    const fileName = await uniqueFileName(join(details.project.path, directory.relativePath), `${safeTitle}.url`);
    const projectRelativePath = toProjectRelativePath(directory.relativePath, fileName);

    await writeFile(join(details.project.path, projectRelativePath), createUrlShortcut(url), 'utf-8');

    const createdAt = nowIso();
    const document: DocumentItem = {
      id: randomUUID(),
      title,
      kind: 'online',
      storageType: 'OnlineShortcut',
      directoryId: directory.id,
      projectRelativePath,
      url,
      tags: normalizeTags(input.tags),
      note: input.note?.trim() ?? '',
      createdAt,
      updatedAt: createdAt,
      lastOpenedAt: null,
      favorite: false
    };

    details.documents.push(document);
    touchProject(details);
    await this.writeProject(details);
    return document;
  }

  async renameDocument(input: RenameDocumentInput): Promise<ProjectDetails> {
    const details = await this.loadProject(input.projectId);
    const document = findDocument(details, input.documentId);
    const title = requireName(input.title, '文档标题');

    if (isRemoteDocument(document)) {
      document.title = title;
      document.updatedAt = nowIso();
      touchProject(details);
      await this.writeProject(details);
      return details;
    }

    const extension = extname(document.projectRelativePath);
    const directory = findTreeNode(details, document.directoryId);
    const safeTitle = requireSafeFileName(title, '文档标题');
    const nextFileName = await uniqueFileName(
      join(details.project.path, directory.relativePath),
      `${safeTitle}${extension}`,
      basename(document.projectRelativePath)
    );
    const nextRelativePath = toProjectRelativePath(directory.relativePath, nextFileName);

    await rename(resolveDocumentAbsolutePath(details, document), join(details.project.path, nextRelativePath));

    document.title = title;
    document.projectRelativePath = nextRelativePath;
    document.updatedAt = nowIso();
    touchProject(details);
    await this.writeProject(details);
    return details;
  }

  async moveDocument(input: MoveDocumentInput): Promise<ProjectDetails> {
    const details = await this.loadProject(input.projectId);
    const document = findDocument(details, input.documentId);
    const targetDirectory = findTreeNode(details, input.targetDirectoryId);

    assertWritableProjectDirectory(targetDirectory);
    if (isRemoteDocument(document)) {
      throw new Error('远程目录中的文件不能移动');
    }
    if (document.directoryId === targetDirectory.id) {
      return details;
    }

    const currentFileName = basename(document.projectRelativePath);
    const targetFileName = await uniqueFileName(
      join(details.project.path, targetDirectory.relativePath),
      currentFileName
    );
    const targetRelativePath = toProjectRelativePath(targetDirectory.relativePath, targetFileName);

    await rename(
      resolveDocumentAbsolutePath(details, document),
      join(details.project.path, targetRelativePath)
    );

    document.directoryId = targetDirectory.id;
    document.projectRelativePath = targetRelativePath;
    document.updatedAt = nowIso();
    touchProject(details);
    await this.writeProject(details);
    return details;
  }

  async deleteDocument(projectId: string, documentId: string): Promise<ProjectDetails> {
    const details = await this.loadProject(projectId);
    const document = findDocument(details, documentId);
    if (!isRemoteDocument(document)) {
      await rm(resolveDocumentAbsolutePath(details, document), { force: true });
    }
    details.documents = details.documents.filter((candidate) => candidate.id !== document.id);
    touchProject(details);
    await this.writeProject(details);
    return details;
  }

  async toggleFavorite(projectId: string, documentId: string): Promise<ProjectDetails> {
    const details = await this.loadProject(projectId);
    const document = findDocument(details, documentId);
    document.favorite = !document.favorite;
    document.updatedAt = nowIso();
    touchProject(details);
    await this.writeProject(details);
    return details;
  }

  async markDocumentOpened(projectId: string, documentId: string): Promise<ProjectDetails> {
    const details = await this.loadProject(projectId);
    const document = findDocument(details, documentId);
    document.lastOpenedAt = nowIso();
    document.updatedAt = document.lastOpenedAt;
    touchProject(details);
    await this.writeProject(details);
    return details;
  }

  async searchDocuments(projectId: string, query: string): Promise<DocumentItem[]> {
    const details = await this.loadProject(projectId);
    const normalizedQuery = query.trim().toLocaleLowerCase();

    if (!normalizedQuery) {
      return details.documents;
    }

    return details.documents.filter((document) => {
      const searchableFields = [
        document.title,
        document.projectRelativePath,
        document.originalPath ?? '',
        document.url ?? '',
        document.note,
        ...document.tags
      ].map((field) => field.toLocaleLowerCase());
      return searchableFields.some((field) => field.includes(normalizedQuery));
    });
  }

  getDocumentAbsolutePath(details: ProjectDetails, document: DocumentItem): string {
    return resolveDocumentAbsolutePath(details, document);
  }

  getDirectoryAbsolutePath(details: ProjectDetails, directory: TreeNode): string {
    if (isRemoteDirectory(directory)) {
      return directory.remotePath;
    }
    return join(details.project.path, directory.relativePath);
  }

  private async createFixedStageNodes(projectPath: string, createdAt: string): Promise<TreeNode[]> {
    const nodes: TreeNode[] = [];

    for (const stage of FIXED_STAGE_DEFINITIONS) {
      await mkdir(join(projectPath, stage.name), { recursive: true });
      nodes.push({
        id: stage.id,
        name: stage.name,
        parentId: null,
        stageType: stage.type,
        relativePath: stage.name,
        isFixed: true,
        sortOrder: stage.sortOrder,
        createdAt,
        updatedAt: createdAt
      });
    }

    return nodes;
  }

  private resolveProjectPath(projectId: string): string {
    const projectPath = this.projectPaths.get(projectId);
    if (!projectPath) {
      throw new Error(`无法找到项目：${projectId}`);
    }
    return projectPath;
  }

  private async createUniqueProjectPath(workspacePath: string, name: string): Promise<string> {
    const baseName = requireSafeFileName(requireName(name, '项目名称'), '项目名称');
    let candidateName = baseName;
    let index = 2;

    while (true) {
      const candidatePath = join(workspacePath, candidateName);
      try {
        await stat(candidatePath);
        candidateName = `${baseName}-${index}`;
        index += 1;
      } catch {
        return candidatePath;
      }
    }
  }

  private workspaceMetaPath(workspacePath: string): string {
    return join(workspacePath, WORKSPACE_META_DIR);
  }

  private workspaceRegistryPath(workspacePath: string): string {
    return join(this.workspaceMetaPath(workspacePath), WORKSPACE_REGISTRY_FILE);
  }

  private projectMetaPath(projectPath: string): string {
    return join(projectPath, WORKSPACE_META_DIR);
  }

  private projectMetadataPath(projectPath: string): string {
    return join(this.projectMetaPath(projectPath), PROJECT_META_FILE);
  }

  private async readRegistry(workspacePath: string): Promise<WorkspaceRegistry> {
    return JSON.parse(await readFile(this.workspaceRegistryPath(workspacePath), 'utf-8')) as WorkspaceRegistry;
  }

  private async writeRegistry(workspacePath: string, registry: WorkspaceRegistry): Promise<void> {
    await writeJson(this.workspaceRegistryPath(workspacePath), registry);
  }

  private async writeProject(details: ProjectDetails): Promise<void> {
    await writeJson(this.projectMetadataPath(details.project.path), details);
  }
}

function validateLoadedProject(details: ProjectDetails, projectId: string, projectPath: string): void {
  if (!details?.project || details.project.id !== projectId) {
    throw new Error('项目索引中的项目 ID 与登记项目不一致');
  }
  if (normalizePathForComparison(details.project.path) !== normalizePathForComparison(projectPath)) {
    throw new Error('项目索引中的项目路径与工作空间登记路径不一致');
  }
  if (!Array.isArray(details.treeNodes) || !Array.isArray(details.documents)) {
    throw new Error('项目索引中的目录或文档列表格式无效');
  }

  details.project.path = projectPath;
  for (const directory of details.treeNodes) {
    if (directory.relativePath) {
      resolveProjectRelativePath(projectPath, directory.relativePath);
    }
  }
  for (const document of details.documents) {
    resolveProjectRelativePath(projectPath, document.projectRelativePath);
  }
}

function normalizePathForComparison(path: string): string {
  const normalizedPath = resolve(path);
  return process.platform === 'win32' ? normalizedPath.toLocaleLowerCase() : normalizedPath;
}

function isRemoteDirectory(node: TreeNode): node is TreeNode & { directoryKind: 'remote'; remotePath: string } {
  return node.directoryKind === 'remote' && typeof node.remotePath === 'string' && node.remotePath.length > 0;
}

function isRemoteDocument(document: DocumentItem): document is DocumentItem & { storageType: 'RemoteFile'; originalPath: string } {
  return document.storageType === 'RemoteFile' && typeof document.originalPath === 'string' && document.originalPath.length > 0;
}

function isRemoteShortcutPath(relativePath: string): boolean {
  return relativePath.toLocaleLowerCase().endsWith('.url');
}

function assertWritableProjectDirectory(node: TreeNode): void {
  if (isRemoteDirectory(node)) {
    throw new Error('远程目录快捷方式不能作为项目写入目录');
  }
}

async function registerImportedDirectoryContents(
  details: ProjectDetails,
  directory: TreeNode,
  absoluteDirectoryPath: string,
  sourceDirectoryPath: string
): Promise<void> {
  const entries = (await readdir(absoluteDirectoryPath, { withFileTypes: true })).sort(compareDirectoryEntries);

  for (const entry of entries) {
    const entryAbsolutePath = join(absoluteDirectoryPath, entry.name);
    const entrySourcePath = join(sourceDirectoryPath, entry.name);
    const entryRelativePath = toProjectRelativePath(directory.relativePath, entry.name);

    if (entry.isDirectory()) {
      const createdAt = nowIso();
      const childDirectory: TreeNode = {
        id: randomUUID(),
        name: entry.name,
        parentId: directory.id,
        stageType: directory.stageType,
        relativePath: entryRelativePath,
        directoryKind: 'local',
        isFixed: false,
        sortOrder: nextSortOrder(details.treeNodes, directory.id),
        createdAt,
        updatedAt: createdAt
      };
      details.treeNodes.push(childDirectory);
      await registerImportedDirectoryContents(details, childDirectory, entryAbsolutePath, entrySourcePath);
      continue;
    }

    if (entry.isFile()) {
      const createdAt = nowIso();
      const extension = extname(entry.name);
      details.documents.push({
        id: randomUUID(),
        title: basename(entry.name, extension),
        kind: 'local',
        storageType: detectStorageType(extension),
        directoryId: directory.id,
        projectRelativePath: entryRelativePath,
        originalPath: entrySourcePath,
        tags: [],
        note: '',
        createdAt,
        updatedAt: createdAt,
        lastOpenedAt: null,
        favorite: false
      });
    }
  }
}

async function registerRemoteDirectoryContents(
  details: ProjectDetails,
  directory: TreeNode,
  remoteDirectoryPath: string
): Promise<void> {
  let entries: DirectoryEntry[];
  try {
    entries = await readDirectoryEntries(remoteDirectoryPath);
  } catch {
    return;
  }

  for (const entry of entries.sort(compareDirectoryEntries)) {
    const entryAbsolutePath = join(remoteDirectoryPath, entry.name);
    const entryRelativePath = toProjectRelativePath(directory.relativePath, entry.name);

    if (entry.isDirectory()) {
      const createdAt = nowIso();
      const childDirectory: TreeNode = {
        id: randomUUID(),
        name: entry.name,
        parentId: directory.id,
        stageType: directory.stageType,
        relativePath: entryRelativePath,
        directoryKind: 'remote',
        remotePath: entryAbsolutePath,
        isFixed: false,
        sortOrder: nextSortOrder(details.treeNodes, directory.id),
        createdAt,
        updatedAt: createdAt
      };
      details.treeNodes.push(childDirectory);
      await registerRemoteDirectoryContents(details, childDirectory, entryAbsolutePath);
      continue;
    }

    if (entry.isFile()) {
      const createdAt = nowIso();
      const extension = extname(entry.name);
      details.documents.push({
        id: randomUUID(),
        title: basename(entry.name, extension),
        kind: 'local',
        storageType: 'RemoteFile',
        directoryId: directory.id,
        projectRelativePath: entryRelativePath,
        originalPath: entryAbsolutePath,
        tags: [],
        note: '',
        createdAt,
        updatedAt: createdAt,
        lastOpenedAt: null,
        favorite: false
      });
    }
  }
}

async function hydrateExistingRemoteDirectories(details: ProjectDetails): Promise<boolean> {
  let changed = false;

  for (const directory of details.treeNodes) {
    if (!isRemoteDirectory(directory) || !isRemoteShortcutPath(directory.relativePath)) {
      continue;
    }

    const hasChildren = details.treeNodes.some((node) => node.parentId === directory.id);
    const hasDocuments = details.documents.some((document) => document.directoryId === directory.id);
    if (hasChildren || hasDocuments) {
      continue;
    }

    const previousNodeCount = details.treeNodes.length;
    const previousDocumentCount = details.documents.length;
    await registerRemoteDirectoryContents(details, directory, directory.remotePath);
    if (details.treeNodes.length !== previousNodeCount || details.documents.length !== previousDocumentCount) {
      changed = true;
    }
  }

  return changed;
}

async function readDirectoryEntries(directoryPath: string): Promise<DirectoryEntry[]> {
  const timeout = new Promise<DirectoryEntry[]>((resolve) => {
    setTimeout(() => resolve([]), REMOTE_DIRECTORY_SCAN_TIMEOUT_MS);
  });
  const readEntries = readdir(directoryPath, { withFileTypes: true }) as Promise<DirectoryEntry[]>;
  return Promise.race([readEntries, timeout]);
}

function compareDirectoryEntries(left: { name: string; isDirectory: () => boolean }, right: { name: string; isDirectory: () => boolean }): number {
  if (left.isDirectory() !== right.isDirectory()) {
    return left.isDirectory() ? -1 : 1;
  }
  return left.name.localeCompare(right.name, 'zh-CN');
}

function findTreeNode(details: ProjectDetails, directoryId: string): TreeNode {
  const node = details.treeNodes.find((candidate) => candidate.id === directoryId);
  if (!node) {
    throw new Error(`无法找到目录：${directoryId}`);
  }
  return node;
}

function findDocument(details: ProjectDetails, documentId: string): DocumentItem {
  const document = details.documents.find((candidate) => candidate.id === documentId);
  if (!document) {
    throw new Error(`无法找到文档：${documentId}`);
  }
  return document;
}

function collectDescendantDirectoryIds(nodes: TreeNode[], parentId: string): string[] {
  const directChildren = nodes.filter((node) => node.parentId === parentId);
  return directChildren.flatMap((child) => [child.id, ...collectDescendantDirectoryIds(nodes, child.id)]);
}

function nextSortOrder(nodes: TreeNode[], parentId: string | null): number {
  const siblingOrders = nodes.filter((node) => node.parentId === parentId).map((node) => node.sortOrder);
  return siblingOrders.length === 0 ? 10 : Math.max(...siblingOrders) + 10;
}

function touchProject(details: ProjectDetails): void {
  details.project.updatedAt = nowIso();
}

function nowIso(): string {
  return new Date().toISOString();
}

function safeFileName(name: string): string {
  return name
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/[. ]+$/g, '')
    .slice(0, 120);
}

function requireSafeFileName(value: string, label: string): string {
  const fileName = safeFileName(value);
  if (!fileName) {
    throw new Error(`${label}不能生成有效文件名`);
  }
  return fileName;
}

function requireName(value: string | undefined, label: string): string {
  const normalized = value?.trim();
  if (!normalized) {
    throw new Error(`${label}不能为空`);
  }
  return normalized;
}

function requireUrl(value: string): string {
  const normalized = value.trim();
  try {
    const parsed = new URL(normalized);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      throw new Error();
    }
    return parsed.toString();
  } catch {
    throw new Error('在线文档地址必须是 http 或 https 链接');
  }
}

function requireRemoteDirectoryPath(value: string): string {
  const normalized = value.trim().replaceAll('/', '\\');
  const parts = normalized.split('\\').filter(Boolean);
  if ((normalized.startsWith('\\\\') && parts.length >= 2) || isAbsolute(normalized)) {
    return normalized;
  }
  throw new Error('远程目录路径必须是局域网 UNC 路径，例如 \\\\192.168.1.10\\share');
}

function toProjectRelativePath(...parts: string[]): string {
  return parts.filter(Boolean).join('/').replaceAll('\\', '/');
}

function detectStorageType(extension: string): DocumentStorageType {
  const normalizedExtension = extension.toLocaleLowerCase();
  if (MARKDOWN_EXTENSIONS.has(normalizedExtension)) {
    return 'MarkdownFile';
  }
  if (IMAGE_EXTENSIONS.has(normalizedExtension)) {
    return 'ImageFile';
  }
  return 'ImportedLocalFile';
}

function normalizeTags(tags: string[] | undefined): string[] {
  return Array.from(new Set((tags ?? []).map((tag) => tag.trim()).filter(Boolean)));
}

function createUrlShortcut(url: string): string {
  return `[InternetShortcut]\r\nURL=${url}\r\n`;
}

function createRemoteDirectoryShortcut(remotePath: string): string {
  if (!remotePath.startsWith('\\\\') && isAbsolute(remotePath)) {
    return createUrlShortcut(`file:///${remotePath.replaceAll('\\', '/')}`);
  }
  const remoteUrlPath = remotePath.replace(/^\\\\/, '').replaceAll('\\', '/');
  return createUrlShortcut(`file://${remoteUrlPath}`);
}

async function writeJson(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, 'utf-8');
}

async function ensureUniquePath(path: string): Promise<void> {
  try {
    await stat(path);
    throw new Error(`目标已存在：${path}`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return;
    }
    throw error;
  }
}

async function uniqueDirectoryName(parentPath: string, directoryName: string): Promise<string> {
  let candidateName = directoryName;
  let index = 2;

  while (true) {
    try {
      await stat(join(parentPath, candidateName));
      candidateName = `${directoryName}-${index}`;
      index += 1;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return candidateName;
      }
      throw error;
    }
  }
}

async function uniqueFileName(directoryPath: string, fileName: string, currentFileName?: string): Promise<string> {
  const parsedExtension = extname(fileName);
  const baseName = basename(fileName, parsedExtension);
  let candidateName = fileName;
  let index = 2;

  while (true) {
    if (currentFileName && candidateName === currentFileName) {
      return candidateName;
    }

    try {
      await stat(join(directoryPath, candidateName));
      candidateName = `${baseName}-${index}${parsedExtension}`;
      index += 1;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return candidateName;
      }
      throw error;
    }
  }
}

function directoryBaseName(path: string): string {
  return basename(path.replace(/[\\/]+$/, '')) || '导入目录';
}

function deriveRemoteDirectoryName(remotePath: string): string {
  const parts = remotePath.split('\\').filter(Boolean);
  return parts.at(-1) ?? '远程目录';
}

function assertTargetNotInsideSource(sourcePath: string, targetPath: string): void {
  const sourceResolved = resolve(sourcePath);
  const targetResolved = resolve(targetPath);
  const relativePath = relative(sourceResolved, targetResolved);
  const isInsideSource = relativePath === '' || (!relativePath.startsWith('..') && !isAbsolute(relativePath));
  if (isInsideSource) {
    throw new Error('不能把目录复制到自身或其子目录中');
  }
}

export function getProjectRelativePath(projectPath: string, absolutePath: string): string {
  return relative(projectPath, absolutePath).replaceAll('\\', '/');
}

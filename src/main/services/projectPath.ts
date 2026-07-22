import { isAbsolute, relative, resolve, sep, win32 } from 'node:path';
import { realpath } from 'node:fs/promises';
import type { DocumentItem, ProjectDetails } from '../../shared/types';

const PROJECT_PATH_BOUNDARY_ERROR = '项目文档路径必须位于项目目录内';

export function resolveDocumentAbsolutePath(details: ProjectDetails, document: DocumentItem): string {
  if (document.storageType === 'RemoteFile' && document.originalPath) {
    return document.originalPath;
  }

  return resolveProjectRelativePath(details.project.path, document.projectRelativePath);
}

export function resolveProjectRelativePath(projectPath: string, projectRelativePath: string): string {
  const normalizedRelativePath = projectRelativePath.replaceAll('\\', sep);
  if (
    normalizedRelativePath.length === 0 ||
    isAbsolute(normalizedRelativePath) ||
    win32.isAbsolute(projectRelativePath)
  ) {
    throw new Error(PROJECT_PATH_BOUNDARY_ERROR);
  }

  const projectRoot = resolve(projectPath);
  const absolutePath = resolve(projectRoot, normalizedRelativePath);
  const pathFromProjectRoot = relative(projectRoot, absolutePath);
  const isOutsideProject =
    pathFromProjectRoot === '..' ||
    pathFromProjectRoot.startsWith(`..${sep}`) ||
    isAbsolute(pathFromProjectRoot);

  if (isOutsideProject) {
    throw new Error(PROJECT_PATH_BOUNDARY_ERROR);
  }

  return absolutePath;
}

export async function resolveReadableDocumentAbsolutePath(
  details: ProjectDetails,
  document: DocumentItem
): Promise<string> {
  const absolutePath = resolveDocumentAbsolutePath(details, document);
  if (document.storageType === 'RemoteFile' && document.originalPath) {
    return absolutePath;
  }

  const [projectRoot, readablePath] = await Promise.all([
    realpath(details.project.path),
    realpath(absolutePath)
  ]);
  assertAbsolutePathInsideRoot(projectRoot, readablePath);
  return readablePath;
}

export function assertAbsolutePathInsideRoot(
  rootPath: string,
  targetPath: string,
  errorMessage: string = PROJECT_PATH_BOUNDARY_ERROR
): void {
  const resolvedRootPath = resolve(rootPath);
  const resolvedTargetPath = resolve(targetPath);
  const pathFromProjectRoot = relative(resolvedRootPath, resolvedTargetPath);
  if (
    pathFromProjectRoot === '..' ||
    pathFromProjectRoot.startsWith(`..${sep}`) ||
    isAbsolute(pathFromProjectRoot)
  ) {
    throw new Error(errorMessage);
  }
}

export async function assertRealPathInsideRoot(
  rootPath: string,
  targetPath: string,
  errorMessage: string = PROJECT_PATH_BOUNDARY_ERROR
): Promise<void> {
  const [realRootPath, realTargetPath] = await Promise.all([realpath(rootPath), realpath(targetPath)]);
  assertAbsolutePathInsideRoot(realRootPath, realTargetPath, errorMessage);
}

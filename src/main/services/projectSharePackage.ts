import archiver from 'archiver';
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readdir, readlink, stat } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import type { ProjectDetails } from '../../shared/types';

const windowsCompressedFolderEntryNameByteLimit = 259;
const archiveRootNameByteLimit = 80;
const shortenedSegmentMinimumBytes = 16;
const shortenedSegmentSafetyBytes = 16;
const shareManifestFileName = '.project-docs-share-manifest.json';

type DirectoryStatResult = {
  isDirectory: () => boolean;
};

interface OutputDirectoryAccess {
  stat: (path: string) => Promise<DirectoryStatResult>;
  mkdir: (path: string, options: { recursive: true }) => Promise<unknown>;
}

export interface ProjectSharePackage {
  zipPath: string;
  fileName: string;
  outputDirectory: string;
}

export interface ProjectSharePackageOptions {
  now?: () => Date;
}

type ArchiveSourceEntry = {
  absolutePath: string;
  relativeSegments: string[];
  kind: 'directory' | 'file' | 'symlink';
  linkTarget?: string;
};

type ArchiveEntry = ArchiveSourceEntry & {
  archiveName: string;
};

type SharePathManifest = {
  version: 1;
  reason: string;
  entries: {
    originalPath: string;
    packagedPath: string;
  }[];
};

type DirectoryZipEntryData = archiver.EntryData & {
  type: 'directory';
};

export async function createProjectSharePackage(
  details: ProjectDetails,
  options: ProjectSharePackageOptions = {}
): Promise<ProjectSharePackage> {
  const projectPath = resolve(details.project.path);
  const outputDirectory = dirname(projectPath);
  assertOutputDirectoryOutsideProject(projectPath, outputDirectory);
  await ensureOutputDirectoryExists(outputDirectory);

  const fileName = await createUniquePackageFileName(outputDirectory, details, options.now?.() ?? new Date());
  const zipPath = join(outputDirectory, fileName);
  await writeProjectZip(projectPath, zipPath);

  return {
    zipPath,
    fileName,
    outputDirectory
  };
}

export async function ensureOutputDirectoryExists(
  outputDirectory: string,
  access: OutputDirectoryAccess = { stat, mkdir }
): Promise<void> {
  try {
    const directoryStats = await access.stat(outputDirectory);
    if (!directoryStats.isDirectory()) {
      throw new Error(`分享压缩包输出位置不是文件夹：${outputDirectory}`);
    }
    return;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw error;
    }
  }

  await access.mkdir(outputDirectory, { recursive: true });
}

async function writeProjectZip(projectPath: string, zipPath: string): Promise<void> {
  const projectFolderName = createArchiveRootName(projectPath);
  const sourceEntries = await collectArchiveSourceEntries(projectPath);
  const archiveEntries = createArchiveEntries(projectFolderName, sourceEntries);
  const shareManifest = createSharePathManifest(projectFolderName, archiveEntries);
  const usedArchiveNames = new Set(archiveEntries.map((entry) => normalizeArchivePath(entry.archiveName)));
  const manifestArchiveName =
    shareManifest.entries.length > 0 ? uniqueManifestArchiveName(projectFolderName, usedArchiveNames) : null;

  await new Promise<void>((resolvePromise, rejectPromise) => {
    const output = createWriteStream(zipPath, { flags: 'wx' });
    const archive = archiver('zip', {
      zlib: { level: 9 }
    });
    let settled = false;

    const settle = (error?: unknown): void => {
      if (settled) {
        return;
      }

      settled = true;
      if (error) {
        rejectPromise(error);
        return;
      }

      resolvePromise();
    };

    output.on('close', () => settle());
    output.on('error', (error) => settle(error));
    archive.on('warning', (error) => settle(error));
    archive.on('error', (error) => settle(error));
    archive.pipe(output);
    for (const entry of archiveEntries) {
      appendArchiveEntry(archive, entry);
    }

    if (manifestArchiveName) {
      archive.append(`${JSON.stringify(shareManifest, null, 2)}\n`, { name: manifestArchiveName });
    }

    void archive.finalize().catch((error) => settle(error));
  });
}

async function collectArchiveSourceEntries(projectPath: string): Promise<ArchiveSourceEntry[]> {
  const entries: ArchiveSourceEntry[] = [];
  await collectDirectoryArchiveEntries(projectPath, [], entries);
  return entries;
}

async function collectDirectoryArchiveEntries(
  directoryPath: string,
  relativeSegments: string[],
  entries: ArchiveSourceEntry[]
): Promise<void> {
  const directoryEntries = await readdir(directoryPath, { withFileTypes: true });
  directoryEntries.sort((left, right) => left.name.localeCompare(right.name));

  for (const directoryEntry of directoryEntries) {
    const absolutePath = join(directoryPath, directoryEntry.name);
    const childSegments = [...relativeSegments, directoryEntry.name];

    if (directoryEntry.isDirectory()) {
      entries.push({ absolutePath, relativeSegments: childSegments, kind: 'directory' });
      await collectDirectoryArchiveEntries(absolutePath, childSegments, entries);
      continue;
    }

    if (directoryEntry.isFile()) {
      entries.push({ absolutePath, relativeSegments: childSegments, kind: 'file' });
      continue;
    }

    if (directoryEntry.isSymbolicLink()) {
      entries.push({
        absolutePath,
        relativeSegments: childSegments,
        kind: 'symlink',
        linkTarget: await readlink(absolutePath)
      });
      continue;
    }

    throw new Error(`不支持分享的项目文件类型：${absolutePath}`);
  }
}

function createArchiveEntries(projectFolderName: string, sourceEntries: ArchiveSourceEntry[]): ArchiveEntry[] {
  const planner = new WindowsCompressedFolderPathPlanner(projectFolderName);
  for (const entry of sourceEntries) {
    planner.ensureCompatible(entry.relativeSegments);
  }

  return sourceEntries.map((entry) => ({
    ...entry,
    archiveName: planner.createArchiveName(entry.relativeSegments)
  }));
}

function appendArchiveEntry(archive: archiver.Archiver, entry: ArchiveEntry): void {
  if (entry.kind === 'directory') {
    const directoryEntryData: DirectoryZipEntryData = {
      name: `${normalizeArchivePath(entry.archiveName)}/`,
      type: 'directory'
    };
    archive.append(Buffer.alloc(0), directoryEntryData);
    return;
  }

  if (entry.kind === 'symlink') {
    archive.symlink(entry.archiveName, entry.linkTarget ?? '');
    return;
  }

  archive.file(entry.absolutePath, { name: entry.archiveName });
}

function createSharePathManifest(projectFolderName: string, archiveEntries: ArchiveEntry[]): SharePathManifest {
  const entries = archiveEntries
    .map((entry) => {
      const originalPath = joinArchivePath([projectFolderName, ...entry.relativeSegments]);
      const packagedPath = normalizeArchivePath(entry.archiveName);
      return {
        originalPath,
        packagedPath
      };
    })
    .filter((entry) => entry.originalPath !== entry.packagedPath);

  return {
    version: 1,
    reason:
      'Some archive paths were shortened so Windows compressed folders can open the zip when UTF-8 path names exceed 259 bytes.',
    entries
  };
}

function uniqueManifestArchiveName(projectFolderName: string, usedArchiveNames: Set<string>): string {
  let manifestName = joinArchivePath([projectFolderName, shareManifestFileName]);
  let index = 2;

  while (usedArchiveNames.has(manifestName)) {
    manifestName = joinArchivePath([projectFolderName, `.project-docs-share-manifest-${index}.json`]);
    index += 1;
  }

  return manifestName;
}

class WindowsCompressedFolderPathPlanner {
  private readonly segmentAliases = new Map<string, string>();

  constructor(private readonly projectFolderName: string) {}

  ensureCompatible(relativeSegments: string[]): void {
    while (zipNameByteLength(this.createArchiveName(relativeSegments)) > windowsCompressedFolderEntryNameByteLimit) {
      const segmentToShorten = this.selectSegmentToShorten(relativeSegments);
      const overage = zipNameByteLength(this.createArchiveName(relativeSegments)) - windowsCompressedFolderEntryNameByteLimit;
      const currentByteLength = zipNameByteLength(segmentToShorten.currentSegment);
      const targetByteLength = Math.max(
        shortenedSegmentMinimumBytes,
        currentByteLength - overage - shortenedSegmentSafetyBytes
      );
      const alias = createShortArchiveSegment(segmentToShorten.originalSegment, segmentToShorten.key, targetByteLength);

      if (alias === segmentToShorten.currentSegment) {
        throw new Error(`分享压缩包路径过长，无法生成兼容 Windows 压缩文件夹的内部路径：${relativeSegments.join('/')}`);
      }

      this.segmentAliases.set(segmentToShorten.key, alias);
    }
  }

  createArchiveName(relativeSegments: string[]): string {
    return joinArchivePath([this.projectFolderName, ...this.createArchiveSegments(relativeSegments)]);
  }

  private createArchiveSegments(relativeSegments: string[]): string[] {
    return relativeSegments.map((segment, index) => {
      const key = pathSegmentKey(relativeSegments, index);
      return this.segmentAliases.get(key) ?? segment;
    });
  }

  private selectSegmentToShorten(relativeSegments: string[]): {
    key: string;
    originalSegment: string;
    currentSegment: string;
  } {
    const candidates = relativeSegments
      .map((segment, index) => {
        const key = pathSegmentKey(relativeSegments, index);
        return {
          key,
          originalSegment: segment,
          currentSegment: this.segmentAliases.get(key) ?? segment
        };
      })
      .sort((left, right) => zipNameByteLength(right.currentSegment) - zipNameByteLength(left.currentSegment));

    const candidate = candidates.find((entry) => zipNameByteLength(entry.currentSegment) > shortenedSegmentMinimumBytes);
    if (!candidate) {
      throw new Error(`分享压缩包路径过长，无法继续缩短：${relativeSegments.join('/')}`);
    }

    return candidate;
  }
}

function createArchiveRootName(projectPath: string): string {
  const rootName = basename(projectPath).trim() || 'project';
  if (zipNameByteLength(rootName) <= archiveRootNameByteLimit) {
    return rootName;
  }

  return createShortArchiveSegment(rootName, rootName, archiveRootNameByteLimit);
}

function createShortArchiveSegment(segment: string, key: string, maxByteLength: number): string {
  const hash = createHash('sha1').update(key).digest('hex').slice(0, 8);
  const suffix = `~${hash}`;
  const extension = archiveSegmentExtension(segment);
  const suffixByteLength = zipNameByteLength(suffix);
  const extensionByteLength = zipNameByteLength(extension);
  const stemByteLimit = maxByteLength - suffixByteLength - extensionByteLength;

  if (stemByteLimit <= 0) {
    return truncateUtf8(`${hash}${extension}`, maxByteLength);
  }

  const stem = segment.slice(0, segment.length - extension.length) || 'item';
  const shortenedStem = truncateUtf8(stem, stemByteLimit).replace(/[. ]+$/g, '') || 'item';
  const candidate = `${shortenedStem}${suffix}${extension}`;
  if (zipNameByteLength(candidate) <= maxByteLength) {
    return candidate;
  }

  return truncateUtf8(candidate, maxByteLength);
}

function archiveSegmentExtension(segment: string): string {
  const extension = extname(segment);
  if (!extension || extension === segment || zipNameByteLength(extension) > 16) {
    return '';
  }

  return extension;
}

function truncateUtf8(value: string, maxByteLength: number): string {
  let result = '';
  let byteLength = 0;

  for (const character of value) {
    const characterByteLength = zipNameByteLength(character);
    if (byteLength + characterByteLength > maxByteLength) {
      break;
    }

    result += character;
    byteLength += characterByteLength;
  }

  return result;
}

function pathSegmentKey(relativeSegments: string[], index: number): string {
  return joinArchivePath(relativeSegments.slice(0, index + 1));
}

function joinArchivePath(segments: string[]): string {
  return segments.map(normalizeArchivePath).filter(Boolean).join('/');
}

function normalizeArchivePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
}

function zipNameByteLength(value: string): number {
  return Buffer.byteLength(value, 'utf-8');
}

async function createUniquePackageFileName(
  outputDirectory: string,
  details: ProjectDetails,
  createdAt: Date
): Promise<string> {
  const baseName = safeFileName(details.project.name) || safeFileName(basename(details.project.path)) || 'project';
  const timestamp = formatPackageTimestamp(createdAt);
  const fileName = `${baseName}-${timestamp}.zip`;
  return uniqueFileName(outputDirectory, fileName);
}

async function uniqueFileName(directoryPath: string, fileName: string): Promise<string> {
  const extension = extname(fileName);
  const baseName = basename(fileName, extension);
  let candidateName = fileName;
  let index = 2;

  while (true) {
    try {
      await stat(join(directoryPath, candidateName));
      candidateName = `${baseName}-${index}${extension}`;
      index += 1;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return candidateName;
      }

      throw error;
    }
  }
}

function safeFileName(name: string): string {
  return name
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/[. ]+$/g, '')
    .slice(0, 120);
}

function formatPackageTimestamp(date: Date): string {
  return [
    date.getFullYear(),
    padDatePart(date.getMonth() + 1),
    padDatePart(date.getDate()),
    '-',
    padDatePart(date.getHours()),
    padDatePart(date.getMinutes()),
    padDatePart(date.getSeconds())
  ].join('');
}

function padDatePart(value: number): string {
  return value.toString().padStart(2, '0');
}

function assertOutputDirectoryOutsideProject(projectPath: string, outputDirectory: string): void {
  const relativePath = relative(projectPath, resolve(outputDirectory));
  const isInsideProject = relativePath === '' || (!relativePath.startsWith('..') && !isAbsolute(relativePath));
  if (isInsideProject) {
    throw new Error('分享压缩包不能保存到当前项目目录内');
  }
}

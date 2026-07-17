import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { inflateRawSync } from 'node:zlib';
import { afterEach, describe, expect, test } from 'vitest';
import { createProjectSharePackage, ensureOutputDirectoryExists } from '../src/main/services/projectSharePackage';
import type { ProjectDetails } from '../src/shared/types';

const execFileAsync = promisify(execFile);
const windowsZipEntryNameByteLimit = 259;

describe('createProjectSharePackage', () => {
  const temporaryPaths: string[] = [];

  afterEach(async () => {
    const pathsToRemove = temporaryPaths.splice(0);
    await Promise.all(pathsToRemove.map((path) => rm(path, { recursive: true, force: true })));
  });

  test('packages the current project directory into a zip beside the project', async () => {
    const workspacePath = await mkdtemp(join(tmpdir(), 'project-docs-share-workspace-'));
    temporaryPaths.push(workspacePath);
    const projectPath = join(workspacePath, 'CurrentProject');
    await mkdir(join(projectPath, '.project-docs'), { recursive: true });
    await mkdir(join(projectPath, 'requirements', 'api'), { recursive: true });
    await writeFile(join(projectPath, '.project-docs', 'project.json'), '{"id":"project-1"}\n', 'utf-8');
    await writeFile(join(projectPath, 'requirements', 'api', 'spec.md'), '# API spec\n', 'utf-8');

    const details: ProjectDetails = {
      project: {
        id: 'project-1',
        name: 'Current Project',
        path: projectPath,
        createdAt: '2026-07-06T00:00:00.000Z',
        updatedAt: '2026-07-06T00:00:00.000Z'
      },
      treeNodes: [],
      documents: []
    };

    const result = await createProjectSharePackage(details, {
      now: () => new Date(2026, 6, 6, 8, 9, 10)
    });

    expect(result.outputDirectory).toBe(workspacePath);
    expect(result.fileName).toBe('Current Project-20260706-080910.zip');
    expect(result.zipPath).toBe(join(workspacePath, result.fileName));

    const entries = await readZipEntries(result.zipPath);
    expect(entries.map((entry) => entry.name).sort()).toEqual([
      'CurrentProject/.project-docs/',
      'CurrentProject/.project-docs/project.json',
      'CurrentProject/requirements/',
      'CurrentProject/requirements/api/',
      'CurrentProject/requirements/api/spec.md'
    ]);
    expect(entries.find((entry) => entry.name.endsWith('spec.md'))?.content).toBe('# API spec\n');
  });

  test('uses a numbered zip file name when the timestamped package already exists', async () => {
    const workspacePath = await mkdtemp(join(tmpdir(), 'project-docs-share-workspace-'));
    temporaryPaths.push(workspacePath);
    const projectPath = join(workspacePath, 'CurrentProject');
    await mkdir(projectPath, { recursive: true });
    await writeFile(join(projectPath, 'readme.md'), '# Project\n', 'utf-8');
    await writeFile(join(workspacePath, 'Current Project-20260706-080910.zip'), 'existing', 'utf-8');

    const details: ProjectDetails = {
      project: {
        id: 'project-1',
        name: 'Current Project',
        path: projectPath,
        createdAt: '2026-07-06T00:00:00.000Z',
        updatedAt: '2026-07-06T00:00:00.000Z'
      },
      treeNodes: [],
      documents: []
    };

    const result = await createProjectSharePackage(details, {
      now: () => new Date(2026, 6, 6, 8, 9, 10)
    });

    expect(result.fileName).toBe('Current Project-20260706-080910-2.zip');
  });

  test('does not recreate an existing output directory before writing a share package', async () => {
    const calls: string[] = [];

    await ensureOutputDirectoryExists('G:\\', {
      stat: async (path) => {
        calls.push(`stat:${path}`);
        return { isDirectory: () => true };
      },
      mkdir: async (path) => {
        calls.push(`mkdir:${path}`);
        throw Object.assign(new Error(`EPERM: operation not permitted, mkdir '${path}'`), { code: 'EPERM' });
      }
    });

    expect(calls).toEqual(['stat:G:\\']);
  });

  test('keeps zip entry names within the Windows compressed folder byte limit', async () => {
    const workspacePath = await mkdtemp(join(tmpdir(), 'project-docs-share-workspace-'));
    temporaryPaths.push(workspacePath);
    const projectPath = join(workspacePath, 'CurrentProject');
    const longDirectoryName = '中文目录'.repeat(25);
    await mkdir(join(projectPath, 'requirements', longDirectoryName), { recursive: true });
    await writeFile(join(projectPath, 'requirements', longDirectoryName, 'spec.md'), '# Long path spec\n', 'utf-8');

    const result = await createProjectSharePackage(createProjectDetails(projectPath), {
      now: () => new Date(2026, 6, 6, 8, 9, 10)
    });

    const entries = await readZipEntries(result.zipPath);
    const maxEntryNameByteLength = Math.max(
      ...entries.map((entry) => Buffer.byteLength(entry.name, 'utf-8'))
    );
    expect(maxEntryNameByteLength).toBeLessThanOrEqual(windowsZipEntryNameByteLimit);

    const manifest = entries.find((entry) => entry.name.endsWith('/.project-docs-share-manifest.json'));
    expect(manifest?.content).toContain(`requirements/${longDirectoryName}/spec.md`);
    expect(entries.some((entry) => entry.name.endsWith('/spec.md') && entry.content === '# Long path spec\n')).toBe(
      true
    );
  });

  test.runIf(process.platform === 'win32')(
    'creates a zip that Windows compressed folders can enumerate when paths contain long Chinese names',
    async () => {
      const workspacePath = await mkdtemp(join(tmpdir(), 'project-docs-share-workspace-'));
      temporaryPaths.push(workspacePath);
      const projectPath = join(workspacePath, 'CurrentProject');
      const longDirectoryName = '中文目录'.repeat(25);
      await mkdir(join(projectPath, 'requirements', longDirectoryName), { recursive: true });
      await writeFile(join(projectPath, 'requirements', longDirectoryName, 'spec.md'), '# Long path spec\n', 'utf-8');

      const result = await createProjectSharePackage(createProjectDetails(projectPath), {
        now: () => new Date(2026, 6, 6, 8, 9, 10)
      });

      await expect(getWindowsCompressedFolderItemCount(result.zipPath)).resolves.toBeGreaterThan(0);
    }
  );
});

function createProjectDetails(projectPath: string): ProjectDetails {
  return {
    project: {
      id: 'project-1',
      name: 'Current Project',
      path: projectPath,
      createdAt: '2026-07-06T00:00:00.000Z',
      updatedAt: '2026-07-06T00:00:00.000Z'
    },
    treeNodes: [],
    documents: []
  };
}

type ZipEntry = {
  name: string;
  content: string;
};

async function readZipEntries(zipPath: string): Promise<ZipEntry[]> {
  const buffer = await readFile(zipPath);
  const entries: ZipEntry[] = [];
  const centralDirectoryOffset = findCentralDirectoryOffset(buffer);
  let offset = centralDirectoryOffset;

  while (offset + 46 <= buffer.length && buffer.readUInt32LE(offset) === 0x02014b50) {
    const compressionMethod = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const fileNameLength = buffer.readUInt16LE(offset + 28);
    const extraFieldLength = buffer.readUInt16LE(offset + 30);
    const fileCommentLength = buffer.readUInt16LE(offset + 32);
    const localHeaderOffset = buffer.readUInt32LE(offset + 42);
    const nameStart = offset + 46;
    const nameEnd = nameStart + fileNameLength;
    const localFileNameLength = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraFieldLength = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localFileNameLength + localExtraFieldLength;
    const dataEnd = dataStart + compressedSize;
    const compressedData = buffer.subarray(dataStart, dataEnd);
    const data = compressionMethod === 0 ? compressedData : inflateRawSync(compressedData);
    entries.push({
      name: buffer.subarray(nameStart, nameEnd).toString('utf-8'),
      content: data.toString('utf-8')
    });
    offset = nameEnd + extraFieldLength + fileCommentLength;
  }

  return entries;
}

function findCentralDirectoryOffset(buffer: Buffer): number {
  for (let offset = buffer.length - 22; offset >= 0; offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) {
      return buffer.readUInt32LE(offset + 16);
    }
  }

  throw new Error('Unable to find zip central directory');
}

async function getWindowsCompressedFolderItemCount(zipPath: string): Promise<number> {
  const command =
    '$zipPath=$env:PROJECTDOCS_TEST_ZIP_PATH; ' +
    '$shell=New-Object -ComObject Shell.Application; ' +
    '$folder=$shell.NameSpace($zipPath); ' +
    'if ($null -eq $folder) { Write-Output -1 } else { Write-Output $folder.Items().Count }';
  const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-Command', command], {
    env: { ...process.env, PROJECTDOCS_TEST_ZIP_PATH: zipPath },
    windowsHide: true
  });
  return Number(stdout.trim());
}

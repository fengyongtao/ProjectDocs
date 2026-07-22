import { open, readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { shouldUseOnlineDocumentNativeView } from '../../shared/onlinePreview';
import type { DocumentItem, DocumentPreview, ProjectDetails } from '../../shared/types';
import { resolveDocumentAbsolutePath, resolveReadableDocumentAbsolutePath } from './projectPath';

const TEXT_MIME_TYPES = new Map<string, string>([
  ['.md', 'text/markdown'],
  ['.markdown', 'text/markdown'],
  ['.txt', 'text/plain'],
  ['.json', 'application/json'],
  ['.csv', 'text/csv'],
  ['.log', 'text/plain'],
  ['.xml', 'application/xml'],
  ['.yaml', 'application/yaml'],
  ['.yml', 'application/yaml']
]);

const IMAGE_MIME_TYPES = new Map<string, string>([
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.gif', 'image/gif'],
  ['.bmp', 'image/bmp'],
  ['.webp', 'image/webp'],
  ['.svg', 'image/svg+xml']
]);

export async function createDocumentPreview(details: ProjectDetails, document: DocumentItem): Promise<DocumentPreview> {
  if (document.kind === 'online' && document.url) {
    return {
      documentId: document.id,
      title: document.title,
      kind: shouldUseOnlineDocumentNativeView(document.url) ? 'online-native' : 'online',
      url: document.url
    };
  }

  const absolutePath = resolveDocumentAbsolutePath(details, document);
  const extension = extname(document.projectRelativePath).toLocaleLowerCase();
  const textContent = await readDocumentTextContent(details, document);
  if (textContent) {
    return {
      documentId: document.id,
      title: document.title,
      kind: textContent.mimeType === 'text/markdown' ? 'markdown' : 'text',
      mimeType: textContent.mimeType,
      content: textContent.content,
      externalPath: absolutePath
    };
  }

  const imageMimeType = IMAGE_MIME_TYPES.get(extension);
  if (imageMimeType) {
    return {
      documentId: document.id,
      title: document.title,
      kind: 'image',
      mimeType: imageMimeType,
      dataUrl: await readDataUrl(absolutePath, imageMimeType),
      externalPath: absolutePath
    };
  }

  if (extension === '.pdf') {
    return {
      documentId: document.id,
      title: document.title,
      kind: 'pdf',
      mimeType: 'application/pdf',
      dataUrl: await readDataUrl(absolutePath, 'application/pdf'),
      externalPath: absolutePath
    };
  }

  return {
    documentId: document.id,
    title: document.title,
    kind: 'unsupported',
    externalPath: absolutePath,
    reason: 'This file type needs to be opened with the system default application.'
  };
}

export async function readDocumentTextContent(
  details: ProjectDetails,
  document: DocumentItem,
  options: { maximumBytes?: number } = {}
): Promise<{ mimeType: string; content: string; bytesRead: number; truncated: boolean } | null> {
  if (document.kind === 'online') {
    return null;
  }
  const extension = extname(document.projectRelativePath).toLocaleLowerCase();
  const mimeType = TEXT_MIME_TYPES.get(extension);
  if (!mimeType) {
    return null;
  }
  const absolutePath = await resolveReadableDocumentAbsolutePath(details, document);
  const fileContent = await readTextFile(absolutePath, options.maximumBytes);
  return { mimeType, ...fileContent };
}

async function readTextFile(
  path: string,
  maximumBytes: number | undefined
): Promise<{ content: string; bytesRead: number; truncated: boolean }> {
  if (maximumBytes === undefined) {
    const content = await readFile(path, 'utf-8');
    return { content, bytesRead: Buffer.byteLength(content, 'utf-8'), truncated: false };
  }
  if (!Number.isSafeInteger(maximumBytes) || maximumBytes <= 0) {
    throw new Error('文本读取字节上限必须是正整数');
  }

  const handle = await open(path, 'r');
  try {
    const buffer = Buffer.alloc(maximumBytes + 1);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    const truncated = bytesRead > maximumBytes;
    const includedBytes = Math.min(bytesRead, maximumBytes);
    return {
      content: buffer.subarray(0, includedBytes).toString('utf-8'),
      bytesRead: includedBytes,
      truncated
    };
  } finally {
    await handle.close();
  }
}

async function readDataUrl(path: string, mimeType: string): Promise<string> {
  const content = await readFile(path);
  return `data:${mimeType};base64,${content.toString('base64')}`;
}

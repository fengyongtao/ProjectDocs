import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { shouldUseOnlineDocumentNativeView } from '../../shared/onlinePreview';
import type { DocumentItem, DocumentPreview, ProjectDetails } from '../../shared/types';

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

  const absolutePath = getDocumentAbsolutePath(details, document);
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
  document: DocumentItem
): Promise<{ mimeType: string; content: string } | null> {
  if (document.kind === 'online') {
    return null;
  }
  const extension = extname(document.projectRelativePath).toLocaleLowerCase();
  const mimeType = TEXT_MIME_TYPES.get(extension);
  if (!mimeType) {
    return null;
  }
  return {
    mimeType,
    content: await readFile(getDocumentAbsolutePath(details, document), 'utf-8')
  };
}

function getDocumentAbsolutePath(details: ProjectDetails, document: DocumentItem): string {
  if (document.storageType === 'RemoteFile' && document.originalPath) {
    return document.originalPath;
  }
  return join(details.project.path, document.projectRelativePath);
}

async function readDataUrl(path: string, mimeType: string): Promise<string> {
  const content = await readFile(path);
  return `data:${mimeType};base64,${content.toString('base64')}`;
}

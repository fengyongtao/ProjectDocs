import type { DocumentItem } from '../../shared/types';

export function documentDisplayName(document: DocumentItem): string {
  const extension = documentFileExtension(document);
  const title = document.title.trim() || '未命名文档';
  if (!extension || title.toLocaleLowerCase().endsWith(extension.toLocaleLowerCase())) {
    return title;
  }
  return `${title}${extension}`;
}

export function documentStorageDisplayLabel(document: DocumentItem): string {
  const extension = documentFileExtension(document);
  const label = storageTypeBaseLabel(document.storageType);
  return extension ? `${label} (${extension})` : label;
}

function documentFileExtension(document: DocumentItem): string {
  const sourcePath = document.projectRelativePath || document.originalPath || document.url || '';
  const cleanPath = sourcePath.split(/[?#]/, 1)[0];
  const fileName = cleanPath.split(/[\\/]/).pop() ?? '';
  const dotIndex = fileName.lastIndexOf('.');
  if (dotIndex <= 0 || dotIndex === fileName.length - 1) {
    return '';
  }
  return fileName.slice(dotIndex).toLocaleLowerCase();
}

function storageTypeBaseLabel(storageType: DocumentItem['storageType']): string {
  const labels: Record<DocumentItem['storageType'], string> = {
    ImportedLocalFile: '本地副本',
    OnlineShortcut: '在线链接',
    MarkdownFile: 'Markdown',
    ImageFile: '图片',
    RemoteFile: '远程文件'
  };
  return labels[storageType];
}

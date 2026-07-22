import type { DocumentItem, ProjectDetails } from '../../shared/types';
import { readDocumentTextContent } from './documentPreview';

export interface AgentDocumentMetadata {
  documentId: string;
  title: string;
  projectRelativePath: string;
  kind: DocumentItem['kind'];
  storageType: DocumentItem['storageType'];
  url?: string;
  tags: string[];
  note?: string;
}

export interface AgentDocumentSearchHit extends AgentDocumentMetadata {
  score: number;
  matchedFields: string[];
}

export interface AgentContentSearchHit {
  document: DocumentItem;
  snippet: string;
  matchStart: number;
  contentLength: number;
  contentTruncated: boolean;
}

const CONTENT_SNIPPET_CHARACTERS = 1_500;
export const MAX_AGENT_CONTENT_SCAN_BYTES_PER_DOCUMENT = 512_000;
export const MAX_AGENT_CONTENT_SCAN_TOTAL_BYTES = 4_000_000;
export const MAX_AGENT_CONTENT_SCAN_DOCUMENTS = 200;
export const MAX_AGENT_CONTENT_SCAN_DURATION_MS = 5_000;

export interface AgentContentSearchResult {
  hits: AgentContentSearchHit[];
  scannedDocumentCount: number;
  scannedBytes: number;
  omittedDocumentIds: string[];
  truncated: boolean;
}

export function toAgentDocumentMetadata(document: DocumentItem): AgentDocumentMetadata {
  return {
    documentId: document.id,
    title: document.title,
    projectRelativePath: document.projectRelativePath,
    kind: document.kind,
    storageType: document.storageType,
    url: toAgentDisplayUrl(document.url),
    tags: [...document.tags],
    note: document.note || undefined
  };
}

export function searchDocumentMetadata(
  documents: DocumentItem[],
  query: string,
  limit: number
): AgentDocumentSearchHit[] {
  const terms = normalizeSearchTerms(query);
  return documents
    .map((document, index) => {
      const fields: Array<[string, string]> = [
        ['title', document.title],
        ['path', document.projectRelativePath],
        ['url', toAgentDisplayUrl(document.url) ?? ''],
        ['note', document.note],
        ['tags', document.tags.join(' ')]
      ];
      const matchedFields = fields
        .filter(([, value]) => terms.some((term) => value.toLocaleLowerCase().includes(term)))
        .map(([name]) => name);
      const score = matchedFields.reduce((total, field) => total + metadataFieldWeight(field), 0);
      return { document, index, score, matchedFields };
    })
    .filter((candidate) => candidate.score > 0)
    .sort((left, right) => right.score - left.score || left.index - right.index)
    .slice(0, limit)
    .map(({ document, score, matchedFields }) => ({
      ...toAgentDocumentMetadata(document),
      score,
      matchedFields
    }));
}

export function toAgentDisplayUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined;
    parsed.username = '';
    parsed.password = '';
    parsed.search = '';
    parsed.hash = '';
    return parsed.toString();
  } catch {
    return undefined;
  }
}

export async function searchLocalDocumentContent(
  details: ProjectDetails,
  documents: DocumentItem[],
  query: string,
  limit: number,
  signal?: AbortSignal
): Promise<AgentContentSearchResult> {
  const terms = normalizeSearchTerms(query);
  const hits: AgentContentSearchHit[] = [];
  const searchableDocuments = documents.filter((document) => document.kind !== 'online');
  const omittedDocumentIds = new Set<string>();
  const startedAt = Date.now();
  let scannedDocumentCount = 0;
  let scannedBytes = 0;
  let scanTruncated = false;
  for (let index = 0; index < searchableDocuments.length; index += 1) {
    throwIfAborted(signal);
    const document = searchableDocuments[index];
    const remainingBytes = MAX_AGENT_CONTENT_SCAN_TOTAL_BYTES - scannedBytes;
    if (
      scannedDocumentCount >= MAX_AGENT_CONTENT_SCAN_DOCUMENTS
      || remainingBytes <= 0
      || Date.now() - startedAt >= MAX_AGENT_CONTENT_SCAN_DURATION_MS
    ) {
      for (const omittedDocument of searchableDocuments.slice(index)) {
        omittedDocumentIds.add(omittedDocument.id);
      }
      scanTruncated = true;
      break;
    }
    let textContent: Awaited<ReturnType<typeof readDocumentTextContent>>;
    try {
      textContent = await readDocumentTextContent(details, document, {
        maximumBytes: Math.min(MAX_AGENT_CONTENT_SCAN_BYTES_PER_DOCUMENT, remainingBytes)
      });
    } catch {
      continue;
    }
    if (!textContent) {
      continue;
    }
    scannedDocumentCount += 1;
    scannedBytes += textContent.bytesRead;
    if (textContent.truncated) {
      omittedDocumentIds.add(document.id);
      scanTruncated = true;
    }
    const normalizedContent = textContent.content.toLocaleLowerCase();
    const matchingPositions = terms
      .map((term) => normalizedContent.indexOf(term))
      .filter((position) => position >= 0);
    if (matchingPositions.length === 0) {
      continue;
    }
    const matchStart = Math.min(...matchingPositions);
    const snippetStart = Math.max(0, matchStart - Math.floor(CONTENT_SNIPPET_CHARACTERS / 3));
    hits.push({
      document,
      snippet: textContent.content.slice(snippetStart, snippetStart + CONTENT_SNIPPET_CHARACTERS),
      matchStart,
      contentLength: textContent.content.length,
      contentTruncated: textContent.truncated
    });
    if (hits.length >= limit) {
      break;
    }
  }
  return {
    hits,
    scannedDocumentCount,
    scannedBytes,
    omittedDocumentIds: [...omittedDocumentIds],
    truncated: scanTruncated
  };
}

function normalizeSearchTerms(query: string): string[] {
  const normalized = query.trim().toLocaleLowerCase();
  if (!normalized) {
    return [];
  }
  const tokens = normalized.split(/[^\p{L}\p{N}]+/u).filter((term) => term.length > 0);
  const hanBigrams = /[\p{Script=Han}]{5,}/u.test(normalized)
    ? Array.from({ length: Math.max(0, normalized.length - 1) }, (_value, index) => normalized.slice(index, index + 2))
    : [];
  return [...new Set([normalized, ...tokens, ...hanBigrams])];
}

function metadataFieldWeight(field: string): number {
  return { title: 8, path: 6, tags: 5, note: 3, url: 2 }[field] ?? 1;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new Error('智能问答已取消');
  }
}

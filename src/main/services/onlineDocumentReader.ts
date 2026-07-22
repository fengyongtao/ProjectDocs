import {
  BrowserWindow,
  type DownloadItem,
  type Event,
  type Session,
  type WebContents
} from 'electron';
import type { DocumentItem } from '../../shared/types';
import { ONLINE_DOCUMENT_USER_AGENT, ONLINE_DOCUMENT_WEBVIEW_PARTITION } from '../../shared/onlinePreview';
import type { AgentOnlineDocumentReadResult } from './projectAgent';

export const ONLINE_DOCUMENT_LOAD_TIMEOUT_MS = 15_000;
export const ONLINE_DOCUMENT_TEXT_LIMIT = 20_000;

interface RestrictedSessionState {
  readerWebContentsIds: Set<number>;
}

const restrictedSessionStates = new Map<Session, RestrictedSessionState>();

interface ExtractedOnlineDocument {
  text: string;
  title: string;
  hasPasswordField: boolean;
  canvasCount: number;
  truncated: boolean;
}

export async function readOnlineDocumentText(
  document: DocumentItem,
  signal?: AbortSignal
): Promise<AgentOnlineDocumentReadResult> {
  if (document.kind !== 'online' || !document.url) {
    return { readStatus: 'failed', reason: '在线文档缺少有效 URL' };
  }

  const registeredUrl = parseHttpUrl(document.url);
  if (!registeredUrl) {
    return { readStatus: 'failed', reason: '在线文档 URL 只支持 HTTP 或 HTTPS' };
  }
  if (signal?.aborted) {
    throw new OnlineDocumentAbortError();
  }

  const readerWindow = new BrowserWindow({
    show: false,
    width: 1024,
    height: 768,
    webPreferences: {
      partition: ONLINE_DOCUMENT_WEBVIEW_PARTITION,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true
    }
  });
  const webContents = readerWindow.webContents;
  const readerSession = webContents.session;
  let blockedNavigationUrl: string | null = null;
  let navigationListenersAttached = false;
  let downloadListenerAttached = false;
  let releasePermissionRestrictions: (() => void) | null = null;

  const preventExternalNavigation = (event: Event, url: string): void => {
    const nextUrl = parseHttpUrl(url);
    if (!nextUrl || !isRegisteredDocumentUrl(nextUrl, registeredUrl)) {
      blockedNavigationUrl = url;
      event.preventDefault();
    }
  };
  const preventReaderDownload = (
    event: Event,
    _item: DownloadItem,
    downloadWebContents: WebContents
  ): void => {
    if (downloadWebContents.id === webContents.id) {
      event.preventDefault();
    }
  };
  try {
    webContents.setUserAgent(ONLINE_DOCUMENT_USER_AGENT);
    webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    webContents.on('will-navigate', preventExternalNavigation);
    webContents.on('will-redirect', preventExternalNavigation);
    navigationListenersAttached = true;
    readerSession.on('will-download', preventReaderDownload);
    downloadListenerAttached = true;
    releasePermissionRestrictions = restrictReaderPermissions(webContents);

    const readOperation = (async (): Promise<AgentOnlineDocumentReadResult> => {
      try {
        await webContents.loadURL(registeredUrl.toString());
      } catch (error) {
        if (!blockedNavigationUrl) {
          throw error;
        }
      }

      if (blockedNavigationUrl) {
        return createBlockedNavigationResult(blockedNavigationUrl);
      }

      const finalUrl = webContents.getURL();
      const parsedFinalUrl = parseHttpUrl(finalUrl);
      if (!parsedFinalUrl || !isRegisteredDocumentUrl(parsedFinalUrl, registeredUrl)) {
        return createBlockedNavigationResult(finalUrl);
      }
      const extracted = await webContents.executeJavaScript(
        ONLINE_DOCUMENT_TEXT_EXTRACTION_SCRIPT,
        true
      ) as ExtractedOnlineDocument;
      if (blockedNavigationUrl) {
        return createBlockedNavigationResult(blockedNavigationUrl);
      }
      if (extracted.hasPasswordField || isLoginUrl(finalUrl) || looksLikeLoginPage(extracted.title, extracted.text)) {
        return { readStatus: 'login-required', reason: '登录会话已失效，请在在线预览中重新登录' };
      }

      const content = cleanExtractedText(extracted.text);
      if (!content || (extracted.canvasCount > 0 && content.length < 80)) {
        return {
          readStatus: 'unsupported',
          reason: extracted.canvasCount > 0 ? '页面主要使用 Canvas 渲染，无法提取正文' : '页面没有可提取的可见正文'
        };
      }
      return {
        readStatus: 'included',
        content,
        reason: extracted.truncated ? '在线正文超过 20,000 字符，已截断' : undefined
      };
    })();

    return await withTimeoutAndAbort(
      readOperation,
      ONLINE_DOCUMENT_LOAD_TIMEOUT_MS,
      signal,
      () => stopOnlineDocumentRead(readerWindow)
    );
  } catch (error) {
    if (error instanceof OnlineDocumentTimeoutError) {
      return { readStatus: 'timeout', reason: '页面加载和正文提取超过 15 秒' };
    }
    if (error instanceof OnlineDocumentAbortError) {
      throw error;
    }
    console.warn('Online document read failed:', {
      target: `${registeredUrl.origin}${registeredUrl.pathname}`,
      errorCode: toSafeErrorCode(error)
    });
    return { readStatus: 'failed', reason: '页面读取失败，请检查网络连接或页面访问状态' };
  } finally {
    try {
      if (navigationListenersAttached && !webContents.isDestroyed()) {
        webContents.removeListener('will-navigate', preventExternalNavigation);
        webContents.removeListener('will-redirect', preventExternalNavigation);
      }
    } catch (error) {
      console.warn('Failed to remove online document navigation restrictions:', toSafeErrorCode(error));
    }
    try {
      if (downloadListenerAttached) {
        readerSession.removeListener('will-download', preventReaderDownload);
      }
    } catch (error) {
      console.warn('Failed to remove online document download restriction:', toSafeErrorCode(error));
    }
    try {
      releasePermissionRestrictions?.();
    } catch (error) {
      console.warn('Failed to remove online document permission restrictions:', toSafeErrorCode(error));
    }
    if (!readerWindow.isDestroyed()) {
      readerWindow.destroy();
    }
  }
}

function restrictReaderPermissions(webContents: WebContents): () => void {
  const readerSession = webContents.session;
  let state = restrictedSessionStates.get(readerSession);
  if (!state) {
    state = { readerWebContentsIds: new Set<number>() };
    const capturedState = state;
    try {
      readerSession.setPermissionCheckHandler((requestingWebContents) => {
        return !requestingWebContents || !capturedState.readerWebContentsIds.has(requestingWebContents.id);
      });
      readerSession.setPermissionRequestHandler((requestingWebContents, _permission, callback) => {
        // 非后台 reader 维持 Electron 默认允许行为，正常在线预览不受限制。
        callback(!capturedState.readerWebContentsIds.has(requestingWebContents.id));
      });
      restrictedSessionStates.set(readerSession, state);
    } catch (error) {
      readerSession.setPermissionCheckHandler(null);
      readerSession.setPermissionRequestHandler(null);
      throw error;
    }
  }

  state.readerWebContentsIds.add(webContents.id);
  let released = false;
  return (): void => {
    if (released) {
      return;
    }
    released = true;
    state.readerWebContentsIds.delete(webContents.id);
    if (state.readerWebContentsIds.size > 0) {
      return;
    }
    restrictedSessionStates.delete(readerSession);
    try {
      readerSession.setPermissionCheckHandler(null);
    } catch (error) {
      console.warn('Failed to clear online document permission check handler:', toSafeErrorCode(error));
    }
    try {
      readerSession.setPermissionRequestHandler(null);
    } catch (error) {
      console.warn('Failed to clear online document permission request handler:', toSafeErrorCode(error));
    }
  };
}

function isRegisteredDocumentUrl(candidate: URL, registered: URL): boolean {
  return candidate.origin === registered.origin
    && candidate.pathname === registered.pathname
    && candidate.search === registered.search;
}

function createBlockedNavigationResult(url: string): AgentOnlineDocumentReadResult {
  return isLoginUrl(url)
    ? { readStatus: 'login-required', reason: '登录会话已失效，请在在线预览中重新登录' }
    : { readStatus: 'unsupported', reason: '页面尝试跳转到未登记 URL，已阻止读取' };
}

export const ONLINE_DOCUMENT_TEXT_EXTRACTION_SCRIPT = `(() => {
  const maximumCharacters = ${ONLINE_DOCUMENT_TEXT_LIMIT};
  const excludedSelector = [
    'script', 'style', 'noscript', 'nav', 'header', 'footer',
    'button', 'input', 'textarea', 'select', 'option',
    '[hidden]', '[aria-hidden="true"]', '[role="navigation"]',
    '[role="dialog"]', '[role="menu"]', '.comment', '.comments'
  ].join(',');
  const preferredSelectors = [
    'article', 'main', '[role="main"]',
    '.document-content', '.doc-content', '.editor-content', '.article-content'
  ];
  const isVisible = (element) => {
    const style = window.getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity || '1') > 0 && rect.width > 0 && rect.height > 0;
  };
  const extract = (root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const parts = [];
    let characterCount = 0;
    let truncated = false;
    let node;
    while ((node = walker.nextNode())) {
      const parent = node.parentElement;
      if (!parent || parent.closest(excludedSelector) || !isVisible(parent)) continue;
      const text = String(node.textContent || '').replace(/\\s+/g, ' ').trim();
      if (!text) continue;
      const separatorLength = parts.length > 0 ? 1 : 0;
      const remainingCharacters = maximumCharacters - characterCount - separatorLength;
      if (remainingCharacters <= 0) {
        truncated = true;
        break;
      }
      if (text.length > remainingCharacters) {
        parts.push(text.slice(0, remainingCharacters));
        truncated = true;
        break;
      }
      parts.push(text);
      characterCount += separatorLength + text.length;
    }
    return { text: parts.join('\\n'), truncated };
  };
  let extracted = { text: '', truncated: false };
  for (const selector of preferredSelectors) {
    const candidate = Array.from(document.querySelectorAll(selector)).find(isVisible);
    if (!candidate) continue;
    const candidateResult = extract(candidate);
    if (candidateResult.text.length > extracted.text.length) extracted = candidateResult;
  }
  if (!extracted.text) extracted = extract(document.body);
  return {
    text: extracted.text,
    title: document.title || '',
    hasPasswordField: Boolean(document.querySelector('input[type="password"]')),
    canvasCount: document.querySelectorAll('canvas').length,
    truncated: extracted.truncated
  };
})()`;

function cleanExtractedText(value: string): string {
  return value
    .replace(/\r/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseHttpUrl(value: string): URL | null {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed : null;
  } catch {
    return null;
  }
}

function isLoginUrl(value: string): boolean {
  return /(?:login|signin|sign-in|auth|passport|oauth)/i.test(value);
}

function looksLikeLoginPage(title: string, text: string): boolean {
  const sample = `${title}\n${text.slice(0, 800)}`;
  return /登录|重新登录|账号登录|sign\s*in|log\s*in/i.test(sample);
}

async function withTimeoutAndAbort<T>(
  promise: Promise<T>,
  timeoutMs: number,
  signal: AbortSignal | undefined,
  stop: () => void
): Promise<T> {
  if (signal?.aborted) {
    stop();
    throw new OnlineDocumentAbortError();
  }

  let timeout: ReturnType<typeof setTimeout> | undefined;
  let abort: (() => void) | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(() => {
          reject(new OnlineDocumentTimeoutError());
          stop();
        }, timeoutMs);
        abort = (): void => {
          reject(new OnlineDocumentAbortError());
          stop();
        };
        signal?.addEventListener('abort', abort, { once: true });
      })
    ]);
  } finally {
    if (timeout) {
      clearTimeout(timeout);
    }
    if (abort) {
      signal?.removeEventListener('abort', abort);
    }
  }
}

function stopOnlineDocumentRead(readerWindow: BrowserWindow): void {
  if (readerWindow.isDestroyed() || readerWindow.webContents.isDestroyed()) {
    return;
  }
  try {
    readerWindow.webContents.stop();
  } catch (error) {
    console.warn('Failed to stop online document read:', toSafeErrorCode(error));
  }
}

class OnlineDocumentTimeoutError extends Error {
  constructor() {
    super('online document load timeout');
  }
}

class OnlineDocumentAbortError extends Error {
  constructor() {
    super('online document read cancelled');
  }
}

function toSafeErrorCode(error: unknown): string {
  if (!error || typeof error !== 'object') {
    return 'UNKNOWN';
  }
  const value = 'code' in error ? error.code : error instanceof Error ? error.name : 'UNKNOWN';
  const normalized = String(value ?? 'UNKNOWN').trim();
  return /^[A-Za-z0-9_-]{1,80}$/.test(normalized) ? normalized : 'UNKNOWN';
}

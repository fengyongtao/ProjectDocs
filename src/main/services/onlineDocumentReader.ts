import {
  BrowserWindow,
  type DownloadItem,
  type Event,
  type WebContents
} from 'electron';
import type { DocumentItem } from '../../shared/types';
import {
  isAllowedOnlineDocumentReaderNavigation,
  isOnlineDocumentLoginUrl,
  ONLINE_DOCUMENT_USER_AGENT,
  ONLINE_DOCUMENT_WEBVIEW_PARTITION
} from '../../shared/onlinePreview';
import type { AgentOnlineDocumentReadResult } from './projectAgent';
import { onlineDocumentSessionService } from './onlineDocumentSessionService';

export const ONLINE_DOCUMENT_LOAD_TIMEOUT_MS = 15_000;
export const ONLINE_DOCUMENT_TEXT_LIMIT = 20_000;
export const ONLINE_DOCUMENT_EXTRACTION_BUDGET_MS = 12_000;
export const ONLINE_DOCUMENT_EXTRACTION_POLL_INTERVAL_MS = 600;
export const ONLINE_DOCUMENT_MIN_EXTRACTED_CHARACTERS = 80;

interface ExtractedOnlineDocument {
  text: string;
  title: string;
  hasPasswordField: boolean;
  canvasCount: number;
  truncated: boolean;
}

/**
 * 从一个已经加载完成的页面（如应用内在线预览视图）提取正文。
 * 页面 URL 必须与登记的文档 URL 同一身份；任何不满足或提取不到正文的情况
 * 返回 null，由调用方回退到隐藏读取窗口给出统一的失败原因。
 */
export async function extractOnlineDocumentTextFromLoadedPage(
  webContents: WebContents,
  registeredUrlValue: string
): Promise<AgentOnlineDocumentReadResult | null> {
  const registeredUrl = parseHttpUrl(registeredUrlValue);
  if (!registeredUrl || webContents.isDestroyed() || webContents.isLoading()) {
    return null;
  }
  const currentUrl = parseHttpUrl(webContents.getURL());
  if (!currentUrl || !isAllowedOnlineDocumentReaderNavigation(registeredUrl, currentUrl)) {
    return null;
  }

  let extracted: ExtractedOnlineDocument;
  try {
    extracted = await webContents.executeJavaScript(
      ONLINE_DOCUMENT_TEXT_EXTRACTION_SCRIPT,
      true
    ) as ExtractedOnlineDocument;
  } catch {
    return null;
  }
  if (
    extracted.hasPasswordField
    || isOnlineDocumentLoginUrl(webContents.getURL())
    || looksLikeLoginPage(extracted.title, extracted.text)
  ) {
    return null;
  }

  const content = cleanExtractedText(extracted.text);
  if (!content || (extracted.canvasCount > 0 && content.length < 80)) {
    return null;
  }
  return {
    readStatus: 'included',
    content,
    reason: extracted.truncated ? '在线正文超过 20,000 字符，已截断' : undefined
  };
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

  onlineDocumentSessionService.getSession();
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

  const preventExternalNavigation = (event: Event, url: string): void => {
    const nextUrl = parseHttpUrl(url);
    if (!nextUrl || !isAllowedOnlineDocumentReaderNavigation(registeredUrl, nextUrl)) {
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

    const readOperation = (async (): Promise<AgentOnlineDocumentReadResult> => {
      const readStartedAt = Date.now();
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

      const verifyCurrentUrl = (): AgentOnlineDocumentReadResult | null => {
        const finalUrl = webContents.getURL();
        const parsedFinalUrl = parseHttpUrl(finalUrl);
        if (!parsedFinalUrl || !isAllowedOnlineDocumentReaderNavigation(registeredUrl, parsedFinalUrl)) {
          return createBlockedNavigationResult(finalUrl);
        }
        return null;
      };
      const blockedResult = verifyCurrentUrl();
      if (blockedResult) {
        return blockedResult;
      }
      const runExtraction = async (): Promise<ExtractedOnlineDocument> => {
        return await webContents.executeJavaScript(
          ONLINE_DOCUMENT_TEXT_EXTRACTION_SCRIPT,
          true
        ) as ExtractedOnlineDocument;
      };

      // 在线文档平台多为 SPA：did-finish-load 后正文才异步渲染，
      // 因此轮询等待可见正文出现；短正文连续两次稳定不变则提前结束。
      let extracted = await runExtraction();
      let stableText = cleanExtractedText(extracted.text);
      const extractionDeadlineAt = readStartedAt + ONLINE_DOCUMENT_EXTRACTION_BUDGET_MS;
      while (
        !blockedNavigationUrl
        && !extracted.hasPasswordField
        && stableText.length < ONLINE_DOCUMENT_MIN_EXTRACTED_CHARACTERS
        && Date.now() + ONLINE_DOCUMENT_EXTRACTION_POLL_INTERVAL_MS < extractionDeadlineAt
      ) {
        await waitBeforeNextExtraction();
        if (signal?.aborted) {
          throw new OnlineDocumentAbortError();
        }
        if (webContents.isDestroyed()) {
          break;
        }
        extracted = await runExtraction();
        const nextText = cleanExtractedText(extracted.text);
        const isStableShortContent = nextText.length > 0 && nextText === stableText;
        stableText = nextText;
        if (isStableShortContent) {
          break;
        }
      }
      if (blockedNavigationUrl) {
        return createBlockedNavigationResult(blockedNavigationUrl);
      }
      const blockedAfterExtraction = verifyCurrentUrl();
      if (blockedAfterExtraction) {
        return blockedAfterExtraction;
      }
      if (
        extracted.hasPasswordField
        || isOnlineDocumentLoginUrl(webContents.getURL())
        || looksLikeLoginPage(extracted.title, extracted.text)
      ) {
        return { readStatus: 'login-required', reason: '需要登录：请在应用内打开该文档的在线预览并完成登录（系统浏览器里的登录不生效）' };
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
    if (!readerWindow.isDestroyed()) {
      readerWindow.destroy();
    }
  }
}

function createBlockedNavigationResult(url: string): AgentOnlineDocumentReadResult {
  return isOnlineDocumentLoginUrl(url)
    ? { readStatus: 'login-required', reason: '需要登录：请在应用内打开该文档的在线预览并完成登录（系统浏览器里的登录不生效）' }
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

function looksLikeLoginPage(title: string, text: string): boolean {
  // 只有在页面几乎没有正文时才用关键词启发式判断登录页，
  // 避免把正文碰巧提到“登录”的真实文档误判为会话失效。
  const compactText = text.trim();
  if (compactText.length >= 200) {
    return false;
  }
  const sample = `${title}\n${compactText}`;
  return /登录|扫码|sign\s*in|log\s*in/i.test(sample);
}

function waitBeforeNextExtraction(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ONLINE_DOCUMENT_EXTRACTION_POLL_INTERVAL_MS));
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

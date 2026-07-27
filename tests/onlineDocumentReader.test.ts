import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

describe('onlineDocumentReader policy', () => {
  it('uses the persisted online-document session with a sandboxed hidden window', async () => {
    const source = await readSource();
    const sessionServiceSource = await readFile(
      new URL('../src/main/services/onlineDocumentSessionService.ts', import.meta.url),
      'utf-8'
    );
    expect(source).toContain('ONLINE_DOCUMENT_WEBVIEW_PARTITION');
    expect(source).toContain('show: false');
    expect(source).toContain('nodeIntegration: false');
    expect(source).toContain('contextIsolation: true');
    expect(source).toContain('sandbox: true');
    expect(source).toContain("setWindowOpenHandler(() => ({ action: 'deny' }))");
    expect(source).toContain("readerSession.on('will-download', preventReaderDownload)");
    expect(source).toContain('onlineDocumentSessionService.getSession()');
    expect(source).not.toContain('callback(!capturedState.readerWebContentsIds.has');
    expect(sessionServiceSource).toContain('setPermissionCheckHandler(() => false)');
    expect(sessionServiceSource).toContain('callback(false)');
    expect(sessionServiceSource).toContain('setDevicePermissionHandler(() => false)');
    expect(sessionServiceSource).not.toContain('callback(true)');
  });

  it('excludes sensitive form and non-content elements from extraction', async () => {
    const source = await readSource();
    for (const selector of ['script', 'style', 'nav', 'button', 'input', 'textarea', 'select']) {
      expect(source).toContain(`'${selector}'`);
    }
    expect(source).toContain('input[type="password"]');
    expect(source).not.toContain('localStorage');
    expect(source).not.toContain('document.cookie');
  });

  it('blocks navigation away from the registered URL and applies one deadline to loading and extraction', async () => {
    const source = await readSource();
    expect(source).toContain('isAllowedOnlineDocumentReaderNavigation(registeredUrl, nextUrl)');
    expect(source).toContain('isAllowedOnlineDocumentReaderNavigation(registeredUrl, parsedFinalUrl)');
    expect(source).toContain('ONLINE_DOCUMENT_LOAD_TIMEOUT_MS = 15_000');
    expect(source).toContain('const readOperation = (async ()');
    expect(source).toContain('await webContents.loadURL');
    expect(source).toContain('await webContents.executeJavaScript');
    expect(source).toContain('withTimeoutAndAbort(');
    expect(source).toContain("readStatus: 'timeout'");
  });

  it('limits text while walking the page instead of building an unbounded body string', async () => {
    const source = await readSource();
    expect(source).toContain('ONLINE_DOCUMENT_TEXT_LIMIT = 20_000');
    expect(source).toContain('const maximumCharacters = ${ONLINE_DOCUMENT_TEXT_LIMIT}');
    expect(source).toContain('const remainingCharacters = maximumCharacters - characterCount - separatorLength');
    expect(source).toContain('parts.push(text.slice(0, remainingCharacters))');
    expect(source).toContain('truncated: extracted.truncated');
  });

  it('propagates cancellation through the full read and always destroys the hidden window', async () => {
    const source = await readSource();
    expect(source).toContain('signal?: AbortSignal');
    expect(source).toContain("signal?.addEventListener('abort', abort, { once: true })");
    expect(source).toContain('stopOnlineDocumentRead(readerWindow)');
    expect(source).toContain('if (!readerWindow.isDestroyed())');
    expect(source).toContain('readerWindow.destroy()');
  });

  it('isolates online-read authorization by conversation, provider and exact origin', async () => {
    const mainSource = await readFile(new URL('../src/main/index.ts', import.meta.url), 'utf-8');
    expect(mainSource).toContain('allowedAgentOnlineOriginsByConversation');
    expect(mainSource).toContain('JSON.stringify([projectId, conversationId])');
    expect(mainSource).toContain('conversationId,');
    expect(mainSource).toContain('details.project.id,');
    expect(mainSource).toContain('settings.provider,');
    expect(mainSource).toContain('settings.baseUrl,');
    expect(mainSource).toContain('const authorizationSessionId = `legacy-${randomUUID()}`');
    expect(mainSource).toContain('clearAgentOnlineAuthorizations(details.project.id, input.conversationId)');
    expect(mainSource).not.toContain('allowedAgentOnlineDomains');
  });

  it('polls for SPA-rendered content and tightens the login-page heuristic', async () => {
    const source = await readSource();
    expect(source).toContain('ONLINE_DOCUMENT_EXTRACTION_BUDGET_MS = 12_000');
    expect(source).toContain('ONLINE_DOCUMENT_EXTRACTION_POLL_INTERVAL_MS = 600');
    expect(source).toContain('ONLINE_DOCUMENT_MIN_EXTRACTED_CHARACTERS = 80');
    expect(source).toContain('const runExtraction = async');
    expect(source).toContain('stableText.length < ONLINE_DOCUMENT_MIN_EXTRACTED_CHARACTERS');
    expect(source).toContain('const isStableShortContent = nextText.length > 0 && nextText === stableText;');
    expect(source).toContain('if (compactText.length >= 200)');
    expect(source).toContain('const blockedAfterExtraction = verifyCurrentUrl();');
  });

  it('prefers the logged-in preview page and keeps the fallback reasons actionable', async () => {
    const source = await readSource();
    const mainSource = await readFile(new URL('../src/main/index.ts', import.meta.url), 'utf-8');
    const previewExtractor =
      source.match(/export async function extractOnlineDocumentTextFromLoadedPage\([\s\S]*?\n\}/)?.[0] ?? '';

    expect(previewExtractor).toContain('isAllowedOnlineDocumentReaderNavigation(registeredUrl, currentUrl)');
    expect(previewExtractor).toContain('webContents.isDestroyed() || webContents.isLoading()');
    expect(previewExtractor).toContain('looksLikeLoginPage(extracted.title, extracted.text)');
    expect(mainSource).toContain('async function readAgentOnlineDocument(');
    expect(mainSource).toContain('extractOnlineDocumentTextFromLoadedPage(view.webContents, document.url)');
    expect(mainSource).toContain('onlineDocumentViewLoadedTargetUrl === onlineDocumentViewUrl');
    expect(mainSource.match(/readOnlineDocument: readAgentOnlineDocument/g)).toHaveLength(2);
    expect(mainSource).not.toContain('readOnlineDocument: readOnlineDocumentText');
    expect(source).toContain('需要登录：请在应用内打开该文档的在线预览并完成登录');
  });

  it('does not expose registered query strings through read failure reasons', async () => {
    const source = await readSource();
    expect(source).toContain("reason: '页面读取失败，请检查网络连接或页面访问状态'");
    expect(source).toContain('target: `${registeredUrl.origin}${registeredUrl.pathname}`');
    expect(source).not.toContain('页面读取失败：${toErrorMessage(error)}');
  });
});

async function readSource(): Promise<string> {
  return readFile(new URL('../src/main/services/onlineDocumentReader.ts', import.meta.url), 'utf-8');
}

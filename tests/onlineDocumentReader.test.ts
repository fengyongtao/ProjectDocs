import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

describe('onlineDocumentReader policy', () => {
  it('uses the persisted online-document session with a sandboxed hidden window', async () => {
    const source = await readSource();
    expect(source).toContain('ONLINE_DOCUMENT_WEBVIEW_PARTITION');
    expect(source).toContain('show: false');
    expect(source).toContain('nodeIntegration: false');
    expect(source).toContain('contextIsolation: true');
    expect(source).toContain('sandbox: true');
    expect(source).toContain("setWindowOpenHandler(() => ({ action: 'deny' }))");
    expect(source).toContain("readerSession.on('will-download', preventReaderDownload)");
    expect(source).toContain('restrictReaderPermissions(webContents)');
    expect(source).toContain('requestingWebContents.id');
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
    expect(source).toContain('isRegisteredDocumentUrl(nextUrl, registeredUrl)');
    expect(source).toContain('candidate.pathname === registered.pathname');
    expect(source).toContain('candidate.search === registered.search');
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
    expect(mainSource).toContain('input.conversationId,');
    expect(mainSource).toContain('details.project.id,');
    expect(mainSource).toContain('settings.provider,');
    expect(mainSource).toContain('settings.baseUrl,');
    expect(mainSource).toContain('const authorizationSessionId = `legacy-${randomUUID()}`');
    expect(mainSource).toContain('clearAgentOnlineAuthorizations(details.project.id, input.conversationId)');
    expect(mainSource).not.toContain('allowedAgentOnlineDomains');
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

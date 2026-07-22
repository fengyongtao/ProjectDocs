import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocumentItem } from '../src/shared/types';

const electronMock = vi.hoisted(() => {
  const runtime = {
    loadURL: async (_url: string): Promise<void> => undefined,
    executeJavaScript: async (): Promise<unknown> => ({
      text: '可读取正文',
      title: '文档',
      hasPasswordField: false,
      canvasCount: 0,
      truncated: false
    })
  };

  type Listener = (...args: unknown[]) => void;
  type PermissionRequestHandler = (
    webContents: { id: number },
    permission: string,
    callback: (granted: boolean) => void
  ) => void;
  type PermissionCheckHandler = (webContents: { id: number } | null) => boolean;

  class MockSession {
    private readonly listeners = new Map<string, Listener>();
    permissionRequestHandler: PermissionRequestHandler | null = null;
    permissionCheckHandler: PermissionCheckHandler | null = null;
    readonly on = vi.fn((event: string, listener: Listener) => {
      this.listeners.set(event, listener);
    });
    readonly removeListener = vi.fn((event: string, listener: Listener) => {
      if (this.listeners.get(event) === listener) {
        this.listeners.delete(event);
      }
    });
    readonly setPermissionRequestHandler = vi.fn((handler: PermissionRequestHandler | null) => {
      this.permissionRequestHandler = handler;
    });
    readonly setPermissionCheckHandler = vi.fn((handler: PermissionCheckHandler | null) => {
      this.permissionCheckHandler = handler;
    });

    emit(event: string, ...args: unknown[]): void {
      this.listeners.get(event)?.(...args);
    }

    reset(): void {
      this.listeners.clear();
      this.permissionRequestHandler = null;
      this.permissionCheckHandler = null;
      this.on.mockClear();
      this.removeListener.mockClear();
      this.setPermissionRequestHandler.mockClear();
      this.setPermissionCheckHandler.mockClear();
    }
  }

  const sharedSession = new MockSession();
  let nextWebContentsId = 1;

  class MockBrowserWindow {
    static readonly instances: MockBrowserWindow[] = [];

    private destroyed = false;
    private webContentsDestroyed = false;
    private readonly listeners = new Map<string, Listener>();
    readonly webContents = {
      id: nextWebContentsId++,
      session: sharedSession,
      setUserAgent: vi.fn(),
      setWindowOpenHandler: vi.fn(),
      on: vi.fn((event: string, listener: Listener) => {
        this.listeners.set(event, listener);
      }),
      removeListener: vi.fn((event: string, listener: Listener) => {
        if (this.listeners.get(event) === listener) {
          this.listeners.delete(event);
        }
      }),
      loadURL: vi.fn((url: string) => runtime.loadURL(url)),
      executeJavaScript: vi.fn(() => runtime.executeJavaScript()),
      getURL: vi.fn(() => 'https://docs.example.com/document'),
      stop: vi.fn(),
      isDestroyed: vi.fn(() => this.webContentsDestroyed)
    };
    readonly destroy = vi.fn(() => {
      this.destroyed = true;
      this.webContentsDestroyed = true;
    });

    constructor(_options: unknown) {
      MockBrowserWindow.instances.push(this);
    }

    isDestroyed(): boolean {
      return this.destroyed;
    }

    emitWebContents(event: string, ...args: unknown[]): void {
      this.listeners.get(event)?.(...args);
    }
  }

  return { MockBrowserWindow, runtime, sharedSession };
});

vi.mock('electron', () => ({ BrowserWindow: electronMock.MockBrowserWindow }));

import {
  ONLINE_DOCUMENT_LOAD_TIMEOUT_MS,
  ONLINE_DOCUMENT_TEXT_EXTRACTION_SCRIPT,
  readOnlineDocumentText
} from '../src/main/services/onlineDocumentReader';

describe('onlineDocumentReader runtime', () => {
  beforeEach(() => {
    vi.useRealTimers();
    electronMock.MockBrowserWindow.instances.length = 0;
    electronMock.sharedSession.reset();
    electronMock.runtime.loadURL = async () => undefined;
    electronMock.runtime.executeJavaScript = async () => ({
      text: '可读取正文',
      title: '文档',
      hasPasswordField: false,
      canvasCount: 0,
      truncated: false
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('times out while body extraction is still pending and destroys the hidden window', async () => {
    vi.useFakeTimers();
    electronMock.runtime.executeJavaScript = () => new Promise<never>(() => undefined);

    const resultPromise = readOnlineDocumentText(createOnlineDocument());
    await vi.advanceTimersByTimeAsync(ONLINE_DOCUMENT_LOAD_TIMEOUT_MS);

    await expect(resultPromise).resolves.toMatchObject({
      readStatus: 'timeout',
      reason: expect.stringContaining('正文提取')
    });
    const readerWindow = electronMock.MockBrowserWindow.instances[0];
    expect(readerWindow.webContents.executeJavaScript).toHaveBeenCalledOnce();
    expect(readerWindow.webContents.stop).toHaveBeenCalledOnce();
    expect(readerWindow.destroy).toHaveBeenCalledOnce();
  });

  it('aborts a pending extraction and destroys the hidden window', async () => {
    electronMock.runtime.executeJavaScript = () => new Promise<never>(() => undefined);
    const controller = new AbortController();

    const resultPromise = readOnlineDocumentText(createOnlineDocument(), controller.signal);
    await Promise.resolve();
    controller.abort();

    await expect(resultPromise).rejects.toThrow('online document read cancelled');
    const readerWindow = electronMock.MockBrowserWindow.instances[0];
    expect(readerWindow.webContents.stop).toHaveBeenCalledOnce();
    expect(readerWindow.destroy).toHaveBeenCalledOnce();
  });

  it('denies downloads and permissions only for the hidden reader webContents', async () => {
    electronMock.runtime.executeJavaScript = () => new Promise<never>(() => undefined);
    const controller = new AbortController();
    const resultPromise = readOnlineDocumentText(createOnlineDocument(), controller.signal);
    await Promise.resolve();

    const readerWindow = electronMock.MockBrowserWindow.instances[0];
    const readerDownloadEvent = { preventDefault: vi.fn() };
    electronMock.sharedSession.emit('will-download', readerDownloadEvent, {}, readerWindow.webContents);
    expect(readerDownloadEvent.preventDefault).toHaveBeenCalledOnce();

    const previewWebContents = { id: readerWindow.webContents.id + 10_000 };
    const previewDownloadEvent = { preventDefault: vi.fn() };
    electronMock.sharedSession.emit('will-download', previewDownloadEvent, {}, previewWebContents);
    expect(previewDownloadEvent.preventDefault).not.toHaveBeenCalled();

    const readerPermissionResult = vi.fn();
    electronMock.sharedSession.permissionRequestHandler?.(
      readerWindow.webContents,
      'media',
      readerPermissionResult
    );
    expect(readerPermissionResult).toHaveBeenCalledWith(false);

    const previewPermissionResult = vi.fn();
    electronMock.sharedSession.permissionRequestHandler?.(
      previewWebContents,
      'media',
      previewPermissionResult
    );
    expect(previewPermissionResult).toHaveBeenCalledWith(true);
    expect(electronMock.sharedSession.permissionCheckHandler?.(readerWindow.webContents)).toBe(false);
    expect(electronMock.sharedSession.permissionCheckHandler?.(previewWebContents)).toBe(true);

    controller.abort();
    await expect(resultPromise).rejects.toThrow('online document read cancelled');
    expect(electronMock.sharedSession.permissionRequestHandler).toBeNull();
    expect(electronMock.sharedSession.permissionCheckHandler).toBeNull();
    expect(electronMock.sharedSession.removeListener).toHaveBeenCalledWith(
      'will-download',
      expect.any(Function)
    );
  });

  it('blocks same-origin path changes, maps login redirects and allows hash-only navigation', async () => {
    const blockedEvent = { preventDefault: vi.fn() };
    electronMock.runtime.loadURL = async () => {
      electronMock.MockBrowserWindow.instances.at(-1)?.emitWebContents(
        'will-redirect',
        blockedEvent,
        'https://docs.example.com/other-document'
      );
      throw Object.assign(new Error('navigation blocked'), { code: 'ERR_ABORTED' });
    };
    await expect(readOnlineDocumentText(createOnlineDocument())).resolves.toMatchObject({
      readStatus: 'unsupported',
      reason: expect.stringContaining('未登记 URL')
    });
    expect(blockedEvent.preventDefault).toHaveBeenCalledOnce();

    const loginEvent = { preventDefault: vi.fn() };
    electronMock.runtime.loadURL = async () => {
      electronMock.MockBrowserWindow.instances.at(-1)?.emitWebContents(
        'will-redirect',
        loginEvent,
        'https://docs.example.com/login?return=document'
      );
      throw Object.assign(new Error('navigation blocked'), { code: 'ERR_ABORTED' });
    };
    await expect(readOnlineDocumentText(createOnlineDocument())).resolves.toMatchObject({
      readStatus: 'login-required'
    });
    expect(loginEvent.preventDefault).toHaveBeenCalledOnce();

    const hashOnlyEvent = { preventDefault: vi.fn() };
    electronMock.runtime.loadURL = async () => {
      electronMock.MockBrowserWindow.instances.at(-1)?.emitWebContents(
        'will-redirect',
        hashOnlyEvent,
        'https://docs.example.com/document#section-2'
      );
    };
    await expect(readOnlineDocumentText(createOnlineDocument())).resolves.toMatchObject({
      readStatus: 'included'
    });
    expect(hashOnlyEvent.preventDefault).not.toHaveBeenCalled();
  });

  it('reports extraction truncation without exposing signed query values after load failures', async () => {
    expect(ONLINE_DOCUMENT_TEXT_EXTRACTION_SCRIPT).toContain('const maximumCharacters = 20000');
    electronMock.runtime.executeJavaScript = async () => ({
      text: '甲'.repeat(20_000),
      title: '文档',
      hasPasswordField: false,
      canvasCount: 0,
      truncated: true
    });
    await expect(readOnlineDocumentText(createOnlineDocument())).resolves.toMatchObject({
      readStatus: 'included',
      reason: expect.stringContaining('20,000')
    });

    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    electronMock.runtime.loadURL = async () => {
      throw Object.assign(
        new Error('Failed https://user:password@docs.example.com/document?token=secret#fragment'),
        { code: 'ERR_FAILED' }
      );
    };
    const failedResult = await readOnlineDocumentText(
      createOnlineDocument('https://user:password@docs.example.com/document?token=secret#fragment')
    );
    expect(failedResult).toMatchObject({ readStatus: 'failed' });
    expect(JSON.stringify(failedResult)).not.toContain('secret');
    expect(JSON.stringify(consoleWarn.mock.calls)).not.toContain('secret');
  });
});

function createOnlineDocument(url = 'https://docs.example.com/document'): DocumentItem {
  const timestamp = '2026-07-21T00:00:00.000Z';
  return {
    id: 'online-document',
    title: '在线文档',
    kind: 'online',
    storageType: 'OnlineShortcut',
    directoryId: 'requirements',
    projectRelativePath: '需求/在线文档.url',
    url,
    tags: [],
    note: '',
    createdAt: timestamp,
    updatedAt: timestamp,
    lastOpenedAt: null,
    favorite: false
  };
}

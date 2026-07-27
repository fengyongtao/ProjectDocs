import { describe, expect, it, vi } from 'vitest';
import type { Session, WebContents } from 'electron';
import { OnlineDocumentSessionService } from '../src/main/services/onlineDocumentSessionService';

describe('OnlineDocumentSessionService', () => {
  it('configures a default-deny permission policy once for the persistent session', () => {
    const session = createSession();
    const service = new OnlineDocumentSessionService(() => session.value);

    service.getSession();
    service.getSession();

    expect(session.setPermissionCheckHandler).toHaveBeenCalledOnce();
    expect(session.setPermissionRequestHandler).toHaveBeenCalledOnce();
    expect(session.setDevicePermissionHandler).toHaveBeenCalledOnce();
    expect(session.permissionCheckHandler?.()).toBe(false);
    expect(session.devicePermissionHandler?.()).toBe(false);

    const permissionResult = vi.fn();
    session.permissionRequestHandler?.(permissionResult);
    expect(permissionResult).toHaveBeenCalledWith(false);
  });

  it('flushes cookies and storage after a verified login', async () => {
    const session = createSession();
    const service = new OnlineDocumentSessionService(() => session.value);

    await service.persist();

    expect(session.flushStore).toHaveBeenCalledOnce();
    expect(session.flushStorageData).toHaveBeenCalledOnce();
  });

  it('clears only the recognized document platform origins', async () => {
    const session = createSession();
    const service = new OnlineDocumentSessionService(() => session.value);

    await expect(service.clearPlatformData('https://www.kdocs.cn/l/document-id')).resolves.toBe('wps');

    const clearedOrigins = session.clearStorageData.mock.calls.map(([options]) => options.origin);
    expect(clearedOrigins).toContain('https://www.kdocs.cn');
    expect(clearedOrigins).toContain('https://account.kdocs.cn');
    expect(clearedOrigins).toContain('https://account.wps.cn');
    expect(clearedOrigins).not.toContain('https://doc.weixin.qq.com');
    expect(session.removeCookie).toHaveBeenCalledWith(
      'https://account.wps.cn/',
      'wps-session'
    );
    expect(session.removeCookie).not.toHaveBeenCalledWith(
      'https://doc.weixin.qq.com/',
      'wecom-session'
    );
    await expect(service.clearPlatformData('https://example.com/document')).rejects.toThrow(
      '无法识别在线文档平台'
    );
  });

  it('verifies the original document before reporting that login was persisted', async () => {
    const session = createSession();
    const service = new OnlineDocumentSessionService(() => session.value);
    const authenticatedWebContents = createWebContents(
      'https://kdocs.cn/l/document-id?from=desktop',
      {
        title: '项目需求',
        visibleTextSample: '需求正文',
        hasPasswordField: false
      }
    );

    await expect(
      service.verifyLoadedDocument(
        authenticatedWebContents,
        'https://www.kdocs.cn/l/document-id?from=share'
      )
    ).resolves.toMatchObject({
      status: 'authenticated',
      platformId: 'wps'
    });
    expect(session.flushStore).toHaveBeenCalledOnce();

    const loginWebContents = createWebContents(
      'https://account.wps.cn/login',
      {
        title: '登录',
        visibleTextSample: '请登录',
        hasPasswordField: true
      }
    );
    await expect(
      service.verifyLoadedDocument(
        loginWebContents,
        'https://www.kdocs.cn/l/document-id'
      )
    ).resolves.toMatchObject({
      status: 'login-required'
    });
  });
});

function createSession(): {
  value: Session;
  flushStore: ReturnType<typeof vi.fn>;
  flushStorageData: ReturnType<typeof vi.fn>;
  clearStorageData: ReturnType<typeof vi.fn>;
  removeCookie: ReturnType<typeof vi.fn>;
  setPermissionCheckHandler: ReturnType<typeof vi.fn>;
  setPermissionRequestHandler: ReturnType<typeof vi.fn>;
  setDevicePermissionHandler: ReturnType<typeof vi.fn>;
  permissionCheckHandler: (() => boolean) | null;
  permissionRequestHandler: ((callback: (granted: boolean) => void) => void) | null;
  devicePermissionHandler: (() => boolean) | null;
} {
  const state = {
    flushStore: vi.fn(async (): Promise<void> => undefined),
    flushStorageData: vi.fn(),
    clearStorageData: vi.fn(async (): Promise<void> => undefined),
    getCookies: vi.fn(async () => [
      {
        name: 'wps-session',
        value: 'secret',
        domain: '.account.wps.cn',
        path: '/',
        secure: true
      },
      {
        name: 'wecom-session',
        value: 'secret',
        domain: '.doc.weixin.qq.com',
        path: '/',
        secure: true
      }
    ]),
    removeCookie: vi.fn(async (): Promise<void> => undefined),
    setPermissionCheckHandler: vi.fn(),
    setPermissionRequestHandler: vi.fn(),
    setDevicePermissionHandler: vi.fn(),
    permissionCheckHandler: null as (() => boolean) | null,
    permissionRequestHandler: null as ((callback: (granted: boolean) => void) => void) | null,
    devicePermissionHandler: null as (() => boolean) | null
  };
  state.setPermissionCheckHandler.mockImplementation((handler: () => boolean) => {
    state.permissionCheckHandler = handler;
  });
  state.setPermissionRequestHandler.mockImplementation(
    (handler: (_webContents: WebContents, permission: string, callback: (granted: boolean) => void) => void) => {
      state.permissionRequestHandler = (callback) => handler({} as WebContents, 'media', callback);
    }
  );
  state.setDevicePermissionHandler.mockImplementation((handler: () => boolean) => {
    state.devicePermissionHandler = handler;
  });

  return {
    flushStore: state.flushStore,
    flushStorageData: state.flushStorageData,
    clearStorageData: state.clearStorageData,
    removeCookie: state.removeCookie,
    setPermissionCheckHandler: state.setPermissionCheckHandler,
    setPermissionRequestHandler: state.setPermissionRequestHandler,
    setDevicePermissionHandler: state.setDevicePermissionHandler,
    get permissionCheckHandler() {
      return state.permissionCheckHandler;
    },
    get permissionRequestHandler() {
      return state.permissionRequestHandler;
    },
    get devicePermissionHandler() {
      return state.devicePermissionHandler;
    },
    value: {
      cookies: {
        flushStore: state.flushStore,
        get: state.getCookies,
        remove: state.removeCookie
      },
      flushStorageData: state.flushStorageData,
      clearStorageData: state.clearStorageData,
      setPermissionCheckHandler: state.setPermissionCheckHandler,
      setPermissionRequestHandler: state.setPermissionRequestHandler,
      setDevicePermissionHandler: state.setDevicePermissionHandler
    } as unknown as Session
  };
}

function createWebContents(
  url: string,
  signals: {
    title: string;
    visibleTextSample: string;
    hasPasswordField: boolean;
  }
): WebContents {
  return {
    getURL: vi.fn(() => url),
    executeJavaScript: vi.fn(async () => signals)
  } as unknown as WebContents;
}

import { session, type Session, type WebContents } from 'electron';
import {
  getOnlineDocumentPlatformPolicy,
  isAllowedOnlineDocumentReaderNavigation,
  isOnlineDocumentLoginUrl,
  ONLINE_DOCUMENT_WEBVIEW_PARTITION,
  resolveOnlineDocumentPlatform,
  type OnlineDocumentPlatformId
} from '../../shared/onlinePreview';

export type OnlineDocumentVerificationStatus =
  | 'authenticated'
  | 'login-required'
  | 'failed';

export interface OnlineDocumentVerificationResult {
  status: OnlineDocumentVerificationStatus;
  platformId: OnlineDocumentPlatformId | null;
  finalUrl: string;
  reason?: string;
}

interface OnlineDocumentPageSignals {
  title: string;
  visibleTextSample: string;
  hasPasswordField: boolean;
}

type OnlineDocumentSessionProvider = () => Session;

const ONLINE_DOCUMENT_PAGE_VERIFICATION_SCRIPT = `(() => ({
  title: document.title || '',
  visibleTextSample: String(document.body?.innerText || '').slice(0, 800),
  hasPasswordField: Boolean(document.querySelector('input[type="password"]'))
}))()`;

export class OnlineDocumentSessionService {
  private configuredSession: Session | null = null;

  constructor(
    private readonly sessionProvider: OnlineDocumentSessionProvider = () =>
      session.fromPartition(ONLINE_DOCUMENT_WEBVIEW_PARTITION)
  ) {}

  getSession(): Session {
    const onlineDocumentSession = this.sessionProvider();
    if (this.configuredSession !== onlineDocumentSession) {
      this.configurePermissionPolicy(onlineDocumentSession);
      this.configuredSession = onlineDocumentSession;
    }
    return onlineDocumentSession;
  }

  async persist(): Promise<void> {
    const onlineDocumentSession = this.getSession();
    await onlineDocumentSession.cookies.flushStore();
    onlineDocumentSession.flushStorageData();
  }

  async clearPlatformData(url: string): Promise<OnlineDocumentPlatformId> {
    const platformId = resolveOnlineDocumentPlatform(url);
    if (!platformId) {
      throw new Error('无法识别在线文档平台，未清除任何登录数据');
    }

    const policy = getOnlineDocumentPlatformPolicy(platformId);
    const platformHosts = new Set<string>([
      ...policy.documentHosts,
      ...policy.authenticationHosts
    ]);
    const onlineDocumentSession = this.getSession();
    const cookies = await onlineDocumentSession.cookies.get({});
    for (const cookie of cookies) {
      const cookieDomain = cookie.domain?.replace(/^\./, '').toLowerCase();
      if (!cookieDomain) {
        continue;
      }
      if (![...policy.cookieDomains].some((domain) =>
        cookieDomain === domain || cookieDomain.endsWith(`.${domain}`)
      )) {
        continue;
      }

      const cookieUrl = `${cookie.secure ? 'https' : 'http'}://${cookieDomain}${cookie.path || '/'}`;
      await onlineDocumentSession.cookies.remove(cookieUrl, cookie.name);
    }

    for (const hostname of platformHosts) {
      await onlineDocumentSession.clearStorageData({
        origin: `https://${hostname}`,
        storages: [
          'cookies',
          'indexdb',
          'localstorage',
          'serviceworkers',
          'cachestorage'
        ]
      });
    }

    await this.persist();
    return platformId;
  }

  async verifyLoadedDocument(
    webContents: WebContents,
    targetDocumentUrl: string
  ): Promise<OnlineDocumentVerificationResult> {
    const finalUrl = webContents.getURL();
    const platformId = resolveOnlineDocumentPlatform(targetDocumentUrl);
    if (isOnlineDocumentLoginUrl(finalUrl)) {
      return {
        status: 'login-required',
        platformId,
        finalUrl,
        reason: '在线文档仍停留在登录页面'
      };
    }

    if (!isAllowedOnlineDocumentReaderNavigation(targetDocumentUrl, finalUrl)) {
      return {
        status: 'failed',
        platformId,
        finalUrl,
        reason: '登录后未返回原始在线文档'
      };
    }

    const signals = await webContents.executeJavaScript(
      ONLINE_DOCUMENT_PAGE_VERIFICATION_SCRIPT,
      true
    ) as OnlineDocumentPageSignals;
    if (
      signals.hasPasswordField
      || looksLikeLoginPage(signals.title, signals.visibleTextSample)
    ) {
      return {
        status: 'login-required',
        platformId,
        finalUrl,
        reason: '在线文档页面仍要求登录'
      };
    }

    await this.persist();
    return {
      status: 'authenticated',
      platformId,
      finalUrl
    };
  }

  private configurePermissionPolicy(onlineDocumentSession: Session): void {
    // 在线文档只负责展示和正文读取，不应隐式取得设备或系统权限。
    onlineDocumentSession.setPermissionCheckHandler(() => false);
    onlineDocumentSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
      callback(false);
    });
    onlineDocumentSession.setDevicePermissionHandler(() => false);
  }
}

export const onlineDocumentSessionService = new OnlineDocumentSessionService();

function looksLikeLoginPage(title: string, text: string): boolean {
  const sample = `${title}\n${text}`;
  return /登录|重新登录|账号登录|sign\s*in|log\s*in/i.test(sample);
}

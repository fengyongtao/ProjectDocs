export const ONLINE_DOCUMENT_WEBVIEW_PARTITION = 'persist:project-docs-online-docs';
export const ONLINE_DOCUMENT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

export type OnlineDocumentPlatformId = 'wecom' | 'wps';

export interface OnlineDocumentPlatformPolicy {
  id: OnlineDocumentPlatformId;
  label: string;
  documentHosts: ReadonlySet<string>;
  authenticationHosts: ReadonlySet<string>;
  cookieDomains: ReadonlySet<string>;
}

export type OnlineDocumentReloadAction =
  | { type: 'navigate'; url: string }
  | { type: 'reload' }
  | { type: 'noop' };

const ONLINE_DOCUMENT_PLATFORM_POLICIES: Readonly<Record<OnlineDocumentPlatformId, OnlineDocumentPlatformPolicy>> = {
  wecom: {
    id: 'wecom',
    label: '企业微信文档',
    documentHosts: new Set<string>(['doc.weixin.qq.com']),
    authenticationHosts: new Set<string>([
      'open.work.weixin.qq.com',
      'login.work.weixin.qq.com',
      'work.weixin.qq.com'
    ]),
    cookieDomains: new Set<string>(['weixin.qq.com'])
  },
  wps: {
    id: 'wps',
    label: 'WPS 在线文档',
    documentHosts: new Set<string>([
      'kdocs.cn',
      'www.kdocs.cn',
      'docs.wps.cn',
      'www.docs.wps.cn'
    ]),
    authenticationHosts: new Set<string>([
      'account.kdocs.cn',
      'account.wps.cn',
      'login.wps.cn',
      'passport.wps.cn'
    ]),
    cookieDomains: new Set<string>(['kdocs.cn', 'wps.cn'])
  }
};

export function getOnlineDocumentPlatformPolicy(
  platformId: OnlineDocumentPlatformId
): OnlineDocumentPlatformPolicy {
  return ONLINE_DOCUMENT_PLATFORM_POLICIES[platformId];
}

export function resolveOnlineDocumentPlatform(url: string): OnlineDocumentPlatformId | null {
  const hostname = parseHostname(url);
  if (!hostname) {
    return null;
  }

  for (const policy of Object.values(ONLINE_DOCUMENT_PLATFORM_POLICIES)) {
    if (policy.documentHosts.has(hostname) || policy.authenticationHosts.has(hostname)) {
      return policy.id;
    }
  }

  return null;
}

export function shouldUseOnlineDocumentNativeView(url: string): boolean {
  const platformId = resolveOnlineDocumentPlatform(url);
  const hostname = parseHostname(url);
  return Boolean(
    platformId
    && hostname
    && getOnlineDocumentPlatformPolicy(platformId).documentHosts.has(hostname)
  );
}

export const shouldUseOnlineDocumentWebview = shouldUseOnlineDocumentNativeView;

export function shouldOpenOnlineDocumentExternally(url: string): boolean {
  return shouldUseOnlineDocumentWebview(url);
}

export function shouldOpenOnlineDocumentAuthWindow(url: string): boolean {
  const platformId = resolveOnlineDocumentPlatform(url);
  const hostname = parseHostname(url);
  return Boolean(
    platformId
    && hostname
    && getOnlineDocumentPlatformPolicy(platformId).authenticationHosts.has(hostname)
  );
}

export function isAllowedOnlineDocumentAuthenticationNavigation(
  targetDocumentUrl: string,
  candidateUrl: string
): boolean {
  const targetPlatformId = resolveOnlineDocumentPlatform(targetDocumentUrl);
  const candidatePlatformId = resolveOnlineDocumentPlatform(candidateUrl);
  return Boolean(targetPlatformId && candidatePlatformId === targetPlatformId);
}

export function isAllowedOnlineDocumentReaderNavigation(
  registeredUrl: string | URL,
  candidateUrl: string | URL
): boolean {
  const registered = toHttpUrl(registeredUrl);
  const candidate = toHttpUrl(candidateUrl);
  if (!registered || !candidate) {
    return false;
  }

  if (
    registered.origin === candidate.origin
    && normalizeDocumentPath(registered.pathname) === normalizeDocumentPath(candidate.pathname)
  ) {
    return true;
  }

  const registeredPlatformId = resolveOnlineDocumentPlatform(registered.toString());
  const candidatePlatformId = resolveOnlineDocumentPlatform(candidate.toString());
  if (!registeredPlatformId || candidatePlatformId !== registeredPlatformId) {
    return false;
  }

  const policy = getOnlineDocumentPlatformPolicy(registeredPlatformId);
  if (!policy.documentHosts.has(registered.hostname) || !policy.documentHosts.has(candidate.hostname)) {
    return false;
  }

  return getOnlineDocumentIdentity(registeredPlatformId, registered)
    === getOnlineDocumentIdentity(candidatePlatformId, candidate);
}

export function isOnlineDocumentLoginUrl(url: string): boolean {
  return shouldOpenOnlineDocumentAuthWindow(url)
    || /(?:login|signin|sign-in|auth|passport|oauth)/i.test(url);
}

export function resolveOnlineDocumentReloadAction(
  currentUrl: string,
  documentUrl: string | null | undefined
): OnlineDocumentReloadAction {
  const normalizedCurrentUrl = currentUrl.trim();
  const normalizedDocumentUrl = documentUrl?.trim();

  if (normalizedDocumentUrl && normalizedCurrentUrl !== normalizedDocumentUrl) {
    return { type: 'navigate', url: normalizedDocumentUrl };
  }

  if (normalizedCurrentUrl || normalizedDocumentUrl) {
    return { type: 'reload' };
  }

  return { type: 'noop' };
}

function getOnlineDocumentIdentity(platformId: OnlineDocumentPlatformId, url: URL): string {
  const normalizedPath = normalizeDocumentPath(url.pathname);
  if (platformId === 'wecom') {
    const smartPageMatch = normalizedPath.match(/^\/smartpage\/([^/]+)/i);
    return smartPageMatch ? `smartpage:${smartPageMatch[1]}` : normalizedPath;
  }

  const shareMatch = normalizedPath.match(/^\/(?:l|s)\/([^/]+)/i);
  return shareMatch ? `share:${shareMatch[1]}` : normalizedPath;
}

function normalizeDocumentPath(pathname: string): string {
  if (pathname.length > 1 && pathname.endsWith('/')) {
    return pathname.slice(0, -1);
  }
  return pathname;
}

function parseHostname(url: string): string | null {
  const parsed = toHttpUrl(url);
  return parsed?.hostname.toLowerCase() ?? null;
}

function toHttpUrl(value: string | URL): URL | null {
  try {
    const parsed = value instanceof URL ? value : new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed : null;
  } catch {
    return null;
  }
}

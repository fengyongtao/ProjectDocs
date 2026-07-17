export const ONLINE_DOCUMENT_WEBVIEW_PARTITION = 'persist:project-docs-online-docs';
export const ONLINE_DOCUMENT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

export type OnlineDocumentReloadAction =
  | { type: 'navigate'; url: string }
  | { type: 'reload' }
  | { type: 'noop' };

const NATIVE_VIEW_ONLINE_DOCUMENT_HOSTS = new Set<string>([
  'doc.weixin.qq.com',
  'kdocs.cn',
  'www.kdocs.cn',
  'docs.wps.cn',
  'www.docs.wps.cn'
]);
const AUTH_WINDOW_HOSTS = new Set<string>([
  'open.work.weixin.qq.com',
  'login.work.weixin.qq.com',
  'work.weixin.qq.com'
]);

export function shouldUseOnlineDocumentNativeView(url: string): boolean {
  try {
    const hostname = new URL(url).hostname.toLocaleLowerCase();
    return NATIVE_VIEW_ONLINE_DOCUMENT_HOSTS.has(hostname);
  } catch {
    return false;
  }
}

export const shouldUseOnlineDocumentWebview = shouldUseOnlineDocumentNativeView;

export function shouldOpenOnlineDocumentExternally(url: string): boolean {
  return shouldUseOnlineDocumentWebview(url);
}

export function shouldOpenOnlineDocumentAuthWindow(url: string): boolean {
  try {
    const hostname = new URL(url).hostname.toLocaleLowerCase();
    return AUTH_WINDOW_HOSTS.has(hostname);
  } catch {
    return false;
  }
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

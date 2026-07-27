import { describe, expect, test } from 'vitest';
import {
  ONLINE_DOCUMENT_USER_AGENT,
  ONLINE_DOCUMENT_WEBVIEW_PARTITION,
  isAllowedOnlineDocumentAuthenticationNavigation,
  isAllowedOnlineDocumentReaderNavigation,
  isOnlineDocumentLoginUrl,
  resolveOnlineDocumentReloadAction,
  resolveOnlineDocumentPlatform,
  shouldOpenOnlineDocumentAuthWindow,
  shouldUseOnlineDocumentNativeView
} from '../src/shared/onlinePreview';

describe('online document preview routing', () => {
  test('uses a persistent partition for authenticated online documents', () => {
    expect(ONLINE_DOCUMENT_WEBVIEW_PARTITION).toBe('persist:project-docs-online-docs');
  });

  test('uses a browser user agent for online document authentication', () => {
    expect(ONLINE_DOCUMENT_USER_AGENT).toContain('Chrome/');
    expect(ONLINE_DOCUMENT_USER_AGENT).not.toContain('Electron');
  });

  test('routes authenticated online office documents to the native embedded view', () => {
    expect(shouldUseOnlineDocumentNativeView('https://doc.weixin.qq.com/smartpage/a1_test')).toBe(true);
    expect(shouldUseOnlineDocumentNativeView('https://www.kdocs.cn/l/chtYPBybr5N2')).toBe(true);
    expect(shouldUseOnlineDocumentNativeView('https://kdocs.cn/l/chtYPBybr5N2')).toBe(true);
    expect(shouldUseOnlineDocumentNativeView('https://example.com/spec')).toBe(false);
  });

  test('routes enterprise WeChat authentication popups through an auth helper window', () => {
    expect(shouldOpenOnlineDocumentAuthWindow('https://open.work.weixin.qq.com/wwopen/sso/qrConnect')).toBe(true);
    expect(shouldOpenOnlineDocumentAuthWindow('https://login.work.weixin.qq.com/wwlogin/sso/qrConnect')).toBe(true);
    expect(shouldOpenOnlineDocumentAuthWindow('https://work.weixin.qq.com/wework_admin/login')).toBe(true);
    expect(shouldOpenOnlineDocumentAuthWindow('https://doc.weixin.qq.com/smartpage/a1_test')).toBe(false);
    expect(shouldOpenOnlineDocumentAuthWindow('https://example.com/auth')).toBe(false);
  });

  test('recognizes WPS authentication hosts observed in the persisted document session', () => {
    expect(resolveOnlineDocumentPlatform('https://account.kdocs.cn/login')).toBe('wps');
    expect(resolveOnlineDocumentPlatform('https://account.wps.cn/auth')).toBe('wps');
    expect(shouldOpenOnlineDocumentAuthWindow('https://account.kdocs.cn/login')).toBe(true);
    expect(shouldOpenOnlineDocumentAuthWindow('https://account.wps.cn/auth')).toBe(true);
    expect(isOnlineDocumentLoginUrl('https://account.wps.cn/auth')).toBe(true);
  });

  test('limits authentication navigation to the target document platform', () => {
    const targetUrl = 'https://doc.weixin.qq.com/smartpage/a1_test';
    expect(
      isAllowedOnlineDocumentAuthenticationNavigation(
        targetUrl,
        'https://login.work.weixin.qq.com/wwlogin/sso/qrConnect'
      )
    ).toBe(true);
    expect(
      isAllowedOnlineDocumentAuthenticationNavigation(
        targetUrl,
        'https://doc.weixin.qq.com/smartpage/a1_test'
      )
    ).toBe(true);
    expect(
      isAllowedOnlineDocumentAuthenticationNavigation(
        targetUrl,
        'https://account.wps.cn/login'
      )
    ).toBe(false);
    expect(
      isAllowedOnlineDocumentAuthenticationNavigation(
        targetUrl,
        'https://example.com/callback'
      )
    ).toBe(false);
  });

  test('allows normalized same-document redirects without allowing another document', () => {
    expect(
      isAllowedOnlineDocumentReaderNavigation(
        'https://www.kdocs.cn/l/chtYPBybr5N2?from=share',
        'https://kdocs.cn/l/chtYPBybr5N2?from=desktop'
      )
    ).toBe(true);
    expect(
      isAllowedOnlineDocumentReaderNavigation(
        'https://doc.weixin.qq.com/smartpage/a1_test?source=share',
        'https://doc.weixin.qq.com/smartpage/a1_test/'
      )
    ).toBe(true);
    expect(
      isAllowedOnlineDocumentReaderNavigation(
        'https://www.kdocs.cn/l/chtYPBybr5N2',
        'https://www.kdocs.cn/l/another-document'
      )
    ).toBe(false);
    expect(
      isAllowedOnlineDocumentReaderNavigation(
        'https://www.kdocs.cn/l/chtYPBybr5N2',
        'https://example.com/l/chtYPBybr5N2'
      )
    ).toBe(false);
  });

  test('returns the main webview to the original document after authentication', () => {
    expect(
      resolveOnlineDocumentReloadAction(
        'https://open.work.weixin.qq.com/wwopen/sso/qrConnect',
        'https://doc.weixin.qq.com/smartpage/a1_test'
      )
    ).toEqual({ type: 'navigate', url: 'https://doc.weixin.qq.com/smartpage/a1_test' });
    expect(
      resolveOnlineDocumentReloadAction(
        'https://doc.weixin.qq.com/smartpage/a1_test',
        'https://doc.weixin.qq.com/smartpage/a1_test'
      )
    ).toEqual({ type: 'reload' });
    expect(resolveOnlineDocumentReloadAction('', null)).toEqual({ type: 'noop' });
  });
});

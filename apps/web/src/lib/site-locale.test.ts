import { describe, expect, it } from 'vite-plus/test';
import { DOC_PAGE_PATHS, getPrivacyUrl, localeFromPath, toLocalePath } from './site-locale.ts';

describe('site-locale helpers', () => {
  it('detects zh-cn only on /zh-cn prefix', () => {
    expect(localeFromPath('/')).toBe('en');
    expect(localeFromPath('/how-it-works')).toBe('en');
    expect(localeFromPath('/zh-cn-foo')).toBe('en');
    expect(localeFromPath('/zh-cn')).toBe('zh-cn');
    expect(localeFromPath('/zh-cn/how-it-works')).toBe('zh-cn');
  });

  it('maps doc page paths and privacy URLs for both locales', () => {
    expect(DOC_PAGE_PATHS).toEqual(['/how-it-works', '/guidelines', '/agents', '/terms']);
    expect(toLocalePath('/agents', 'en')).toBe('/agents');
    expect(toLocalePath('/agents', 'zh-cn')).toBe('/zh-cn/agents');
    expect(getPrivacyUrl('en')).toBe('https://judexlabs.com/privacy/docket');
    expect(getPrivacyUrl('zh-cn')).toBe('https://judexlabs.com/zh-cn/privacy/docket');
  });
});

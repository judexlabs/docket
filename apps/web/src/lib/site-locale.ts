export type SiteLocale = 'en' | 'zh-cn';

export type DocPagePath = '/how-it-works' | '/guidelines' | '/agents' | '/terms';

export const DOC_PAGE_PATHS: readonly DocPagePath[] = [
  '/how-it-works',
  '/guidelines',
  '/agents',
  '/terms',
];

export function localeFromPath(pathname: string): SiteLocale {
  if (pathname === '/zh-cn' || pathname.startsWith('/zh-cn/')) {
    return 'zh-cn';
  }

  return 'en';
}

export function toLocalePath(enPath: DocPagePath, locale: SiteLocale): string {
  return locale === 'zh-cn' ? `/zh-cn${enPath}` : enPath;
}

export function getPrivacyUrl(locale: SiteLocale): string {
  return locale === 'zh-cn'
    ? 'https://judexlabs.com/zh-cn/privacy/docket'
    : 'https://judexlabs.com/privacy/docket';
}

import { getDocPageContent } from '@/content/pages/index.ts';
import { type DocPagePath, type SiteLocale, toLocalePath } from './site-locale.ts';

const SITE_ORIGIN = 'https://docket.judexlabs.com';

export function buildDocHead(path: DocPagePath, locale: SiteLocale) {
  const content = getDocPageContent(path, locale);
  const canonicalUrl = `${SITE_ORIGIN}${toLocalePath(path, locale)}`;
  const enUrl = `${SITE_ORIGIN}${toLocalePath(path, 'en')}`;
  const zhUrl = `${SITE_ORIGIN}${toLocalePath(path, 'zh-cn')}`;

  return {
    meta: [
      { title: content.metaTitle },
      { name: 'description', content: content.metaDescription },
      { property: 'og:title', content: content.metaTitle },
      { property: 'og:description', content: content.metaDescription },
      { property: 'og:type', content: 'article' },
      { property: 'og:url', content: canonicalUrl },
    ],
    links: [
      { rel: 'canonical', href: canonicalUrl },
      { rel: 'alternate', hrefLang: 'en', href: enUrl },
      { rel: 'alternate', hrefLang: 'zh-CN', href: zhUrl },
      { rel: 'alternate', hrefLang: 'x-default', href: enUrl },
    ],
  };
}

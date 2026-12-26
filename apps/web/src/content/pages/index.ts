import type { DocPagePath, SiteLocale } from '@/lib/site-locale.ts';
import { AGENTS_EN } from './agents.en.ts';
import { AGENTS_ZH } from './agents.zh-cn.ts';
import { GUIDELINES_EN } from './guidelines.en.ts';
import { GUIDELINES_ZH } from './guidelines.zh-cn.ts';
import { HOW_IT_WORKS_EN } from './how-it-works.en.ts';
import { HOW_IT_WORKS_ZH } from './how-it-works.zh-cn.ts';
import { TERMS_EN } from './terms.en.ts';
import { TERMS_ZH } from './terms.zh-cn.ts';
import type { PageContent } from './types.ts';

const PAGE_CONTENT_MAP: Readonly<Record<DocPagePath, Readonly<Record<SiteLocale, PageContent>>>> = {
  '/how-it-works': {
    en: HOW_IT_WORKS_EN,
    'zh-cn': HOW_IT_WORKS_ZH,
  },
  '/guidelines': {
    en: GUIDELINES_EN,
    'zh-cn': GUIDELINES_ZH,
  },
  '/agents': {
    en: AGENTS_EN,
    'zh-cn': AGENTS_ZH,
  },
  '/terms': {
    en: TERMS_EN,
    'zh-cn': TERMS_ZH,
  },
};

export function getDocPageContent(path: DocPagePath, locale: SiteLocale): PageContent {
  return PAGE_CONTENT_MAP[path][locale];
}

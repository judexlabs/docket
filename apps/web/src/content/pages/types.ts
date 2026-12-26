import type { DocPagePath, SiteLocale } from '@/lib/site-locale.ts';

export interface DocPageCodeBlock {
  readonly lang: string;
  readonly text: string;
}

export interface DocPageSection {
  readonly id: string;
  readonly heading: string;
  readonly paragraphs?: readonly string[];
  readonly items?: readonly string[];
  readonly code?: DocPageCodeBlock;
}

export interface PageContent {
  readonly path: DocPagePath;
  readonly locale: SiteLocale;
  readonly metaTitle: string;
  readonly metaDescription: string;
  readonly title: string;
  readonly lead: string;
  readonly updated?: string;
  readonly sections: readonly DocPageSection[];
}

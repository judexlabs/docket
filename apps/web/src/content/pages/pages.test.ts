import { describe, expect, it } from 'vite-plus/test';
import { DOC_PAGE_PATHS } from '@/lib/site-locale.ts';
import { getDocPageContent } from './index.ts';

describe('bilingual doc and legal page content', () => {
  it('keeps identical section IDs, order, and byte-identical code blocks between en and zh-cn', () => {
    for (const pagePath of DOC_PAGE_PATHS) {
      const en = getDocPageContent(pagePath, 'en');
      const zh = getDocPageContent(pagePath, 'zh-cn');

      expect(en.path).toBe(pagePath);
      expect(zh.path).toBe(pagePath);
      expect(en.metaTitle.trim().length).toBeGreaterThan(0);
      expect(zh.metaTitle.trim().length).toBeGreaterThan(0);
      expect(en.metaDescription.trim().length).toBeGreaterThan(0);
      expect(zh.metaDescription.trim().length).toBeGreaterThan(0);
      expect(en.title.trim().length).toBeGreaterThan(0);
      expect(zh.title.trim().length).toBeGreaterThan(0);
      expect(en.lead.trim().length).toBeGreaterThan(0);
      expect(zh.lead.trim().length).toBeGreaterThan(0);

      expect(zh.sections.map((section) => section.id)).toEqual(
        en.sections.map((section) => section.id),
      );

      for (let index = 0; index < en.sections.length; index += 1) {
        const enSection = en.sections[index];
        const zhSection = zh.sections[index];

        if (!enSection || !zhSection) {
          throw new Error(`Missing section at index ${String(index)} for ${pagePath}`);
        }

        expect(enSection.heading.trim().length).toBeGreaterThan(0);
        expect(zhSection.heading.trim().length).toBeGreaterThan(0);

        for (const text of [
          ...(enSection.paragraphs ?? []),
          ...(enSection.items ?? []),
          ...(zhSection.paragraphs ?? []),
          ...(zhSection.items ?? []),
        ]) {
          expect(text.trim().length).toBeGreaterThan(0);
        }

        expect(zhSection.code).toEqual(enSection.code);
      }
    }
  });

  it('includes the controlling-English notice in the Chinese terms page', () => {
    const termsZh = getDocPageContent('/terms', 'zh-cn');

    expect(termsZh.lead).toContain('英文版 /terms');
  });
});

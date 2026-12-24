import { describe, expect, it } from 'vite-plus/test';
import { matchExhibitExcerpt } from './excerpt-match.ts';

describe('matchExhibitExcerpt', () => {
  it('returns EXACT with score 1.0 for direct normalized substring match', () => {
    const fetched =
      'Intro text. Teams spend 4+ hours every Monday manually matching PDF vendor invoices against bank CSV exports. Footer text.';

    const submitted =
      'Teams spend 4+ hours every Monday manually matching PDF vendor invoices against bank CSV exports.';

    const result = matchExhibitExcerpt(submitted, fetched);

    expect(result.status).toBe('EXACT');
    expect(result.score).toBe(1);
    expect(result.matchedPreview).toContain('Teams spend 4+ hours every Monday');
    expect(result.matchedPreview.length).toBeLessThanOrEqual(600);
  });

  it('normalizes invisible chars, HTML comments, NFKC, curly quotes, dashes, case, and whitespace', () => {
    const fetched =
      '“Ｆｉｎｔｅｃｈ” teams — across\u200b regions\n  spend 4+ hours   every Monday reconciling PDFs.';

    const submitted =
      '"fintech" teams <!-- ignore --> - across regions spend 4+ hours every monday reconciling pdfs.';

    const result = matchExhibitExcerpt(submitted, fetched);

    expect(result.status).toBe('EXACT');
    expect(result.score).toBe(1);
    expect(result.matchedPreview).not.toContain('\u200b');
  });

  it('handles CJK exact substring and partial token overlap cleanly', () => {
    const fetched =
      '系统说明：独立顾问每周一都要花费四个小时手动核对多币种供应商发票以及银行导出的对账单，因为现有工具无法处理汇率舍入差异。';

    const exact = matchExhibitExcerpt('手动核对多币种供应商发票', fetched);

    expect(exact.status).toBe('EXACT');
    expect(exact.score).toBe(1);

    const partial = matchExhibitExcerpt(
      '每周一都要花费四个小时手动核对多币种供应商发票和银行对账单',
      fetched,
    );

    expect(partial.status).toBe('PARTIAL');
    expect(partial.score).toBeGreaterThanOrEqual(0.72);
    expect(partial.score).toBeLessThan(1);

    const shortCjk = matchExhibitExcerpt('多币种差异', fetched);

    expect(shortCjk.status).toBe('MISMATCH');
  });

  it('returns PARTIAL for minor ellipsis within sliding window when >= 4 tokens and score >= 0.72', () => {
    const fetched =
      'Customers repeatedly report spending four hours every Monday morning manually matching PDF vendor invoices against bank CSV ledger exports during close.';

    const submitted =
      'Customers report spending four hours every Monday matching PDF vendor invoices against bank CSV exports';

    const result = matchExhibitExcerpt(submitted, fetched);

    expect(result.status).toBe('PARTIAL');
    expect(result.score).toBeGreaterThanOrEqual(0.72);
    expect(result.score).toBeLessThan(1);
    expect(result.matchedPreview).toContain('four hours every Monday');
  });

  it('only accepts EXACT for short excerpts under 12 chars or under 4 tokens', () => {
    const fetched = 'Users pay twenty dollars per month for automated reconciliation tools.';

    expect(matchExhibitExcerpt('pay twenty', fetched).status).toBe('EXACT');
    expect(matchExhibitExcerpt('pay twenty dollars', fetched).status).toBe('EXACT');

    const nonExactFewTokens = matchExhibitExcerpt('pay thirty dollars', fetched);

    expect(nonExactFewTokens.status).toBe('MISMATCH');

    const nonExactShortChars = matchExhibitExcerpt('a b c d e', 'a b x c d e f');

    expect(nonExactShortChars.status).toBe('MISMATCH');
  });

  it('returns MISMATCH for fabricated excerpts and keeps score below PARTIAL threshold', () => {
    const fetched =
      'This repository implements a lightweight static site generator written in TypeScript with markdown plugins.';

    const submitted =
      'Enterprise buyers reported saving forty percent on cloud GPU inference clusters every quarter.';

    const result = matchExhibitExcerpt(submitted, fetched);

    expect(result.status).toBe('MISMATCH');
    expect(result.score).toBeLessThan(0.72);
    expect(result.matchedPreview.length).toBeGreaterThan(0);
    expect(result.matchedPreview.length).toBeLessThanOrEqual(600);
  });

  it('returns MISMATCH for scrambled word order that fails weighted overlap threshold', () => {
    const fetched = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi';
    const submitted = 'theta delta kappa alpha iota beta lambda gamma eta epsilon';

    const result = matchExhibitExcerpt(submitted, fetched);

    expect(result.status).toBe('MISMATCH');
    expect(result.score).toBeLessThan(0.72);
  });

  it('returns MISMATCH for empty excerpt or empty fetched text', () => {
    expect(matchExhibitExcerpt('', 'some fetched content')).toEqual({
      status: 'MISMATCH',
      score: 0,
      matchedPreview: 'some fetched content',
    });

    expect(matchExhibitExcerpt('valid excerpt text here', '')).toEqual({
      status: 'MISMATCH',
      score: 0,
      matchedPreview: '',
    });
  });

  it('caps matchedPreview at 600 chars centered around late match window', () => {
    const prefix = `${'filler context words '.repeat(50)}`;
    const needle = 'unique billing reconciliation pain point cited directly by finance teams';
    const suffix = `${' trailing footer words'.repeat(40)}`;
    const fetched = `${prefix}${needle}${suffix}`;

    const result = matchExhibitExcerpt(needle, fetched);

    expect(result.status).toBe('EXACT');
    expect(result.matchedPreview.length).toBeLessThanOrEqual(600);
    expect(result.matchedPreview).toContain('unique billing reconciliation pain point');
  });

  it('rejects partial match when fewer than 4 ordered tokens match even on 4-token excerpt', () => {
    const fetched = 'alpha beta extra gamma something completely unrelated delta';
    const submitted = 'alpha beta gamma omega';

    const result = matchExhibitExcerpt(submitted, fetched);

    expect(result.status).toBe('MISMATCH');
  });

  it('handles very long excerpts (> 160 tokens) without failing or exceeding preview cap', () => {
    const shared = Array.from({ length: 180 }, (_, idx) => `token${idx}`).join(' ');
    const fetched = `prefix ${shared} suffix`;
    const submitted = shared.replace('token50', 'changed50');

    const result = matchExhibitExcerpt(submitted, fetched);

    expect(result.status).toBe('PARTIAL');
    expect(result.score).toBeGreaterThanOrEqual(0.72);
    expect(result.matchedPreview.length).toBeLessThanOrEqual(600);
  });

  it('matches PARTIAL when all excerpt tokens sit in the final sliding window (lastStart)', () => {
    const submitted = 'alpha beta gamma delta';
    const fetched = 'x1 x2 x3 x4 alpha beta mid gamma delta';

    const result = matchExhibitExcerpt(submitted, fetched);

    expect(result.status).toBe('PARTIAL');
    expect(result.score).toBeGreaterThanOrEqual(0.72);
    expect(result.score).toBeLessThan(1);
    expect(result.matchedPreview).toContain('alpha beta mid gamma delta');
  });

  it('handles adversarial repeated scrambled vocabulary cleanly without matching', () => {
    const vocab = Array.from({ length: 120 }, (_, idx) => `term${idx}`);
    const submitted = vocab.join(' ');
    const reversedBlock = [...vocab].reverse().join(' ');
    const fetched = Array.from({ length: 40 }, () => reversedBlock).join(' ');

    const result = matchExhibitExcerpt(submitted, fetched);

    expect(result.status).toBe('MISMATCH');
    expect(result.score).toBeLessThan(0.72);
    expect(result.matchedPreview.length).toBeLessThanOrEqual(600);
  });
});

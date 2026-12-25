import type { R2Bucket } from '@cloudflare/workers-types';
import { eq } from 'drizzle-orm';
import { createDb } from '../../db/index.ts';
import { cases } from '../../db/schema.ts';
import type { DocketEnv } from '../env.ts';
import { escapeXml } from './discovery.ts';

export interface OgCaseInput {
  slug: string;
  title: string;
  oneLiner: string;
  category: string;
  lifecycleState: string;
  qualityTier: string;
  scoreComposite: number;
  scoreRisk: number;
  verifiedExhibitCount: number;
}

export interface OgImageOptions {
  loadFonts?: (bucket: R2Bucket | undefined) => Promise<Uint8Array[]>;
  renderPng?: (svg: string, fontBuffers: Uint8Array[]) => Promise<Uint8Array>;
}

const OG_FONT_KEYS = [
  'assets/fonts/Inter-Regular.ttf',
  'assets/fonts/Inter-Bold.ttf',
  'assets/fonts/JetBrainsMono-Regular.ttf',
  'assets/fonts/NotoSansSC-Regular.ttf',
] as const;

const SAFE_SLUG_RE = /^[a-z0-9-]+$/;

const MAX_SLUG_LENGTH = 200;

const PNG_CACHE_CONTROL = 'public, s-maxage=3600';

const SVG_FALLBACK_CACHE_CONTROL = 'public, s-maxage=300';

const DEFAULT_STAMP_COLOR = { bg: '#eceae4', border: '#50535e', ink: '#50535e' };

const STAMP_COLORS: Record<string, { bg: string; border: string; ink: string }> = {
  DISMISSED: { bg: '#fae8e6', border: '#b92d20', ink: '#b92d20' },
  VIABLE: { bg: '#e6f3ec', border: '#126b41', ink: '#126b41' },
  PRECEDENT: { bg: '#e6f3ec', border: '#126b41', ink: '#126b41' },
  CHALLENGED: { bg: '#f8efe0', border: '#8a4f00', ink: '#8a4f00' },
  EXAMINING: DEFAULT_STAMP_COLOR,
  FILED: DEFAULT_STAMP_COLOR,
};

let cachedFonts: Uint8Array<ArrayBuffer>[] | null = null;

let fontsLoadPromise: Promise<Uint8Array<ArrayBuffer>[]> | null = null;

let resvgInitPromise: Promise<typeof import('@resvg/resvg-wasm')> | null = null;

export function resetOgCaches() {
  cachedFonts = null;

  fontsLoadPromise = null;
}

function charDisplayWidth(ch: string) {
  const code = ch.codePointAt(0) ?? 0;

  if (
    (code >= 0x2e80 && code <= 0x9fff) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe30 && code <= 0xfe6f) ||
    (code >= 0xff00 && code <= 0xffef) ||
    (code >= 0xac00 && code <= 0xd7af)
  ) {
    return 1.02;
  }

  if (ch === ' ') {
    return 0.3;
  }

  if (code >= 0x41 && code <= 0x5a) {
    return 0.68;
  }

  return 0.56;
}

function measureDisplayWidth(value: string) {
  let width = 0;

  for (const ch of value) {
    width += charDisplayWidth(ch);
  }

  return width;
}

function wrapTextLines(input: string, maxUnits: number, maxLines: number) {
  const normalized = input.replace(/\s+/g, ' ').trim();

  if (normalized.length === 0) {
    return [''];
  }

  const lines: string[] = [];

  let current = '';

  let currentUnits = 0;

  let truncated = false;

  for (const ch of normalized) {
    const unit = charDisplayWidth(ch);

    if (currentUnits + unit > maxUnits && current.length > 0) {
      if (lines.length === maxLines - 1) {
        truncated = true;

        break;
      }

      const lastSpace = current.lastIndexOf(' ');

      if (lastSpace > current.length * 0.45) {
        lines.push(current.slice(0, lastSpace).trimEnd());

        current = current.slice(lastSpace + 1).trimStart() + ch;

        currentUnits = measureDisplayWidth(current);
      } else {
        lines.push(current.trimEnd());

        current = ch === ' ' ? '' : ch;

        currentUnits = ch === ' ' ? 0 : unit;
      }
    } else {
      current += ch;

      currentUnits += unit;
    }
  }

  if (current.trim().length > 0 || lines.length === 0) {
    let tail = current.trimEnd();

    if (truncated) {
      tail = tail.length > 1 ? `${tail.slice(0, -1).trimEnd()}…` : '…';
    }

    lines.push(tail);
  }

  return lines.slice(0, maxLines);
}

/**
 * Renders a 1200x630 XML-escaped SVG summary card for a public Docket case.
 */
export function renderCaseOgSvg(dossier: OgCaseInput) {
  const stamp = STAMP_COLORS[dossier.lifecycleState] ?? DEFAULT_STAMP_COLOR;

  const stampLabel = escapeXml(dossier.lifecycleState);

  const stampWidth = Math.max(132, dossier.lifecycleState.length * 14 + 44);

  const categoryLabel = escapeXml(dossier.category);

  const tierLabel = escapeXml(dossier.qualityTier.replaceAll('_', ' '));

  const titleLines = wrapTextLines(dossier.title, 20, 3);

  const titleStartY = titleLines.length === 1 ? 236 : titleLines.length === 2 ? 218 : 204;

  const titleSvg = titleLines
    .map(
      (line, index) =>
        `  <text x="72" y="${titleStartY + index * 64}" font-family="Inter, Noto Sans SC, sans-serif" font-size="48" font-weight="700" fill="#14151a" letter-spacing="-0.8">${escapeXml(line)}</text>`,
    )
    .join('\n');

  const descStartY = titleStartY + titleLines.length * 64 + 16;

  const descLines = wrapTextLines(dossier.oneLiner, 40, 2);

  const descSvg = descLines
    .map(
      (line, index) =>
        `  <text x="72" y="${descStartY + index * 34}" font-family="Inter, Noto Sans SC, sans-serif" font-size="24" font-weight="400" fill="#50535e">${escapeXml(line)}</text>`,
    )
    .join('\n');

  const composite = escapeXml(`${Math.round(dossier.scoreComposite)}/100`);

  const risk = escapeXml(`${Math.round(dossier.scoreRisk)}/100`);

  const verifiedCount = escapeXml(String(dossier.verifiedExhibitCount));

  const safeSlugText = escapeXml(`/cases/${dossier.slug}`);

  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">',
    '  <rect width="1200" height="630" fill="#faf9f6"/>',
    '  <rect x="0" y="0" width="1200" height="8" fill="#b92d20"/>',
    '  <rect x="28" y="28" width="1144" height="574" rx="12" fill="none" stroke="#dcd8ce" stroke-width="2"/>',
    '  <rect x="72" y="76" width="10" height="28" rx="2" fill="#b92d20"/>',
    '  <rect x="86" y="76" width="10" height="28" rx="2" fill="#14151a"/>',
    '  <text x="112" y="99" font-family="JetBrains Mono, Noto Sans SC, monospace" font-size="22" font-weight="700" fill="#14151a" letter-spacing="2">DOCKET</text>',
    `  <text x="242" y="98" font-family="JetBrains Mono, Noto Sans SC, monospace" font-size="16" fill="#50535e">${categoryLabel} · ${tierLabel}</text>`,
    `  <rect x="${1128 - stampWidth}" y="68" width="${stampWidth}" height="44" rx="6" fill="${stamp.bg}" stroke="${stamp.border}" stroke-width="2"/>`,
    `  <text x="${1128 - stampWidth / 2}" y="97" text-anchor="middle" font-family="JetBrains Mono, Noto Sans SC, monospace" font-size="18" font-weight="700" fill="${stamp.ink}" letter-spacing="1">${stampLabel}</text>`,
    '  <line x1="72" y1="136" x2="1128" y2="136" stroke="#dcd8ce" stroke-width="1.5"/>',
    titleSvg,
    descSvg,
    '  <rect x="72" y="456" width="332" height="96" rx="8" fill="#f3f1ec" stroke="#dcd8ce" stroke-width="1.5"/>',
    '  <text x="96" y="490" font-family="JetBrains Mono, Noto Sans SC, monospace" font-size="14" font-weight="600" fill="#50535e" letter-spacing="1.2">COMPOSITE SCORE</text>',
    `  <text x="96" y="532" font-family="JetBrains Mono, Noto Sans SC, monospace" font-size="36" font-weight="700" fill="#14151a">${composite}</text>`,
    '  <rect x="434" y="456" width="332" height="96" rx="8" fill="#f3f1ec" stroke="#dcd8ce" stroke-width="1.5"/>',
    '  <text x="458" y="490" font-family="JetBrains Mono, Noto Sans SC, monospace" font-size="14" font-weight="600" fill="#50535e" letter-spacing="1.2">SURVIVAL RISK</text>',
    `  <text x="458" y="532" font-family="JetBrains Mono, Noto Sans SC, monospace" font-size="36" font-weight="700" fill="#b92d20">${risk}</text>`,
    '  <rect x="796" y="456" width="332" height="96" rx="8" fill="#f3f1ec" stroke="#dcd8ce" stroke-width="1.5"/>',
    '  <text x="820" y="490" font-family="JetBrains Mono, Noto Sans SC, monospace" font-size="14" font-weight="600" fill="#50535e" letter-spacing="1.2">VERIFIED EXHIBITS</text>',
    `  <text x="820" y="532" font-family="JetBrains Mono, Noto Sans SC, monospace" font-size="36" font-weight="700" fill="#126b41">${verifiedCount}</text>`,
    `  <text x="72" y="582" font-family="JetBrains Mono, Noto Sans SC, monospace" font-size="14" fill="#50535e">docket.judexlabs.com${safeSlugText}</text>`,
    '  <text x="1128" y="582" text-anchor="end" font-family="JetBrains Mono, Noto Sans SC, monospace" font-size="14" fill="#50535e">CC BY-SA 4.0</text>',
    '</svg>',
  ].join('\n');
}

async function loadFontsFromR2(bucket: R2Bucket | undefined) {
  if (!bucket) {
    return [] as Uint8Array<ArrayBuffer>[];
  }

  if (cachedFonts !== null) {
    return cachedFonts;
  }

  if (fontsLoadPromise !== null) {
    return fontsLoadPromise;
  }

  const pending: Promise<Uint8Array<ArrayBuffer>[]> = Promise.all(
    OG_FONT_KEYS.map(async (key) => {
      const object = await bucket.get(key);

      if (!object) {
        return null;
      }

      const buffer = await object.arrayBuffer();

      return new Uint8Array(buffer);
    }),
  )
    .then((results) => {
      const loaded: Uint8Array<ArrayBuffer>[] = [];

      for (const buf of results) {
        if (buf !== null && buf.byteLength > 0) {
          loaded.push(buf);
        }
      }

      if (loaded.length === OG_FONT_KEYS.length) {
        cachedFonts = loaded;

        return loaded;
      }

      fontsLoadPromise = null;

      return [] as Uint8Array<ArrayBuffer>[];
    })
    .catch(() => {
      fontsLoadPromise = null;

      return [] as Uint8Array<ArrayBuffer>[];
    });

  fontsLoadPromise = pending;

  return pending;
}

async function initResvgOnce() {
  if (resvgInitPromise !== null) {
    return resvgInitPromise;
  }

  resvgInitPromise = (async () => {
    const resvgMod = await import('@resvg/resvg-wasm');

    const wasmImport = await import('@resvg/resvg-wasm/index_bg.wasm');

    await resvgMod.initWasm(wasmImport.default);

    return resvgMod;
  })().catch((error: unknown) => {
    resvgInitPromise = null;

    throw error;
  });

  return resvgInitPromise;
}

async function defaultRenderPng(svg: string, fontBuffers: Uint8Array[]) {
  const { Resvg } = await initResvgOnce();

  const resvg = new Resvg(svg, {
    background: '#faf9f6',
    fitTo: { mode: 'width', value: 1200 },
    font: {
      fontBuffers,
      defaultFontFamily: 'Inter',
      sansSerifFamily: 'Inter',
      monospaceFamily: 'JetBrains Mono',
    },
  });

  try {
    const rendered = resvg.render();

    try {
      return rendered.asPng();
    } finally {
      rendered.free();
    }
  } finally {
    resvg.free();
  }
}

function parseOgSlug(slugPng: string) {
  if (!slugPng.endsWith('.png')) {
    return null;
  }

  const slug = slugPng.slice(0, -4);

  if (slug.length === 0 || slug.length > MAX_SLUG_LENGTH || !SAFE_SLUG_RE.test(slug)) {
    return null;
  }

  return slug;
}

function notFoundResponse() {
  return new Response('Case not found.\n', {
    status: 404,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

function svgFallbackResponse(svg: string) {
  return new Response(svg, {
    status: 200,
    headers: {
      'content-type': 'image/svg+xml; charset=utf-8',
      'cache-control': SVG_FALLBACK_CACHE_CONTROL,
    },
  });
}

export async function handleOgImageRequest(slugPng: string, env: DocketEnv, opts?: OgImageOptions) {
  const slug = parseOgSlug(slugPng);

  if (!slug) {
    return notFoundResponse();
  }

  const db = createDb(env.DB);

  const [row] = await db
    .select({
      slug: cases.slug,
      title: cases.title,
      oneLiner: cases.oneLiner,
      category: cases.category,
      lifecycleState: cases.lifecycleState,
      qualityTier: cases.qualityTier,
      scoreComposite: cases.scoreComposite,
      scoreRisk: cases.scoreRisk,
      verifiedExhibitCount: cases.verifiedExhibitCount,
      hiddenAt: cases.hiddenAt,
      deletedAt: cases.deletedAt,
    })
    .from(cases)
    .where(eq(cases.slug, slug))
    .limit(1);

  if (!row || row.deletedAt !== null || row.hiddenAt !== null) {
    return notFoundResponse();
  }

  const svg = renderCaseOgSvg(row);

  const loadFonts = opts?.loadFonts ?? loadFontsFromR2;

  const fontBuffers = await loadFonts(env.EXHIBITS_BUCKET);

  if (fontBuffers.length === 0) {
    return svgFallbackResponse(svg);
  }

  const renderPng = opts?.renderPng ?? defaultRenderPng;

  try {
    const pngBytes = await renderPng(svg, fontBuffers);

    return new Response(pngBytes.slice(), {
      status: 200,
      headers: {
        'content-type': 'image/png',
        'cache-control': PNG_CACHE_CONTROL,
      },
    });
  } catch {
    return svgFallbackResponse(svg);
  }
}

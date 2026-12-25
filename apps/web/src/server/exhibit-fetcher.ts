import type { Fetcher, R2Bucket } from '@cloudflare/workers-types';
import {
  type ExcerptMatchStatus,
  type VerificationStatus,
  sha256Hex,
  validateExhibitUrl,
} from '@judexlabs/docket-protocol';
import { and, eq, gt } from 'drizzle-orm';
import type { DocketDb } from '../db/index.ts';
import { exhibitUrlCache } from '../db/schema.ts';
import { createCloudflareBrowserAdapter } from './browser-adapter.ts';
import { getUtcDateKey, tryConsumeDailyBudget } from './budgets.ts';
import { type DocketEnv, isFlagEnabled, parsePositiveInt } from './env.ts';
import {
  evaluateGrounding,
  fetchWithRedirectGuard,
  matchRank,
  putSnapshotIfConfigured,
  upsertUrlCache,
} from './grounding-cache.ts';
import { extractTextFromBody, readBoundedBody } from './html-snapshot.ts';
import { consumeRateLimit } from './rate-limit.ts';

const MIN_L1_TEXT_CHARS = 200;
const FETCH_TIMEOUT_MS = 8_000;
const MAX_EXCERPT_CHARS = 4_000;
const DEFAULT_MAX_DAILY_BROWSER_RUNS = 20;
const PER_USER_BROWSER_RUNS_PER_DAY = 2;
const MAX_CONCURRENT_BROWSER_RUNS = 2;
let activeBrowserRuns = 0;

export interface ExhibitBrowserAdapter {
  renderText(url: string, signal?: AbortSignal): Promise<string>;
}

export interface ExhibitVerificationResult {
  normalizedUrl: string;
  normalizedUrlHash: string;
  httpStatus: number | null;
  snapshotSha256: string;
  excerptText: string;
  verificationStatus: VerificationStatus;
  excerptMatchStatus: ExcerptMatchStatus;
  excerptMatchScore: number | null;
  fetchedPreview: string | null;
  verificationNote: string | null;
  fetchSource: 'fetch' | 'browser';
  r2SnapshotKey: string | null;
  source: 'cache' | 'fetch' | 'browser' | 'blocked' | 'error';
  degradedReason?: string;
}

interface VerifyExhibitDeps {
  db: DocketDb;
  bucket?: R2Bucket;
  browser?: unknown;
  env: DocketEnv;
  fetchFn?: typeof fetch;
  userId?: string;
  caseId?: string;
  exhibitId?: string;
  submittedExcerpt?: string;
  nowMs?: number;
}

function resolveBrowserAdapter(candidate: unknown) {
  if (!candidate || typeof candidate !== 'object') {
    return null;
  }

  if (typeof (candidate as { renderText?: unknown }).renderText === 'function') {
    return candidate as ExhibitBrowserAdapter;
  }

  if (typeof (candidate as { fetch?: unknown }).fetch === 'function') {
    return createCloudflareBrowserAdapter(candidate as Fetcher);
  }

  return null;
}

function toResult(value: ExhibitVerificationResult) {
  return value;
}

async function runBrowserWithGuards(targetUrl: string, deps: VerifyExhibitDeps, nowMs: number) {
  const browserBinding = deps.browser ?? deps.env.BROWSER;
  const browserAdapter = resolveBrowserAdapter(browserBinding);

  if (!isFlagEnabled(deps.env.ENABLE_BROWSER_RUN, false)) {
    return { ok: false as const };
  }

  if (browserBinding !== undefined && browserBinding !== null && !browserAdapter) {
    return { ok: false as const, degradedReason: 'BROWSER_ADAPTER_UNAVAILABLE' };
  }

  if (!browserAdapter) {
    return { ok: false as const };
  }

  if (activeBrowserRuns >= MAX_CONCURRENT_BROWSER_RUNS) {
    return { ok: false as const, degradedReason: 'BROWSER_CONCURRENCY_LIMIT' };
  }

  const userAllowed = deps.userId
    ? (
        await consumeRateLimit(deps.db, {
          userId: deps.userId,
          action: 'browser_run',
          limit: PER_USER_BROWSER_RUNS_PER_DAY,
          windowSeconds: 86_400,
          nowMs,
        })
      ).allowed
    : true;

  if (!userAllowed) {
    return {
      ok: false as const,
      degradedReason: 'User daily browser run limit reached; degraded to HTTP fetch.',
    };
  }

  const budget = await tryConsumeDailyBudget(
    deps.db,
    'browser_run',
    parsePositiveInt(deps.env.MAX_DAILY_BROWSER_RUNS, DEFAULT_MAX_DAILY_BROWSER_RUNS),
    getUtcDateKey(new Date(nowMs)),
  );

  if (!budget.allowed) {
    return {
      ok: false as const,
      degradedReason: 'Global daily browser run budget exhausted; degraded to HTTP fetch.',
    };
  }

  if (activeBrowserRuns >= MAX_CONCURRENT_BROWSER_RUNS) {
    return { ok: false as const, degradedReason: 'BROWSER_CONCURRENCY_LIMIT' };
  }

  activeBrowserRuns += 1;

  try {
    const rendered = await browserAdapter.renderText(
      targetUrl,
      AbortSignal.timeout(FETCH_TIMEOUT_MS),
    );

    return { ok: true as const, text: extractTextFromBody(rendered, 'text/plain') };
  } catch {
    return { ok: false as const, degradedReason: 'Browser run failed; degraded to HTTP fetch.' };
  } finally {
    activeBrowserRuns = Math.max(0, activeBrowserRuns - 1);
  }
}

async function handleCacheHit(
  cached: typeof exhibitUrlCache.$inferSelect,
  deps: VerifyExhibitDeps,
  nowMs: number,
) {
  const cachedFetchSource: 'fetch' | 'browser' =
    cached.fetchSource === 'browser' ? 'browser' : 'fetch';

  const cachedIsSuccess =
    cached.httpStatus !== null && cached.httpStatus >= 200 && cached.httpStatus < 300;

  if ((deps.submittedExcerpt?.trim().length ?? 0) === 0) {
    return toResult({
      normalizedUrl: cached.normalizedUrl,
      normalizedUrlHash: cached.normalizedUrlHash,
      httpStatus: cached.httpStatus,
      snapshotSha256: cached.snapshotSha256,
      excerptText: cached.excerptPreview,
      verificationStatus: cached.verificationStatus as VerificationStatus,
      excerptMatchStatus: 'UNCHECKED',
      excerptMatchScore: null,
      fetchedPreview: null,
      verificationNote:
        cachedIsSuccess || cached.httpStatus === null ? null : `HTTP_${cached.httpStatus}`,
      fetchSource: cachedFetchSource,
      r2SnapshotKey: null,
      source: 'cache',
    });
  }

  let grounding = evaluateGrounding({
    submittedExcerpt: deps.submittedExcerpt,
    fetchedText: cached.excerptPreview,
    httpStatus: cached.httpStatus,
    source: 'cache',
  });

  if (
    cachedIsSuccess &&
    grounding.excerptMatchStatus === 'MISMATCH' &&
    cachedFetchSource === 'fetch'
  ) {
    const browserOutcome = await runBrowserWithGuards(cached.normalizedUrl, deps, nowMs);

    if (browserOutcome.ok) {
      const browserGrounding = evaluateGrounding({
        submittedExcerpt: deps.submittedExcerpt,
        fetchedText: browserOutcome.text,
        httpStatus: cached.httpStatus,
        source: 'browser',
      });

      let chosenText = cached.excerptPreview;

      if (
        matchRank(browserGrounding.excerptMatchStatus) > matchRank(grounding.excerptMatchStatus) ||
        browserOutcome.text.length > cached.excerptPreview.length
      ) {
        chosenText = browserOutcome.text;

        grounding = browserGrounding;
      }

      const excerptText = chosenText.slice(0, MAX_EXCERPT_CHARS);

      const snapshotSha256 = await sha256Hex(excerptText);

      const r2SnapshotKey = await putSnapshotIfConfigured({
        bucket: deps.bucket,
        caseId: deps.caseId,
        exhibitId: deps.exhibitId,
        urlHash: cached.normalizedUrlHash,
        finalUrl: cached.normalizedUrl,
        httpStatus: cached.httpStatus,
        verificationStatus: grounding.verificationStatus,
        source: 'browser',
        snapshotSha256,
        excerptText,
        nowMs,
      });

      if (cached.httpStatus !== null) {
        await upsertUrlCache(deps.db, {
          urlHash: cached.normalizedUrlHash,
          normalizedUrl: cached.normalizedUrl,
          httpStatus: cached.httpStatus,
          snapshotSha256,
          fullText: chosenText,
          urlStatus: excerptText.length > 0 ? 'VERIFIED' : 'UNVERIFIED',
          fetchSource: 'browser',
          nowMs,
        });
      }

      return toResult({
        normalizedUrl: cached.normalizedUrl,
        normalizedUrlHash: cached.normalizedUrlHash,
        httpStatus: cached.httpStatus,
        snapshotSha256,
        excerptText,
        ...grounding,
        fetchSource: 'browser',
        r2SnapshotKey,
        source: 'browser',
      });
    }

    return toResult({
      normalizedUrl: cached.normalizedUrl,
      normalizedUrlHash: cached.normalizedUrlHash,
      httpStatus: cached.httpStatus,
      snapshotSha256: cached.snapshotSha256,
      excerptText: cached.excerptPreview,
      ...grounding,
      fetchSource: cachedFetchSource,
      r2SnapshotKey: null,
      source: 'cache',
      ...(browserOutcome.degradedReason ? { degradedReason: browserOutcome.degradedReason } : {}),
    });
  }

  return toResult({
    normalizedUrl: cached.normalizedUrl,
    normalizedUrlHash: cached.normalizedUrlHash,
    httpStatus: cached.httpStatus,
    snapshotSha256: cached.snapshotSha256,
    excerptText: cached.excerptPreview,
    ...grounding,
    fetchSource: cachedFetchSource,
    r2SnapshotKey: null,
    source: 'cache',
  });
}

export async function verifyExhibitUrl(url: string, deps: VerifyExhibitDeps) {
  const nowMs = deps.nowMs ?? Date.now();
  const checked = validateExhibitUrl(url);

  if (!checked.ok) {
    const trimmed = url.trim();

    return toResult({
      normalizedUrl: trimmed,
      normalizedUrlHash: await sha256Hex(trimmed),
      httpStatus: null,
      snapshotSha256: await sha256Hex(''),
      excerptText: '',
      verificationStatus: 'UNVERIFIED',
      excerptMatchStatus: 'UNCHECKED',
      excerptMatchScore: null,
      fetchedPreview: null,
      verificationNote: 'URL_BLOCKED',
      fetchSource: 'fetch',
      r2SnapshotKey: null,
      source: 'blocked',
      degradedReason: checked.reason,
    });
  }

  const [cached] = await deps.db
    .select()
    .from(exhibitUrlCache)
    .where(
      and(
        eq(exhibitUrlCache.normalizedUrlHash, checked.urlHash),
        gt(exhibitUrlCache.expiresAt, nowMs),
      ),
    )
    .limit(1);

  if (cached) {
    return handleCacheHit(cached, deps, nowMs);
  }

  const fetchFn = deps.fetchFn ?? fetch;
  let httpStatus: number | null = null;
  let finalUrl = checked.normalizedUrl;
  let extractedText = '';
  let source: 'fetch' | 'browser' | 'error' = 'fetch';
  let fetchSource: 'fetch' | 'browser' = 'fetch';
  let degradedReason: string | undefined;

  try {
    const fetched = await fetchWithRedirectGuard(checked.normalizedUrl, fetchFn);

    if (!fetched.ok) {
      return toResult({
        normalizedUrl: checked.normalizedUrl,
        normalizedUrlHash: checked.urlHash,
        httpStatus: null,
        snapshotSha256: await sha256Hex(''),
        excerptText: '',
        verificationStatus: 'UNVERIFIED',
        excerptMatchStatus: 'UNCHECKED',
        excerptMatchScore: null,
        fetchedPreview: null,
        verificationNote: fetched.source === 'blocked' ? 'URL_BLOCKED' : 'FETCH_ERROR',
        fetchSource: 'fetch',
        r2SnapshotKey: null,
        source: fetched.source,
        degradedReason: fetched.reason,
      });
    }

    httpStatus = fetched.response.status;

    finalUrl = fetched.finalUrl;

    const rawBody = await readBoundedBody(fetched.response);

    extractedText = extractTextFromBody(rawBody, fetched.response.headers.get('content-type'));
  } catch (error) {
    source = 'error';

    degradedReason = error instanceof Error ? error.message : 'Exhibit fetch failed.';
  }

  const isSuccessStatus = httpStatus !== null && httpStatus >= 200 && httpStatus < 300;

  let grounding = evaluateGrounding({
    submittedExcerpt: deps.submittedExcerpt,
    fetchedText: extractedText,
    httpStatus,
    source,
  });

  const shouldEscalateForShortBody = extractedText.length < MIN_L1_TEXT_CHARS;

  const shouldEscalateForMismatch = grounding.excerptMatchStatus === 'MISMATCH';

  if (
    source === 'fetch' &&
    isSuccessStatus &&
    (shouldEscalateForShortBody || shouldEscalateForMismatch)
  ) {
    const browserOutcome = await runBrowserWithGuards(finalUrl, deps, nowMs);

    if (browserOutcome.ok) {
      if (shouldEscalateForMismatch) {
        fetchSource = 'browser';
      }

      const browserGrounding = evaluateGrounding({
        submittedExcerpt: deps.submittedExcerpt,
        fetchedText: browserOutcome.text,
        httpStatus,
        source: 'browser',
      });

      if (
        matchRank(browserGrounding.excerptMatchStatus) > matchRank(grounding.excerptMatchStatus) ||
        browserOutcome.text.length > extractedText.length
      ) {
        extractedText = browserOutcome.text;

        grounding = browserGrounding;

        source = 'browser';

        fetchSource = 'browser';
      }
    } else if (browserOutcome.degradedReason) {
      degradedReason = browserOutcome.degradedReason;
    }
  }

  const excerptText = extractedText.slice(0, MAX_EXCERPT_CHARS);

  const snapshotSha256 = await sha256Hex(excerptText);

  const r2SnapshotKey = await putSnapshotIfConfigured({
    bucket: deps.bucket,
    caseId: deps.caseId,
    exhibitId: deps.exhibitId,
    urlHash: checked.urlHash,
    finalUrl,
    httpStatus,
    verificationStatus: grounding.verificationStatus,
    source,
    snapshotSha256,
    excerptText,
    nowMs,
  });

  if (
    (source === 'fetch' || source === 'browser') &&
    httpStatus !== null &&
    (isSuccessStatus || httpStatus === 404 || httpStatus === 410)
  ) {
    await upsertUrlCache(deps.db, {
      urlHash: checked.urlHash,
      normalizedUrl: checked.normalizedUrl,
      httpStatus,
      snapshotSha256,
      fullText: extractedText,
      urlStatus: isSuccessStatus && excerptText.length > 0 ? 'VERIFIED' : 'UNVERIFIED',
      fetchSource,
      nowMs,
    });
  }

  return toResult({
    normalizedUrl: checked.normalizedUrl,
    normalizedUrlHash: checked.urlHash,
    httpStatus,
    snapshotSha256,
    excerptText,
    ...grounding,
    fetchSource,
    r2SnapshotKey,
    source,
    ...(degradedReason ? { degradedReason } : {}),
  });
}

import type { R2Bucket } from '@cloudflare/workers-types';
import { type VerificationStatus, sha256Hex, validateExhibitUrl } from '@judexlabs/docket-protocol';
import { and, eq, gt } from 'drizzle-orm';
import type { DocketDb } from '../db/index.ts';
import { exhibitUrlCache } from '../db/schema.ts';
import { getUtcDateKey, tryConsumeDailyBudget } from './budgets.ts';
import { type DocketEnv, isFlagEnabled, parsePositiveInt } from './env.ts';
import {
  encodeBoundedSnapshotJson,
  extractReadableTextFromHtml,
  extractTextFromBody,
  readBoundedBody,
} from './html-snapshot.ts';
import { consumeRateLimit } from './rate-limit.ts';

const URL_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

const MIN_L1_TEXT_CHARS = 200;

const MAX_REDIRECTS = 3;

const FETCH_TIMEOUT_MS = 8_000;

const MAX_EXCERPT_CHARS = 4_000;

const DEFAULT_MAX_DAILY_BROWSER_RUNS = 20;

const PER_USER_BROWSER_RUNS_PER_DAY = 2;

const MAX_CONCURRENT_BROWSER_RUNS = 2;

let activeBrowserRuns = 0;

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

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
  r2SnapshotKey: string | null;
  source: 'cache' | 'fetch' | 'browser' | 'blocked' | 'error';
  degradedReason?: string;
}

function resolveBrowserAdapter(candidate: unknown) {
  if (!candidate || typeof candidate !== 'object') {
    return null;
  }

  const maybeRender = (candidate as { renderText?: unknown }).renderText;

  if (typeof maybeRender !== 'function') {
    return null;
  }

  return candidate as ExhibitBrowserAdapter;
}

async function fetchWithRedirectGuard(initialUrl: string, fetchFn: typeof fetch) {
  let currentUrl = initialUrl;

  let redirects = 0;

  while (true) {
    const response = await fetchFn(currentUrl, {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        accept: 'text/html,application/json,text/plain;q=0.9,*/*;q=0.1',
        'user-agent': 'DocketExhibitVerifier/1.0',
      },
    });

    if (!REDIRECT_STATUSES.has(response.status)) {
      return { ok: true as const, finalUrl: currentUrl, response };
    }

    const location = response.headers.get('location');

    if (!location) {
      return {
        ok: false as const,
        source: 'error' as const,
        reason: 'Redirect response missing Location header.',
      };
    }

    let resolvedHref: string;

    try {
      resolvedHref = new URL(location, currentUrl).href;
    } catch {
      return {
        ok: false as const,
        source: 'blocked' as const,
        reason: 'Redirect target is not a valid URL.',
      };
    }

    const checkedNext = validateExhibitUrl(resolvedHref);

    if (!checkedNext.ok) {
      return {
        ok: false as const,
        source: 'blocked' as const,
        reason: checkedNext.reason,
      };
    }

    redirects += 1;

    if (redirects > MAX_REDIRECTS) {
      return {
        ok: false as const,
        source: 'error' as const,
        reason: `Exceeded maximum of ${MAX_REDIRECTS} redirects.`,
      };
    }

    currentUrl = checkedNext.normalizedUrl;
  }
}

export async function verifyExhibitUrl(
  url: string,
  deps: {
    db: DocketDb;
    bucket?: R2Bucket;
    browser?: unknown;
    env: DocketEnv;
    fetchFn?: typeof fetch;
    userId?: string;
    caseId?: string;
    exhibitId?: string;
    nowMs?: number;
  },
) {
  const nowMs = deps.nowMs ?? Date.now();

  const checked = validateExhibitUrl(url);

  if (!checked.ok) {
    const trimmed = url.trim();

    return {
      normalizedUrl: trimmed,
      normalizedUrlHash: await sha256Hex(trimmed),
      httpStatus: null,
      snapshotSha256: await sha256Hex(''),
      excerptText: '',
      verificationStatus: 'UNVERIFIED',
      r2SnapshotKey: null,
      source: 'blocked',
      degradedReason: checked.reason,
    } satisfies ExhibitVerificationResult;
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
    return {
      normalizedUrl: cached.normalizedUrl,
      normalizedUrlHash: cached.normalizedUrlHash,
      httpStatus: cached.httpStatus,
      snapshotSha256: cached.snapshotSha256,
      excerptText: cached.excerptPreview,
      verificationStatus: cached.verificationStatus as VerificationStatus,
      r2SnapshotKey: null,
      source: 'cache',
    } satisfies ExhibitVerificationResult;
  }

  const fetchFn = deps.fetchFn ?? fetch;

  let httpStatus: number | null = null;

  let finalUrl = checked.normalizedUrl;

  let extractedText = '';

  let source: 'fetch' | 'browser' | 'error' = 'fetch';

  let degradedReason: string | undefined;

  try {
    const fetched = await fetchWithRedirectGuard(checked.normalizedUrl, fetchFn);

    if (!fetched.ok) {
      return {
        normalizedUrl: checked.normalizedUrl,
        normalizedUrlHash: checked.urlHash,
        httpStatus: null,
        snapshotSha256: await sha256Hex(''),
        excerptText: '',
        verificationStatus: 'UNVERIFIED',
        r2SnapshotKey: null,
        source: fetched.source,
        degradedReason: fetched.reason,
      } satisfies ExhibitVerificationResult;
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

  const browserBinding = deps.browser ?? deps.env.BROWSER;

  const browserAdapter = resolveBrowserAdapter(browserBinding);

  const browserEnabled = isFlagEnabled(deps.env.ENABLE_BROWSER_RUN, false);

  if (
    source === 'fetch' &&
    isSuccessStatus &&
    extractedText.length < MIN_L1_TEXT_CHARS &&
    browserEnabled
  ) {
    if (browserBinding !== undefined && browserBinding !== null && !browserAdapter) {
      degradedReason = 'BROWSER_ADAPTER_UNAVAILABLE';
    } else if (browserAdapter) {
      if (activeBrowserRuns >= MAX_CONCURRENT_BROWSER_RUNS) {
        degradedReason = 'BROWSER_CONCURRENCY_LIMIT';
      } else {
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
          degradedReason = 'User daily browser run limit reached; degraded to HTTP fetch.';
        } else {
          const maxDailyBrowserRuns = parsePositiveInt(
            deps.env.MAX_DAILY_BROWSER_RUNS,
            DEFAULT_MAX_DAILY_BROWSER_RUNS,
          );

          const budget = await tryConsumeDailyBudget(
            deps.db,
            'browser_run',
            maxDailyBrowserRuns,
            getUtcDateKey(new Date(nowMs)),
          );

          if (!budget.allowed) {
            degradedReason = 'Global daily browser run budget exhausted; degraded to HTTP fetch.';
          } else if (activeBrowserRuns >= MAX_CONCURRENT_BROWSER_RUNS) {
            degradedReason = 'BROWSER_CONCURRENCY_LIMIT';
          } else {
            activeBrowserRuns += 1;

            try {
              const rendered = await browserAdapter.renderText(
                finalUrl,
                AbortSignal.timeout(FETCH_TIMEOUT_MS),
              );

              const normalizedRendered = extractReadableTextFromHtml(rendered);

              if (normalizedRendered.length > extractedText.length) {
                extractedText = normalizedRendered;

                source = 'browser';
              }
            } catch {
              degradedReason = 'Browser run failed; degraded to HTTP fetch.';
            } finally {
              activeBrowserRuns = Math.max(0, activeBrowserRuns - 1);
            }
          }
        }
      }
    }
  }

  const excerptText = extractedText.slice(0, MAX_EXCERPT_CHARS);

  const snapshotSha256 = await sha256Hex(excerptText);

  const verificationStatus: VerificationStatus =
    isSuccessStatus && excerptText.length > 0 ? 'VERIFIED' : 'UNVERIFIED';

  let r2SnapshotKey: string | null = null;

  if (deps.bucket) {
    const candidateKey = `exhibits/${deps.caseId ?? 'cache'}/${deps.exhibitId ?? checked.urlHash}/${snapshotSha256}.json`;

    const bytes = encodeBoundedSnapshotJson({
      schemaVersion: '1.0.0',
      normalizedUrl: finalUrl,
      httpStatus,
      verificationStatus,
      source,
      snapshotSha256,
      capturedAt: new Date(nowMs).toISOString(),
      truncated: false,
      excerpt: excerptText,
    });

    await deps.bucket.put(candidateKey, bytes, {
      httpMetadata: { contentType: 'application/json; charset=utf-8' },
    });

    r2SnapshotKey = candidateKey;
  }

  const shouldCacheResponse =
    (source === 'fetch' || source === 'browser') &&
    httpStatus !== null &&
    ((httpStatus >= 200 && httpStatus < 300) || httpStatus === 404 || httpStatus === 410);

  if (shouldCacheResponse) {
    await deps.db
      .insert(exhibitUrlCache)
      .values({
        normalizedUrlHash: checked.urlHash,
        normalizedUrl: checked.normalizedUrl,
        httpStatus,
        snapshotSha256,
        excerptPreview: excerptText.slice(0, 1000),
        verificationStatus,
        expiresAt: nowMs + URL_CACHE_TTL_MS,
        createdAt: nowMs,
      })
      .onConflictDoUpdate({
        target: exhibitUrlCache.normalizedUrlHash,
        set: {
          normalizedUrl: checked.normalizedUrl,
          httpStatus,
          snapshotSha256,
          excerptPreview: excerptText.slice(0, 1000),
          verificationStatus,
          expiresAt: nowMs + URL_CACHE_TTL_MS,
          createdAt: nowMs,
        },
      });
  }

  return {
    normalizedUrl: checked.normalizedUrl,
    normalizedUrlHash: checked.urlHash,
    httpStatus,
    snapshotSha256,
    excerptText,
    verificationStatus,
    r2SnapshotKey,
    source,
    ...(degradedReason ? { degradedReason } : {}),
  } satisfies ExhibitVerificationResult;
}

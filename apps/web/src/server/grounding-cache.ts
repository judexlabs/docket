import type { R2Bucket } from '@cloudflare/workers-types';
import {
  type ExcerptMatchStatus,
  type VerificationStatus,
  matchExhibitExcerpt,
  validateExhibitUrl,
} from '@judexlabs/docket-protocol';
import type { DocketDb } from '../db/index.ts';
import { exhibitUrlCache } from '../db/schema.ts';
import { encodeBoundedSnapshotJson } from './html-snapshot.ts';

const URL_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

const MAX_CACHE_PREVIEW_CHARS = 16_000;

const MAX_REDIRECTS = 3;

const REDIRECT_TIMEOUT_MS = 8_000;

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export interface GroundingOutcome {
  excerptMatchStatus: ExcerptMatchStatus;
  excerptMatchScore: number | null;
  fetchedPreview: string | null;
  verificationStatus: VerificationStatus;
  verificationNote: string | null;
}

export function matchRank(status: ExcerptMatchStatus) {
  if (status === 'EXACT') {
    return 3;
  }

  if (status === 'PARTIAL') {
    return 2;
  }

  if (status === 'MISMATCH') {
    return 1;
  }

  return 0;
}

export function evaluateGrounding(input: {
  submittedExcerpt?: string;
  fetchedText: string;
  httpStatus: number | null;
  source: 'cache' | 'fetch' | 'browser' | 'blocked' | 'error';
}) {
  const isSuccess = input.httpStatus !== null && input.httpStatus >= 200 && input.httpStatus < 300;
  const trimmedExcerpt = input.submittedExcerpt?.trim() ?? '';

  if (!isSuccess) {
    return {
      excerptMatchStatus: 'UNCHECKED',
      excerptMatchScore: null,
      fetchedPreview: null,
      verificationStatus: 'UNVERIFIED',
      verificationNote:
        input.httpStatus !== null
          ? `HTTP_${input.httpStatus}`
          : input.source === 'blocked'
            ? 'URL_BLOCKED'
            : 'FETCH_ERROR',
    } satisfies GroundingOutcome;
  }

  if (input.fetchedText.length === 0) {
    return {
      excerptMatchStatus: 'UNCHECKED',
      excerptMatchScore: null,
      fetchedPreview: null,
      verificationStatus: 'UNVERIFIED',
      verificationNote: 'EMPTY_BODY',
    } satisfies GroundingOutcome;
  }

  if (trimmedExcerpt.length === 0) {
    return {
      excerptMatchStatus: 'UNCHECKED',
      excerptMatchScore: null,
      fetchedPreview: null,
      verificationStatus: 'VERIFIED',
      verificationNote: null,
    } satisfies GroundingOutcome;
  }

  const match = matchExhibitExcerpt(trimmedExcerpt, input.fetchedText);
  const fetchedPreview = match.matchedPreview.length > 0 ? match.matchedPreview : null;

  if (match.status === 'EXACT' || match.status === 'PARTIAL') {
    return {
      excerptMatchStatus: match.status,
      excerptMatchScore: match.score,
      fetchedPreview,
      verificationStatus: 'VERIFIED',
      verificationNote: null,
    } satisfies GroundingOutcome;
  }

  return {
    excerptMatchStatus: 'MISMATCH',
    excerptMatchScore: match.score,
    fetchedPreview,
    verificationStatus: 'UNVERIFIED',
    verificationNote: 'EXCERPT_MISMATCH',
  } satisfies GroundingOutcome;
}

export async function fetchWithRedirectGuard(initialUrl: string, fetchFn: typeof fetch) {
  let currentUrl = initialUrl;

  let redirects = 0;

  while (true) {
    const response = await fetchFn(currentUrl, {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(REDIRECT_TIMEOUT_MS),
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

export async function putSnapshotIfConfigured(input: {
  bucket?: R2Bucket;
  caseId?: string;
  exhibitId?: string;
  urlHash: string;
  finalUrl: string;
  httpStatus: number | null;
  verificationStatus: VerificationStatus;
  source: 'fetch' | 'browser' | 'error';
  snapshotSha256: string;
  excerptText: string;
  nowMs: number;
}) {
  if (!input.bucket) {
    return null;
  }

  const key = `exhibits/${input.caseId ?? 'cache'}/${input.exhibitId ?? input.urlHash}/${input.snapshotSha256}.json`;

  const bytes = encodeBoundedSnapshotJson({
    schemaVersion: '1.0.0',
    normalizedUrl: input.finalUrl,
    httpStatus: input.httpStatus,
    verificationStatus: input.verificationStatus,
    source: input.source,
    snapshotSha256: input.snapshotSha256,
    capturedAt: new Date(input.nowMs).toISOString(),
    truncated: false,
    excerpt: input.excerptText,
  });

  await input.bucket.put(key, bytes, {
    httpMetadata: { contentType: 'application/json; charset=utf-8' },
  });

  return key;
}

export async function upsertUrlCache(
  db: DocketDb,
  entry: {
    urlHash: string;
    normalizedUrl: string;
    httpStatus: number;
    snapshotSha256: string;
    fullText: string;
    urlStatus: VerificationStatus;
    fetchSource: 'fetch' | 'browser';
    nowMs: number;
  },
) {
  const values = {
    normalizedUrlHash: entry.urlHash,
    normalizedUrl: entry.normalizedUrl,
    httpStatus: entry.httpStatus,
    snapshotSha256: entry.snapshotSha256,
    excerptPreview: entry.fullText.slice(0, MAX_CACHE_PREVIEW_CHARS),
    verificationStatus: entry.urlStatus,
    fetchSource: entry.fetchSource,
    expiresAt: entry.nowMs + URL_CACHE_TTL_MS,
    createdAt: entry.nowMs,
  };

  await db
    .insert(exhibitUrlCache)
    .values(values)
    .onConflictDoUpdate({
      target: exhibitUrlCache.normalizedUrlHash,
      set: {
        normalizedUrl: values.normalizedUrl,
        httpStatus: values.httpStatus,
        snapshotSha256: values.snapshotSha256,
        excerptPreview: values.excerptPreview,
        verificationStatus: values.verificationStatus,
        fetchSource: values.fetchSource,
        expiresAt: values.expiresAt,
        createdAt: values.createdAt,
      },
    });
}

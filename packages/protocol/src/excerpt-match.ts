import { stripInvisibleAndComments } from './sanitize.ts';

const MAX_PREVIEW_CHARS = 600;

const MIN_PARTIAL_EXCERPT_CHARS = 12;

const MIN_PARTIAL_TOKENS = 4;

const PARTIAL_SCORE_THRESHOLD = 0.72;

const ORDERED_WEIGHT = 0.6;

const BAG_WEIGHT = 0.4;

const FULL_DP_WORK_BUDGET = 40_000;

const TOTAL_DP_WORK_BUDGET = 200_000;

const MAX_DP_EVALUATIONS = 32;

const MAX_TOP_WINDOWS = 8;

const CURLY_SINGLE_RE = /[\u2018\u2019\u201A\u201B\u2032]/g;

const CURLY_DOUBLE_RE = /[\u201C\u201D\u201E\u201F\u2033]/g;

const DASH_RE = /[\u2010\u2011\u2012\u2013\u2014\u2015\u2212]/g;

const TOKEN_RUN_RE = /[\p{L}\p{N}]+/gu;

const CJK_SPLIT_RE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+|[^\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+/gu;

const CJK_CHAR_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

type IndexedToken = {
  value: string;
  start: number;
  end: number;
};

type WindowScore = {
  start: number;
  end: number;
  bagMatched: number;
  orderedMatched: number;
  score: number;
};

type ExcerptMatchResult = {
  status: 'EXACT' | 'PARTIAL' | 'MISMATCH';
  score: number;
  matchedPreview: string;
};

function cleanForDisplay(text: string) {
  return stripInvisibleAndComments(text).replace(/\s+/g, ' ').trim();
}

function normalizeFragment(raw: string) {
  return raw
    .normalize('NFKC')
    .replace(CURLY_SINGLE_RE, "'")
    .replace(CURLY_DOUBLE_RE, '"')
    .replace(DASH_RE, '-')
    .toLowerCase();
}

function normalizeWithOffsetMap(cleaned: string) {
  const chars: string[] = [];
  const origOffsets: number[] = [];
  let pendingSpace = false;
  let pendingSpaceOffset = 0;

  for (let idx = 0; idx < cleaned.length;) {
    const codePoint = cleaned.codePointAt(idx) ?? 0;
    const width = codePoint > 0xffff ? 2 : 1;
    const normalized = normalizeFragment(cleaned.slice(idx, idx + width));

    for (let j = 0; j < normalized.length; j += 1) {
      const ch = normalized[j] ?? '';

      if (/\s/.test(ch)) {
        if (chars.length > 0 && !pendingSpace) {
          pendingSpace = true;

          pendingSpaceOffset = idx;
        }

        continue;
      }

      if (pendingSpace) {
        chars.push(' ');

        origOffsets.push(pendingSpaceOffset);

        pendingSpace = false;
      }

      chars.push(ch);

      origOffsets.push(idx);
    }

    idx += width;
  }

  return { text: chars.join(''), origOffsets };
}

function pushSegmentTokens(tokens: IndexedToken[], segText: string, segStart: number) {
  if (!CJK_CHAR_RE.test(segText)) {
    tokens.push({ value: segText, start: segStart, end: segStart + segText.length });

    return;
  }

  const chars = Array.from(segText);

  if (chars.length === 1) {
    tokens.push({ value: chars[0] ?? '', start: segStart, end: segStart + segText.length });

    return;
  }

  let cursor = segStart;

  for (let i = 0; i < chars.length - 1; i += 1) {
    const first = chars[i] ?? '';
    const bigram = first + (chars[i + 1] ?? '');

    tokens.push({ value: bigram, start: cursor, end: cursor + bigram.length });

    cursor += first.length;
  }
}

function tokenizeNormalized(normalized: string) {
  const tokens: IndexedToken[] = [];

  TOKEN_RUN_RE.lastIndex = 0;

  let runMatch = TOKEN_RUN_RE.exec(normalized);

  while (runMatch !== null) {
    const runText = runMatch[0];
    const runStart = runMatch.index;

    CJK_SPLIT_RE.lastIndex = 0;

    let segMatch = CJK_SPLIT_RE.exec(runText);

    while (segMatch !== null) {
      pushSegmentTokens(tokens, segMatch[0], runStart + segMatch.index);

      segMatch = CJK_SPLIT_RE.exec(runText);
    }

    runMatch = TOKEN_RUN_RE.exec(normalized);
  }

  return tokens;
}

function extractPreview(
  cleanedFetched: string,
  origOffsets: readonly number[],
  normStart: number,
  normEnd: number,
) {
  if (cleanedFetched.length === 0) {
    return '';
  }

  if (cleanedFetched.length <= MAX_PREVIEW_CHARS) {
    return cleanedFetched;
  }

  if (normEnd <= normStart || origOffsets.length === 0) {
    return cleanedFetched.slice(0, MAX_PREVIEW_CHARS).trimEnd();
  }

  const clampedStart = Math.max(0, Math.min(normStart, origOffsets.length - 1));
  const clampedEnd = Math.max(clampedStart, Math.min(normEnd - 1, origOffsets.length - 1));
  const matchOrigStart = origOffsets[clampedStart] ?? 0;
  const matchOrigEnd = Math.min(cleanedFetched.length, (origOffsets[clampedEnd] ?? 0) + 1);
  const matchLength = matchOrigEnd - matchOrigStart;

  if (matchLength >= MAX_PREVIEW_CHARS) {
    return cleanedFetched.slice(matchOrigStart, matchOrigStart + MAX_PREVIEW_CHARS);
  }

  const pad = Math.floor((MAX_PREVIEW_CHARS - matchLength) / 2);
  const maxStart = cleanedFetched.length - MAX_PREVIEW_CHARS;
  const sliceStart = Math.max(0, Math.min(matchOrigStart - pad, maxStart));

  return cleanedFetched.slice(sliceStart, sliceStart + MAX_PREVIEW_CHARS);
}

function lcsLength(
  excerpt: readonly string[],
  fetched: readonly IndexedToken[],
  winStart: number,
  winEnd: number,
) {
  const m = excerpt.length;
  let prev = new Uint32Array(m + 1);
  let curr = new Uint32Array(m + 1);

  for (let i = winStart; i < winEnd; i += 1) {
    const token = fetched[i]?.value ?? '';

    curr[0] = 0;

    for (let j = 1; j <= m; j += 1) {
      if (token === excerpt[j - 1]) {
        curr[j] = (prev[j - 1] ?? 0) + 1;
      } else {
        const up = prev[j] ?? 0;
        const left = curr[j - 1] ?? 0;

        curr[j] = up >= left ? up : left;
      }
    }

    const tmp = prev;

    prev = curr;

    curr = tmp;
  }

  return prev[m] ?? 0;
}

function adjustBagCount(
  excerptCounts: ReadonlyMap<string, number>,
  windowCounts: Map<string, number>,
  token: string,
  delta: 1 | -1,
) {
  const target = excerptCounts.get(token);

  if (target === undefined) {
    return 0;
  }

  const prev = windowCounts.get(token) ?? 0;
  const next = prev + delta;

  windowCounts.set(token, next);

  if (delta === 1) {
    return next <= target ? 1 : 0;
  }

  return prev <= target ? -1 : 0;
}

function scoreWindow(
  excerptValues: readonly string[],
  fetchedTokens: readonly IndexedToken[],
  start: number,
  end: number,
  bagMatched: number,
) {
  const orderedMatched = lcsLength(excerptValues, fetchedTokens, start, end);

  const score =
    ORDERED_WEIGHT * (orderedMatched / excerptValues.length) +
    BAG_WEIGHT * (bagMatched / excerptValues.length);

  return { start, end, bagMatched, orderedMatched, score } satisfies WindowScore;
}

function insertTopCandidate(
  topCandidates: Array<{ start: number; end: number; bagMatched: number }>,
  candidate: { start: number; end: number; bagMatched: number },
) {
  let insertAt = topCandidates.length;

  for (let i = 0; i < topCandidates.length; i += 1) {
    if (candidate.bagMatched > (topCandidates[i]?.bagMatched ?? 0)) {
      insertAt = i;

      break;
    }
  }

  if (insertAt >= MAX_TOP_WINDOWS) {
    return;
  }

  topCandidates.splice(insertAt, 0, candidate);

  if (topCandidates.length > MAX_TOP_WINDOWS) {
    topCandidates.pop();
  }
}

function findBestWindow(excerptValues: readonly string[], fetchedTokens: readonly IndexedToken[]) {
  const m = excerptValues.length;
  const n = fetchedTokens.length;

  if (m === 0 || n === 0) {
    return null;
  }

  const excerptCounts = new Map<string, number>();

  for (const token of excerptValues) {
    excerptCounts.set(token, (excerptCounts.get(token) ?? 0) + 1);
  }

  const windowWidth = Math.ceil(m * 1.5);
  const windowCounts = new Map<string, number>();
  let bagMatched = 0;

  if (n <= windowWidth) {
    for (const token of fetchedTokens) {
      bagMatched += adjustBagCount(excerptCounts, windowCounts, token.value, 1);
    }

    return scoreWindow(excerptValues, fetchedTokens, 0, n, bagMatched);
  }

  for (let i = 0; i < windowWidth; i += 1) {
    bagMatched += adjustBagCount(excerptCounts, windowCounts, fetchedTokens[i]?.value ?? '', 1);
  }

  const windowOps = m * windowWidth;
  let useTopWindowsOnly = windowOps > FULL_DP_WORK_BUDGET;
  let dpWorkUsed = 0;
  let dpEvaluations = 0;
  const topCandidates: Array<{ start: number; end: number; bagMatched: number }> = [];
  let best: WindowScore | null = null;
  const lastStart = n - windowWidth;

  for (let start = 0; start <= lastStart; start += 1) {
    const end = start + windowWidth;
    const startToken = fetchedTokens[start]?.value ?? '';

    if (bagMatched > 0 && (start === 0 || start === lastStart || excerptCounts.has(startToken))) {
      if (useTopWindowsOnly) {
        insertTopCandidate(topCandidates, { start, end, bagMatched });
      } else if (best === null || bagMatched / m > best.score) {
        if (dpEvaluations >= MAX_DP_EVALUATIONS || dpWorkUsed + windowOps > TOTAL_DP_WORK_BUDGET) {
          useTopWindowsOnly = true;

          insertTopCandidate(topCandidates, { start, end, bagMatched });
        } else {
          dpEvaluations += 1;

          dpWorkUsed += windowOps;

          const candidate = scoreWindow(excerptValues, fetchedTokens, start, end, bagMatched);

          if (best === null || candidate.score > best.score) {
            best = candidate;
          }
        }
      }
    }

    if (start < lastStart) {
      bagMatched += adjustBagCount(
        excerptCounts,
        windowCounts,
        fetchedTokens[start]?.value ?? '',
        -1,
      );

      bagMatched += adjustBagCount(excerptCounts, windowCounts, fetchedTokens[end]?.value ?? '', 1);
    }
  }

  if (useTopWindowsOnly) {
    for (const candidate of topCandidates) {
      if (best !== null && candidate.bagMatched / m <= best.score) {
        continue;
      }

      const scored = scoreWindow(
        excerptValues,
        fetchedTokens,
        candidate.start,
        candidate.end,
        candidate.bagMatched,
      );

      if (best === null || scored.score > best.score) {
        best = scored;
      }
    }
  }

  return best;
}

export function matchExhibitExcerpt(submittedExcerpt: string, fetchedText: string) {
  const cleanedFetched = cleanForDisplay(fetchedText);
  const cleanedExcerpt = cleanForDisplay(submittedExcerpt);

  if (cleanedFetched.length === 0 || cleanedExcerpt.length === 0) {
    return {
      status: 'MISMATCH',
      score: 0,
      matchedPreview: extractPreview(cleanedFetched, [], 0, 0),
    } satisfies ExcerptMatchResult;
  }

  const normalizedFetched = normalizeWithOffsetMap(cleanedFetched);
  const normalizedExcerpt = normalizeWithOffsetMap(cleanedExcerpt).text;

  if (normalizedFetched.text.length === 0 || normalizedExcerpt.length === 0) {
    return {
      status: 'MISMATCH',
      score: 0,
      matchedPreview: extractPreview(cleanedFetched, [], 0, 0),
    } satisfies ExcerptMatchResult;
  }

  const exactIndex = normalizedFetched.text.indexOf(normalizedExcerpt);

  if (exactIndex !== -1) {
    return {
      status: 'EXACT',
      score: 1,
      matchedPreview: extractPreview(
        cleanedFetched,
        normalizedFetched.origOffsets,
        exactIndex,
        exactIndex + normalizedExcerpt.length,
      ),
    } satisfies ExcerptMatchResult;
  }

  const excerptTokens = tokenizeNormalized(normalizedExcerpt);

  if (
    normalizedExcerpt.length < MIN_PARTIAL_EXCERPT_CHARS ||
    excerptTokens.length < MIN_PARTIAL_TOKENS
  ) {
    return {
      status: 'MISMATCH',
      score: 0,
      matchedPreview: extractPreview(cleanedFetched, normalizedFetched.origOffsets, 0, 0),
    } satisfies ExcerptMatchResult;
  }

  const fetchedTokens = tokenizeNormalized(normalizedFetched.text);

  const best = findBestWindow(
    excerptTokens.map((token) => token.value),
    fetchedTokens,
  );

  if (best === null) {
    return {
      status: 'MISMATCH',
      score: 0,
      matchedPreview: extractPreview(cleanedFetched, normalizedFetched.origOffsets, 0, 0),
    } satisfies ExcerptMatchResult;
  }

  const normStart = fetchedTokens[best.start]?.start ?? 0;
  const normEnd = fetchedTokens[best.end - 1]?.end ?? normStart;

  const matchedPreview = extractPreview(
    cleanedFetched,
    normalizedFetched.origOffsets,
    normStart,
    normEnd,
  );

  const roundedScore = Math.round(best.score * 10_000) / 10_000;

  if (best.score >= PARTIAL_SCORE_THRESHOLD && best.orderedMatched >= MIN_PARTIAL_TOKENS) {
    return {
      status: 'PARTIAL',
      score: Math.min(0.99, roundedScore),
      matchedPreview,
    } satisfies ExcerptMatchResult;
  }

  return {
    status: 'MISMATCH',
    score: roundedScore,
    matchedPreview,
  } satisfies ExcerptMatchResult;
}

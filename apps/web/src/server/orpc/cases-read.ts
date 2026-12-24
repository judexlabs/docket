import { ORPCError } from '@orpc/server';
import { and, asc, desc, eq, getTableColumns, isNull, lt, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { DocketDb } from '../../db/index.ts';
import {
  caseVotes,
  cases,
  challenges,
  comments,
  evaluations,
  exhibits,
  precedents,
  user,
} from '../../db/schema.ts';
import { cachedPublicProcedure, publicProcedure } from './context.ts';

const MAX_PAGE_LIMIT = 50;

const DEFAULT_PAGE_LIMIT = 20;

const MAX_SIMILAR_LIMIT = 5;

const MAX_FTS_TOKENS = 12;

const SIMILAR_STOP_WORDS = new Set(
  'a an and any are as at be been but by can did do does for from had has have he her his how if in into is it its may me my no not of on or our out per she so than that the their them then there these they this those to too up us use used using via was we were what when where which who why will with you your'.split(
    ' ',
  ),
);

const ListSortSchema = z.enum(['hot', 'top', 'challenged', 'kill_log', 'precedents', 'newest']);

function isAsciiToken(token: string) {
  for (let i = 0; i < token.length; i += 1) {
    if (token.charCodeAt(i) > 0x7f) {
      return false;
    }
  }

  return true;
}

/**
 * Extracts deduplicated alphanumeric/Unicode tokens for FTS5 OR matching,
 * removing common stop words and single-character ASCII noise.
 */
export function buildSimilarFts5Query(title: string, oneLiner?: string) {
  const rawTokens = `${title} ${oneLiner ?? ''}`.match(/[\p{L}\p{N}]+/gu);

  if (!rawTokens || rawTokens.length === 0) {
    return null;
  }

  const seen = new Set<string>();

  const terms: string[] = [];

  for (const raw of rawTokens) {
    const token = raw.toLowerCase();

    if (SIMILAR_STOP_WORDS.has(token) || (isAsciiToken(token) && token.length < 2)) {
      continue;
    }

    if (seen.has(token)) {
      continue;
    }

    seen.add(token);

    terms.push(`"${token}"*`);

    if (terms.length >= MAX_FTS_TOKENS) {
      break;
    }
  }

  return terms.length > 0 ? terms.join(' OR ') : null;
}

const similarCachedProcedure = publicProcedure.use(async ({ context, next }) => {
  const result = await next();

  if (!context.actor && !context.hasCredentials) {
    context.resHeaders?.set('Cache-Control', 'public, s-maxage=15');
  } else {
    context.resHeaders?.set('Cache-Control', 'private, no-store');
  }

  return result;
});

function buildFts5Query(raw: string) {
  const tokens = raw.match(/[\p{L}\p{N}]+/gu);

  if (!tokens || tokens.length === 0) {
    return null;
  }

  return tokens
    .slice(0, 12)
    .map((token) => `"${token}"*`)
    .join(' ');
}

function encodeCursor(value: number, id: string) {
  return btoa(JSON.stringify({ v: value, id }));
}

function decodeCursor(raw: string | undefined) {
  if (!raw) {
    return null;
  }

  try {
    const parsed = JSON.parse(atob(raw)) as { v?: unknown; id?: unknown };

    if (
      typeof parsed.v === 'number' &&
      Number.isFinite(parsed.v) &&
      typeof parsed.id === 'string'
    ) {
      return { v: parsed.v, id: parsed.id };
    }

    return null;
  } catch {
    return null;
  }
}

export async function queryPublicCasesPage(
  db: DocketDb,
  input: {
    sort: z.infer<typeof ListSortSchema>;
    category?: string;
    query?: string;
    cursor?: string;
    limit?: number;
  },
  opts?: { defaultLimit?: number; maxLimit?: number },
) {
  const maxLimit = opts?.maxLimit ?? MAX_PAGE_LIMIT;

  const defaultLimit = opts?.defaultLimit ?? DEFAULT_PAGE_LIMIT;

  const limit = Math.min(maxLimit, Math.max(1, input.limit ?? defaultLimit));

  const conditions = [isNull(cases.deletedAt), isNull(cases.hiddenAt)];

  if (input.category) {
    conditions.push(eq(cases.category, input.category));
  }

  if (input.sort === 'top') {
    conditions.push(eq(cases.lifecycleState, 'VIABLE'));
  } else if (input.sort === 'challenged') {
    conditions.push(eq(cases.lifecycleState, 'CHALLENGED'));
  } else if (input.sort === 'kill_log') {
    conditions.push(eq(cases.lifecycleState, 'DISMISSED'));
  } else if (input.sort === 'precedents') {
    conditions.push(eq(cases.lifecycleState, 'PRECEDENT'));
  }

  const trimmedQuery = input.query?.trim() ?? '';

  if (trimmedQuery.length > 0) {
    const ftsQuery = buildFts5Query(trimmedQuery);

    if (!ftsQuery) {
      return { items: [], nextCursor: null };
    }

    conditions.push(
      sql`exists (select 1 from cases_fts where cases_fts.rowid = "cases"."rowid" and cases_fts match ${ftsQuery})`,
    );
  }

  const cursor = decodeCursor(input.cursor);

  const sortColumn =
    input.sort === 'newest'
      ? cases.createdAt
      : input.sort === 'kill_log' || input.sort === 'precedents'
        ? cases.updatedAt
        : input.sort === 'top'
          ? cases.scoreComposite
          : cases.heatScore;

  if (cursor) {
    const pageClause = or(
      lt(sortColumn, cursor.v),
      and(eq(sortColumn, cursor.v), lt(cases.id, cursor.id)),
    );

    if (pageClause) {
      conditions.push(pageClause);
    }
  }

  const rows = await db
    .select({
      id: cases.id,
      slug: cases.slug,
      authorId: cases.authorId,
      title: cases.title,
      oneLiner: cases.oneLiner,
      targetPersona: cases.targetPersona,
      category: cases.category,
      lifecycleState: cases.lifecycleState,
      qualityTier: cases.qualityTier,
      scoreComposite: cases.scoreComposite,
      scoreEvidence: cases.scoreEvidence,
      scoreMarket: cases.scoreMarket,
      scoreMoat: cases.scoreMoat,
      scoreRisk: cases.scoreRisk,
      heatScore: cases.heatScore,
      exhibitCount: cases.exhibitCount,
      verifiedExhibitCount: cases.verifiedExhibitCount,
      challengeCount: cases.challengeCount,
      commentCount: cases.commentCount,
      precedentCount: cases.precedentCount,
      voteScore: cases.voteScore,
      dismissReason: cases.dismissReason,
      editedAt: cases.editedAt,
      createdAt: cases.createdAt,
      updatedAt: cases.updatedAt,
      authorHandle: user.handle,
      authorName: user.name,
    })
    .from(cases)
    .innerJoin(user, eq(cases.authorId, user.id))
    .where(and(...conditions))
    .orderBy(desc(sortColumn), desc(cases.id))
    .limit(limit + 1);

  const hasMore = rows.length > limit;

  const items = hasMore ? rows.slice(0, limit) : rows;

  const last = items.at(-1);

  let nextCursor: string | null = null;

  if (hasMore && last) {
    const cursorValue =
      input.sort === 'newest'
        ? last.createdAt
        : input.sort === 'kill_log' || input.sort === 'precedents'
          ? last.updatedAt
          : input.sort === 'top'
            ? last.scoreComposite
            : last.heatScore;

    nextCursor = encodeCursor(cursorValue, last.id);
  }

  return { items, nextCursor };
}

export const casesReadProcedures = {
  findSimilar: similarCachedProcedure
    .input(
      z.object({
        title: z.string().max(200),
        oneLiner: z.string().max(400).optional(),
        limit: z.number().int().min(1).optional(),
      }),
    )
    .handler(async ({ input, context }) => {
      const ftsQuery = buildSimilarFts5Query(input.title, input.oneLiner);

      if (!ftsQuery) {
        return [];
      }

      const limit = Math.min(MAX_SIMILAR_LIMIT, Math.max(1, input.limit ?? MAX_SIMILAR_LIMIT));

      const lifecyclePriority = sql<number>`CASE ${cases.lifecycleState}
        WHEN 'DISMISSED' THEN 0
        WHEN 'PRECEDENT' THEN 1
        WHEN 'CHALLENGED' THEN 2
        WHEN 'VIABLE' THEN 3
        ELSE 4
      END`;

      return context.db
        .select({
          id: cases.id,
          slug: cases.slug,
          title: cases.title,
          oneLiner: cases.oneLiner,
          lifecycleState: cases.lifecycleState,
          qualityTier: cases.qualityTier,
          scoreComposite: cases.scoreComposite,
          dismissReason: cases.dismissReason,
        })
        .from(cases)
        .where(
          and(
            isNull(cases.deletedAt),
            isNull(cases.hiddenAt),
            sql`exists (select 1 from cases_fts where cases_fts.rowid = "cases"."rowid" and cases_fts match ${ftsQuery})`,
          ),
        )
        .orderBy(asc(lifecyclePriority), desc(cases.heatScore), desc(cases.id))
        .limit(limit);
    }),

  list: cachedPublicProcedure
    .input(
      z
        .object({
          sort: ListSortSchema.default('hot'),
          category: z.string().min(1).max(64).optional(),
          query: z.string().max(200).optional(),
          cursor: z.string().max(300).optional(),
          limit: z.number().int().min(1).optional(),
        })
        .default({ sort: 'hot' }),
    )
    .handler(async ({ input, context }) => queryPublicCasesPage(context.db, input)),

  getBySlug: cachedPublicProcedure
    .input(z.object({ slug: z.string().min(1).max(200) }))
    .handler(async ({ input, context }) => {
      const [caseRow] = await context.db
        .select({
          id: cases.id,
          slug: cases.slug,
          authorId: cases.authorId,
          title: cases.title,
          oneLiner: cases.oneLiner,
          targetPersona: cases.targetPersona,
          category: cases.category,
          bodyJson: cases.bodyJson,
          bodyText: cases.bodyText,
          lifecycleState: cases.lifecycleState,
          qualityTier: cases.qualityTier,
          scoreComposite: cases.scoreComposite,
          scoreEvidence: cases.scoreEvidence,
          scoreMarket: cases.scoreMarket,
          scoreMoat: cases.scoreMoat,
          scoreRisk: cases.scoreRisk,
          heatScore: cases.heatScore,
          exhibitCount: cases.exhibitCount,
          verifiedExhibitCount: cases.verifiedExhibitCount,
          challengeCount: cases.challengeCount,
          commentCount: cases.commentCount,
          precedentCount: cases.precedentCount,
          voteScore: cases.voteScore,
          dismissReason: cases.dismissReason,
          hiddenAt: cases.hiddenAt,
          deletedAt: cases.deletedAt,
          editedAt: cases.editedAt,
          createdAt: cases.createdAt,
          updatedAt: cases.updatedAt,
          authorHandle: user.handle,
          authorName: user.name,
          authorReputation: user.reputationScore,
        })
        .from(cases)
        .innerJoin(user, eq(cases.authorId, user.id))
        .where(eq(cases.slug, input.slug))
        .limit(1);

      const isMod = context.actor?.user.role === 'mod' || context.actor?.user.role === 'admin';

      if (!caseRow || caseRow.deletedAt !== null || (caseRow.hiddenAt !== null && !isMod)) {
        throw new ORPCError('NOT_FOUND', { message: 'Case not found.' });
      }

      const precedentVisibility = isMod
        ? eq(precedents.caseId, caseRow.id)
        : context.actor
          ? and(
              eq(precedents.caseId, caseRow.id),
              or(
                ne(precedents.verificationStatus, 'REJECTED'),
                eq(precedents.authorId, context.actor.user.id),
              ),
            )
          : and(eq(precedents.caseId, caseRow.id), ne(precedents.verificationStatus, 'REJECTED'));

      const [exhibitRows, challengeRows, evaluationRows, commentRows, precedentRows] =
        await Promise.all([
          context.db
            .select({
              ...getTableColumns(exhibits),
              authorHandle: user.handle,
              authorName: user.name,
            })
            .from(exhibits)
            .innerJoin(user, eq(exhibits.authorId, user.id))
            .where(eq(exhibits.caseId, caseRow.id))
            .orderBy(asc(exhibits.createdAt))
            .limit(MAX_PAGE_LIMIT),
          context.db
            .select({
              ...getTableColumns(challenges),
              authorHandle: user.handle,
              authorName: user.name,
            })
            .from(challenges)
            .innerJoin(user, eq(challenges.authorId, user.id))
            .where(eq(challenges.caseId, caseRow.id))
            .orderBy(desc(challenges.createdAt))
            .limit(MAX_PAGE_LIMIT),
          context.db
            .select()
            .from(evaluations)
            .where(eq(evaluations.caseId, caseRow.id))
            .orderBy(desc(evaluations.createdAt))
            .limit(MAX_PAGE_LIMIT),
          context.db
            .select({
              ...getTableColumns(comments),
              authorHandle: user.handle,
              authorName: user.name,
            })
            .from(comments)
            .innerJoin(user, eq(comments.authorId, user.id))
            .where(
              and(
                eq(comments.caseId, caseRow.id),
                isNull(comments.deletedAt),
                isNull(comments.hiddenAt),
              ),
            )
            .orderBy(asc(comments.createdAt))
            .limit(MAX_PAGE_LIMIT),
          context.db
            .select({
              ...getTableColumns(precedents),
              authorHandle: user.handle,
              authorName: user.name,
            })
            .from(precedents)
            .innerJoin(user, eq(precedents.authorId, user.id))
            .where(precedentVisibility)
            .orderBy(desc(precedents.createdAt))
            .limit(MAX_PAGE_LIMIT),
        ]);

      let viewerVote: -1 | 0 | 1 = 0;

      if (context.actor !== null) {
        const [voteRow] = await context.db
          .select({ value: caseVotes.value })
          .from(caseVotes)
          .where(and(eq(caseVotes.caseId, caseRow.id), eq(caseVotes.userId, context.actor.user.id)))
          .limit(1);

        if (voteRow?.value === 1 || voteRow?.value === -1) {
          viewerVote = voteRow.value;
        }
      }

      return {
        ...caseRow,
        viewerVote,
        exhibits: exhibitRows,
        challenges: challengeRows,
        evaluations: evaluationRows,
        comments: commentRows,
        precedents: precedentRows,
      };
    }),
};

import { ORPCError } from '@orpc/server';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  cases,
  challenges,
  exhibits,
  precedents,
  reputationEvents,
  user,
} from '../../db/schema.ts';
import { cachedPublicProcedure } from './context.ts';

const RECENT_CASES_LIMIT = 20;

const RECENT_EVENTS_LIMIT = 25;

export const usersRouter = {
  getByHandle: cachedPublicProcedure
    .input(z.object({ handle: z.string().min(1).max(64) }))
    .handler(async ({ input, context }) => {
      const normalizedHandle = input.handle.trim().replace(/^@+/, '').toLowerCase();

      if (normalizedHandle.length === 0) {
        throw new ORPCError('NOT_FOUND', { message: 'User not found.' });
      }

      const [userRow] = await context.db
        .select({
          id: user.id,
          name: user.name,
          handle: user.handle,
          role: user.role,
          reputationScore: user.reputationScore,
          createdAt: user.createdAt,
        })
        .from(user)
        .where(eq(sql`lower(${user.handle})`, normalizedHandle))
        .limit(1);

      if (!userRow) {
        throw new ORPCError('NOT_FOUND', { message: 'User not found.' });
      }

      const [
        caseStatsRows,
        verifiedExhibitRows,
        fatalChallengeRows,
        verifiedPrecedentRows,
        recentCases,
        recentReputationEvents,
      ] = await Promise.all([
        context.db
          .select({
            casesFiled: sql<number>`count(*)`,
            dismissedCases: sql<number>`coalesce(sum(case when ${cases.lifecycleState} = 'DISMISSED' then 1 else 0 end), 0)`,
          })
          .from(cases)
          .where(
            and(eq(cases.authorId, userRow.id), isNull(cases.deletedAt), isNull(cases.hiddenAt)),
          ),
        context.db
          .select({ count: sql<number>`count(*)` })
          .from(exhibits)
          .innerJoin(cases, eq(exhibits.caseId, cases.id))
          .where(
            and(
              eq(exhibits.authorId, userRow.id),
              eq(exhibits.verificationStatus, 'VERIFIED'),
              isNull(cases.deletedAt),
              isNull(cases.hiddenAt),
            ),
          ),
        context.db
          .select({ count: sql<number>`count(*)` })
          .from(challenges)
          .innerJoin(cases, eq(challenges.caseId, cases.id))
          .where(
            and(
              eq(challenges.authorId, userRow.id),
              eq(challenges.status, 'CONFIRMED_FATAL'),
              isNull(cases.deletedAt),
              isNull(cases.hiddenAt),
            ),
          ),
        context.db
          .select({ count: sql<number>`count(*)` })
          .from(precedents)
          .innerJoin(cases, eq(precedents.caseId, cases.id))
          .where(
            and(
              eq(precedents.authorId, userRow.id),
              eq(precedents.verificationStatus, 'VERIFIED'),
              isNull(cases.deletedAt),
              isNull(cases.hiddenAt),
            ),
          ),
        context.db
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
          .where(
            and(eq(cases.authorId, userRow.id), isNull(cases.deletedAt), isNull(cases.hiddenAt)),
          )
          .orderBy(desc(cases.createdAt), desc(cases.id))
          .limit(RECENT_CASES_LIMIT),
        context.db
          .select({
            id: reputationEvents.id,
            delta: reputationEvents.delta,
            reason: reputationEvents.reason,
            refId: reputationEvents.refId,
            createdAt: reputationEvents.createdAt,
          })
          .from(reputationEvents)
          .where(eq(reputationEvents.userId, userRow.id))
          .orderBy(desc(reputationEvents.createdAt), desc(reputationEvents.id))
          .limit(RECENT_EVENTS_LIMIT),
      ]);

      return {
        user: {
          id: userRow.id,
          name: userRow.name,
          handle: userRow.handle,
          role: userRow.role as 'user' | 'mod' | 'admin',
          reputationScore: userRow.reputationScore,
          createdAt: userRow.createdAt.getTime(),
        },
        stats: {
          casesFiled: Number(caseStatsRows[0]?.casesFiled ?? 0),
          dismissedCases: Number(caseStatsRows[0]?.dismissedCases ?? 0),
          verifiedExhibits: Number(verifiedExhibitRows[0]?.count ?? 0),
          fatalChallenges: Number(fatalChallengeRows[0]?.count ?? 0),
          verifiedPrecedents: Number(verifiedPrecedentRows[0]?.count ?? 0),
        },
        recentCases,
        recentReputationEvents,
      };
    }),
};

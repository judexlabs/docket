import { and, asc, desc, eq, inArray, isNull, ne } from 'drizzle-orm';
import type { DocketDb } from '../../db/index.ts';
import { challenges, comments, evaluations, exhibits, precedents, user } from '../../db/schema.ts';
import { spotlightFullCase } from './spotlight.ts';

const MAX_CHILDREN_PER_CASE = 50;

function groupByCaseId<T extends { caseId: string }>(rows: ReadonlyArray<T>) {
  const grouped = new Map<string, T[]>();

  for (const row of rows) {
    const bucket = grouped.get(row.caseId) ?? [];

    if (bucket.length < MAX_CHILDREN_PER_CASE) {
      bucket.push(row);

      grouped.set(row.caseId, bucket);
    }
  }

  return grouped;
}

export interface HydratableCaseSummary {
  id: string;
  slug: string;
  title: string;
  oneLiner: string;
  targetPersona: string;
  category: string;
  lifecycleState: string;
  qualityTier: string;
  scoreComposite: number;
  scoreEvidence: number;
  scoreMarket: number;
  scoreMoat: number;
  scoreRisk: number;
  heatScore: number;
  exhibitCount: number;
  verifiedExhibitCount: number;
  challengeCount: number;
  commentCount: number;
  precedentCount: number;
  voteScore: number;
  createdAt: number;
  updatedAt: number;
}

export async function hydratePublicCaseRowsBatch<T extends HydratableCaseSummary>(
  db: DocketDb,
  items: ReadonlyArray<T>,
) {
  if (items.length === 0) {
    return [];
  }

  const caseIds = items.map((item) => item.id);

  const rowCap = Math.min(1000, caseIds.length * MAX_CHILDREN_PER_CASE);

  const [exhibitRows, challengeRows, evaluationRows, commentRows, precedentRows] =
    await Promise.all([
      db
        .select({
          id: exhibits.id,
          caseId: exhibits.caseId,
          signalType: exhibits.signalType,
          sourceUrl: exhibits.sourceUrl,
          excerptText: exhibits.excerptText,
          snapshotSha256: exhibits.snapshotSha256,
          httpStatus: exhibits.httpStatus,
          verificationStatus: exhibits.verificationStatus,
          authorHandle: user.handle,
          authorName: user.name,
        })
        .from(exhibits)
        .innerJoin(user, eq(exhibits.authorId, user.id))
        .where(inArray(exhibits.caseId, caseIds))
        .orderBy(asc(exhibits.createdAt))
        .limit(rowCap),
      db
        .select({
          id: challenges.id,
          caseId: challenges.caseId,
          basis: challenges.basis,
          riskCode: challenges.riskCode,
          severity: challenges.severity,
          rationale: challenges.rationale,
          linkedExhibitIdsJson: challenges.linkedExhibitIdsJson,
          status: challenges.status,
          authorHandle: user.handle,
          authorName: user.name,
        })
        .from(challenges)
        .innerJoin(user, eq(challenges.authorId, user.id))
        .where(inArray(challenges.caseId, caseIds))
        .orderBy(desc(challenges.createdAt))
        .limit(rowCap),
      db
        .select({
          id: evaluations.id,
          caseId: evaluations.caseId,
          panelRole: evaluations.panelRole,
          verdict: evaluations.verdict,
          summary: evaluations.summary,
          killCriteriaJson: evaluations.killCriteriaJson,
          evidenceLedgerJson: evaluations.evidenceLedgerJson,
        })
        .from(evaluations)
        .where(inArray(evaluations.caseId, caseIds))
        .orderBy(desc(evaluations.createdAt))
        .limit(rowCap),
      db
        .select({
          id: comments.id,
          caseId: comments.caseId,
          parentId: comments.parentId,
          bodyText: comments.bodyText,
          createdAt: comments.createdAt,
          authorHandle: user.handle,
          authorName: user.name,
        })
        .from(comments)
        .innerJoin(user, eq(comments.authorId, user.id))
        .where(
          and(
            inArray(comments.caseId, caseIds),
            isNull(comments.deletedAt),
            isNull(comments.hiddenAt),
          ),
        )
        .orderBy(asc(comments.createdAt))
        .limit(rowCap),
      db
        .select({
          id: precedents.id,
          caseId: precedents.caseId,
          name: precedents.name,
          repoUrl: precedents.repoUrl,
          liveUrl: precedents.liveUrl,
          outcome: precedents.outcome,
          summary: precedents.summary,
          authorHandle: user.handle,
          authorName: user.name,
        })
        .from(precedents)
        .innerJoin(user, eq(precedents.authorId, user.id))
        .where(
          and(inArray(precedents.caseId, caseIds), ne(precedents.verificationStatus, 'REJECTED')),
        )
        .orderBy(desc(precedents.createdAt))
        .limit(rowCap),
    ]);

  const exhibitsByCase = groupByCaseId(exhibitRows);

  const challengesByCase = groupByCaseId(challengeRows);

  const evaluationsByCase = groupByCaseId(evaluationRows);

  const commentsByCase = groupByCaseId(commentRows);

  const precedentsByCase = groupByCaseId(precedentRows);

  return items.map((item) => ({
    ...item,
    exhibits: exhibitsByCase.get(item.id) ?? [],
    challenges: challengesByCase.get(item.id) ?? [],
    evaluations: evaluationsByCase.get(item.id) ?? [],
    comments: commentsByCase.get(item.id) ?? [],
    precedents: precedentsByCase.get(item.id) ?? [],
  }));
}

export async function hydratePublicCasesBatch(
  db: DocketDb,
  items: ReadonlyArray<HydratableCaseSummary>,
) {
  const rows = await hydratePublicCaseRowsBatch(db, items);

  return rows.map((row) => spotlightFullCase(row));
}

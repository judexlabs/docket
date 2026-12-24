import { CaseExportSchema } from '@judexlabs/docket-protocol';
import { ORPCError } from '@orpc/server';
import { and, asc, desc, eq, ne } from 'drizzle-orm';
import { z } from 'zod';
import { cases, challenges, evaluations, exhibits, precedents } from '../../db/schema.ts';
import { hydratePublicCaseRowsBatch } from '../mcp/hydrate.ts';
import { queryPublicCasesPage } from './cases-read.ts';
import { cachedPublicProcedure } from './context.ts';

const MAX_HYDRATED_LIMIT = 20;

const DEFAULT_HYDRATED_LIMIT = 10;

const MAX_EXPORT_CHILDREN = 50;

const ATTRIBUTION_NOTE =
  'Original case structure and analysis are licensed under CC BY-SA 4.0. Third-party exhibit excerpts remain owned by their respective authors and are included only as short attributed snippets.';

const ListSortSchema = z.enum(['hot', 'top', 'challenged', 'kill_log', 'precedents', 'newest']);

function parseJsonArray(raw: string) {
  try {
    const parsed: unknown = JSON.parse(raw);

    return Array.isArray(parsed) ? (parsed as unknown[]) : [];
  } catch {
    return [] as unknown[];
  }
}

function parseJsonObject(raw: string) {
  try {
    const parsed: unknown = JSON.parse(raw);

    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : ({} as Record<string, unknown>);
  } catch {
    return {} as Record<string, unknown>;
  }
}

export const dossierReadProcedures = {
  listHydrated: cachedPublicProcedure
    .input(
      z
        .object({
          sort: ListSortSchema.default('hot'),
          category: z.string().min(1).max(64).optional(),
          query: z.string().max(200).optional(),
          cursor: z.string().max(300).optional(),
          limit: z.number().int().min(1).max(MAX_HYDRATED_LIMIT).optional(),
        })
        .default({ sort: 'hot' }),
    )
    .handler(async ({ input, context }) => {
      const page = await queryPublicCasesPage(context.db, input, {
        defaultLimit: DEFAULT_HYDRATED_LIMIT,
        maxLimit: MAX_HYDRATED_LIMIT,
      });

      const items = await hydratePublicCaseRowsBatch(context.db, page.items);

      return { items, nextCursor: page.nextCursor };
    }),

  export: cachedPublicProcedure
    .input(z.object({ slug: z.string().min(1).max(200) }))
    .handler(async ({ input, context }) => {
      const [caseRow] = await context.db
        .select({
          id: cases.id,
          slug: cases.slug,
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
          voteScore: cases.voteScore,
          dismissReason: cases.dismissReason,
          hiddenAt: cases.hiddenAt,
          deletedAt: cases.deletedAt,
          editedAt: cases.editedAt,
          createdAt: cases.createdAt,
          updatedAt: cases.updatedAt,
        })
        .from(cases)
        .where(eq(cases.slug, input.slug))
        .limit(1);

      const isMod = context.actor?.user.role === 'mod' || context.actor?.user.role === 'admin';

      if (!caseRow || caseRow.deletedAt !== null || (caseRow.hiddenAt !== null && !isMod)) {
        throw new ORPCError('NOT_FOUND', { message: 'Case not found.' });
      }

      const [exhibitRows, challengeRows, evaluationRows, precedentRows] = await Promise.all([
        context.db
          .select({
            id: exhibits.id,
            signalType: exhibits.signalType,
            sourceUrl: exhibits.sourceUrl,
            excerptText: exhibits.excerptText,
            snapshotSha256: exhibits.snapshotSha256,
            httpStatus: exhibits.httpStatus,
            verificationStatus: exhibits.verificationStatus,
            excerptMatchStatus: exhibits.excerptMatchStatus,
            capturedAt: exhibits.capturedAt,
            verifiedAt: exhibits.verifiedAt,
          })
          .from(exhibits)
          .where(eq(exhibits.caseId, caseRow.id))
          .orderBy(asc(exhibits.createdAt))
          .limit(MAX_EXPORT_CHILDREN),
        context.db
          .select({
            id: challenges.id,
            basis: challenges.basis,
            riskCode: challenges.riskCode,
            severity: challenges.severity,
            rationale: challenges.rationale,
            linkedExhibitIdsJson: challenges.linkedExhibitIdsJson,
            status: challenges.status,
            createdAt: challenges.createdAt,
          })
          .from(challenges)
          .where(eq(challenges.caseId, caseRow.id))
          .orderBy(asc(challenges.createdAt))
          .limit(MAX_EXPORT_CHILDREN),
        context.db
          .select({
            id: evaluations.id,
            panelRole: evaluations.panelRole,
            verdict: evaluations.verdict,
            summary: evaluations.summary,
            scoresJson: evaluations.scoresJson,
            killCriteriaJson: evaluations.killCriteriaJson,
            evidenceLedgerJson: evaluations.evidenceLedgerJson,
            createdAt: evaluations.createdAt,
          })
          .from(evaluations)
          .where(eq(evaluations.caseId, caseRow.id))
          .orderBy(desc(evaluations.createdAt))
          .limit(MAX_EXPORT_CHILDREN),
        context.db
          .select({
            id: precedents.id,
            name: precedents.name,
            repoUrl: precedents.repoUrl,
            liveUrl: precedents.liveUrl,
            outcome: precedents.outcome,
            summary: precedents.summary,
            verificationStatus: precedents.verificationStatus,
            createdAt: precedents.createdAt,
          })
          .from(precedents)
          .where(
            and(eq(precedents.caseId, caseRow.id), ne(precedents.verificationStatus, 'REJECTED')),
          )
          .orderBy(asc(precedents.createdAt))
          .limit(MAX_EXPORT_CHILDREN),
      ]);

      return CaseExportSchema.parse({
        schemaVersion: '1.1.0',
        license: 'CC-BY-SA-4.0',
        attributionNote: ATTRIBUTION_NOTE,
        id: caseRow.id,
        slug: caseRow.slug,
        title: caseRow.title,
        oneLiner: caseRow.oneLiner,
        targetPersona: caseRow.targetPersona,
        category: caseRow.category,
        lifecycleState: caseRow.lifecycleState,
        qualityTier: caseRow.qualityTier,
        createdAt: new Date(caseRow.createdAt).toISOString(),
        updatedAt: new Date(caseRow.updatedAt).toISOString(),
        editedAt: caseRow.editedAt !== null ? new Date(caseRow.editedAt).toISOString() : null,
        dismissReason: caseRow.dismissReason,
        voteScore: caseRow.voteScore,
        scores: {
          evidenceStrength: caseRow.scoreEvidence,
          marketSignal: caseRow.scoreMarket,
          executionMoat: caseRow.scoreMoat,
          survivalRisk: caseRow.scoreRisk,
          composite: caseRow.scoreComposite,
          heatScore: caseRow.heatScore,
        },
        exhibits: exhibitRows.map((row) => ({
          id: row.id,
          signalType: row.signalType,
          sourceUrl: row.sourceUrl,
          excerptText: row.excerptText,
          snapshotSha256: row.snapshotSha256,
          httpStatus: row.httpStatus,
          verificationStatus: row.verificationStatus,
          excerptMatchStatus: row.excerptMatchStatus,
          capturedAt: new Date(row.capturedAt).toISOString(),
          verifiedAt: row.verifiedAt !== null ? new Date(row.verifiedAt).toISOString() : null,
        })),
        challenges: challengeRows.map((row) => ({
          id: row.id,
          basis: row.basis,
          riskCode: row.riskCode,
          severity: row.severity,
          rationale: row.rationale,
          linkedExhibitIds: parseJsonArray(row.linkedExhibitIdsJson),
          status: row.status,
          createdAt: new Date(row.createdAt).toISOString(),
        })),
        evaluations: evaluationRows.map((row) => ({
          id: row.id,
          panelRole: row.panelRole,
          verdict: row.verdict,
          summary: row.summary,
          scores: parseJsonObject(row.scoresJson),
          killCriteria: parseJsonArray(row.killCriteriaJson),
          evidenceLedger: parseJsonArray(row.evidenceLedgerJson),
          createdAt: new Date(row.createdAt).toISOString(),
        })),
        precedents: precedentRows.map((row) => ({
          id: row.id,
          name: row.name,
          ...(row.repoUrl !== null ? { repoUrl: row.repoUrl } : {}),
          ...(row.liveUrl !== null ? { liveUrl: row.liveUrl } : {}),
          outcome: row.outcome,
          summary: row.summary,
          verificationStatus: row.verificationStatus,
          createdAt: new Date(row.createdAt).toISOString(),
        })),
      });
    }),
};

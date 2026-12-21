// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  CaseExportSchema,
  CaseInputSchema,
  ChallengeInputSchema,
  EvaluationOutputSchema,
  ExhibitInputSchema,
  PrecedentInputSchema,
  computeCaseScores,
  sanitizeTiptapDoc,
} from '@judexlabs/docket-protocol';
import { describe, expect, it } from 'vite-plus/test';
import * as schema from './schema.ts';
import { buildSeedData } from './seed.ts';

const MIGRATION_PATH = resolve(import.meta.dirname, 'migrations/0000_init.sql');

function createMigratedDatabase() {
  const db = new DatabaseSync(':memory:');

  db.exec('PRAGMA foreign_keys = ON;');

  const sql = readFileSync(MIGRATION_PATH, 'utf8');

  db.exec(sql);

  return db;
}

describe('schema exports', () => {
  it('exposes Better Auth, operational, and domain tables', () => {
    expect(schema.user).toBeDefined();
    expect(schema.session).toBeDefined();
    expect(schema.account).toBeDefined();
    expect(schema.verification).toBeDefined();
    expect(schema.apikey).toBeDefined();
    expect(schema.rateLimitBuckets).toBeDefined();
    expect(schema.dailyBudgets).toBeDefined();
    expect(schema.exhibitUrlCache).toBeDefined();
    expect(schema.cases).toBeDefined();
    expect(schema.exhibits).toBeDefined();
    expect(schema.challenges).toBeDefined();
    expect(schema.evaluations).toBeDefined();
    expect(schema.comments).toBeDefined();
    expect(schema.precedents).toBeDefined();
    expect(schema.caseVotes).toBeDefined();
    expect(schema.reputationEvents).toBeDefined();
  });
});

describe('buildSeedData contract', () => {
  it('produces 6 domain-authentic cases covering all required lifecycle states', () => {
    const seed = buildSeedData();

    expect(seed.users.length).toBeGreaterThanOrEqual(3);
    expect(seed.cases).toHaveLength(6);

    const states = new Set(seed.cases.map((item) => item.lifecycleState));

    for (const required of ['FILED', 'CHALLENGED', 'VIABLE', 'DISMISSED', 'PRECEDENT'] as const) {
      expect(states.has(required)).toBe(true);
    }

    expect(seed.exhibits.length).toBeGreaterThanOrEqual(6);
    expect(seed.challenges.length).toBeGreaterThanOrEqual(4);
    expect(seed.evaluations.length).toBeGreaterThanOrEqual(4);
    expect(seed.comments.length).toBeGreaterThanOrEqual(4);
    expect(seed.precedents.length).toBeGreaterThanOrEqual(1);
  });

  it('validates every seeded record against @judexlabs/docket-protocol schemas and invariants', () => {
    const seed = buildSeedData();

    const exhibitsByCase = new Map<string, Set<string>>();

    for (const item of seed.cases) {
      expect(Number.isFinite(item.heatScore)).toBe(true);

      const parsedBody: unknown = JSON.parse(item.bodyJson);

      const caseInput = CaseInputSchema.parse({
        title: item.title,
        oneLiner: item.oneLiner,
        targetPersona: item.targetPersona,
        category: item.category,
        bodyJson: parsedBody,
      });

      const sanitized = sanitizeTiptapDoc(caseInput.bodyJson);

      expect(sanitized.plainText).toBe(item.bodyText);

      const caseExhibits = seed.exhibits.filter((exhibit) => exhibit.caseId === item.id);

      const exhibitIds = new Set(caseExhibits.map((exhibit) => exhibit.id));

      exhibitsByCase.set(item.id, exhibitIds);

      for (const exhibit of caseExhibits) {
        ExhibitInputSchema.parse({
          signalType: exhibit.signalType,
          sourceUrl: exhibit.sourceUrl,
          excerptText: exhibit.excerptText,
        });

        expect(exhibit.snapshotSha256).toMatch(/^[0-9a-f]{64}$/);
      }

      const caseChallenges = seed.challenges.filter((challenge) => challenge.caseId === item.id);

      const evidenceChallenges = caseChallenges
        .filter((challenge) => challenge.basis === 'EVIDENCE')
        .map((challenge) => JSON.parse(challenge.linkedExhibitIdsJson) as string[]);

      expect(evidenceChallenges.every((linkedIds) => linkedIds.length >= 1)).toBe(true);

      for (const challenge of caseChallenges) {
        const linkedIds: string[] = JSON.parse(challenge.linkedExhibitIdsJson);

        ChallengeInputSchema.parse({
          basis: challenge.basis,
          riskCode: challenge.riskCode,
          severity: challenge.severity,
          rationale: challenge.rationale,
          linkedExhibitIds: linkedIds,
        });

        for (const exhibitId of linkedIds) {
          expect(exhibitIds.has(exhibitId)).toBe(true);
        }
      }

      const caseEvaluations = seed.evaluations.filter(
        (evaluation) => evaluation.caseId === item.id,
      );

      for (const evaluation of caseEvaluations) {
        const parsedEval = EvaluationOutputSchema.parse({
          panelRole: evaluation.panelRole,
          verdict: evaluation.verdict,
          summary: evaluation.summary,
          scores: JSON.parse(evaluation.scoresJson),
          killCriteria: JSON.parse(evaluation.killCriteriaJson),
          evidenceLedger: JSON.parse(evaluation.evidenceLedgerJson),
        });

        const inferenceEntries = parsedEval.evidenceLedger.filter(
          (entry) => entry.tier === 'INFERENCE',
        );

        expect(inferenceEntries.every((entry) => entry.linkedExhibitIds.length >= 1)).toBe(true);

        for (const entry of parsedEval.evidenceLedger) {
          for (const exhibitId of entry.linkedExhibitIds) {
            expect(exhibitIds.has(exhibitId)).toBe(true);
          }
        }
      }

      const casePrecedents = seed.precedents.filter((precedent) => precedent.caseId === item.id);

      for (const precedent of casePrecedents) {
        PrecedentInputSchema.parse({
          name: precedent.name,
          repoUrl: precedent.repoUrl ?? undefined,
          liveUrl: precedent.liveUrl ?? undefined,
          outcome: precedent.outcome,
          summary: precedent.summary,
        });
      }

      const computed = computeCaseScores({
        exhibits: caseExhibits,
        challenges: caseChallenges,
        evaluations: caseEvaluations.map((evaluation) => ({
          panelRole: evaluation.panelRole,
          scores: JSON.parse(evaluation.scoresJson),
        })),
        precedents: casePrecedents,
        voteScore: item.voteScore,
        createdAtSec: Math.floor(item.createdAt / 1000),
      });

      expect(item.qualityTier).toBe(computed.qualityTier);
      expect(item.heatScore).toBeCloseTo(computed.heatScore, 6);
      expect(item.scoreComposite).toBe(computed.composite);
      expect(item.exhibitCount).toBe(caseExhibits.length);
      expect(item.verifiedExhibitCount).toBe(computed.verifiedExhibitCount);
      expect(item.challengeCount).toBe(caseChallenges.length);
      expect(item.precedentCount).toBe(casePrecedents.length);

      CaseExportSchema.parse({
        schemaVersion: '1.0.0',
        license: 'CC-BY-SA-4.0',
        attributionNote:
          'Original case structure and analysis are licensed under CC BY-SA 4.0. Third-party exhibit excerpts remain owned by their respective authors.',
        id: item.id,
        slug: item.slug,
        title: item.title,
        oneLiner: item.oneLiner,
        targetPersona: item.targetPersona,
        category: item.category,
        lifecycleState: item.lifecycleState,
        qualityTier: item.qualityTier,
        createdAt: new Date(item.createdAt).toISOString(),
        updatedAt: new Date(item.updatedAt).toISOString(),
        voteScore: item.voteScore,
        scores: {
          composite: item.scoreComposite,
          evidenceStrength: item.scoreEvidence,
          marketSignal: item.scoreMarket,
          executionMoat: item.scoreMoat,
          survivalRisk: item.scoreRisk,
          heatScore: item.heatScore,
        },
        exhibits: caseExhibits.map((exhibit) => ({
          id: exhibit.id,
          signalType: exhibit.signalType,
          sourceUrl: exhibit.sourceUrl,
          excerptText: exhibit.excerptText,
          snapshotSha256: exhibit.snapshotSha256,
          httpStatus: exhibit.httpStatus,
          verificationStatus: exhibit.verificationStatus,
          capturedAt: new Date(exhibit.capturedAt).toISOString(),
          verifiedAt:
            exhibit.verifiedAt === null ? null : new Date(exhibit.verifiedAt).toISOString(),
        })),
        challenges: caseChallenges.map((challenge) => ({
          id: challenge.id,
          basis: challenge.basis,
          riskCode: challenge.riskCode,
          severity: challenge.severity,
          rationale: challenge.rationale,
          linkedExhibitIds: JSON.parse(challenge.linkedExhibitIdsJson),
          status: challenge.status,
          createdAt: new Date(challenge.createdAt).toISOString(),
        })),
        evaluations: caseEvaluations.map((evaluation) => ({
          id: evaluation.id,
          panelRole: evaluation.panelRole,
          verdict: evaluation.verdict,
          summary: evaluation.summary,
          scores: JSON.parse(evaluation.scoresJson),
          killCriteria: JSON.parse(evaluation.killCriteriaJson),
          evidenceLedger: JSON.parse(evaluation.evidenceLedgerJson),
          createdAt: new Date(evaluation.createdAt).toISOString(),
        })),
        precedents: casePrecedents.map((precedent) => ({
          id: precedent.id,
          name: precedent.name,
          repoUrl: precedent.repoUrl ?? undefined,
          liveUrl: precedent.liveUrl ?? undefined,
          outcome: precedent.outcome,
          summary: precedent.summary,
          createdAt: new Date(precedent.createdAt).toISOString(),
        })),
      });
    }

    expect(exhibitsByCase.size).toBe(6);
  });
});

describe('0000_init.sql migration', () => {
  it('applies cleanly in sqlite with FTS5 triggers and enum CHECK constraints', () => {
    const db = createMigratedDatabase();

    const seed = buildSeedData();

    const insertUser = db.prepare(
      `INSERT INTO user (id, name, email, email_verified, image, handle, reputation_score, role, banned, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    for (const u of seed.users) {
      insertUser.run(
        u.id,
        u.name,
        u.email,
        u.emailVerified ? 1 : 0,
        u.image,
        u.handle,
        u.reputationScore,
        u.role,
        u.banned ? 1 : 0,
        u.createdAt,
        u.updatedAt,
      );
    }

    const insertCase = db.prepare(
      `INSERT INTO cases (
        id, slug, author_id, title, one_liner, target_persona, category, body_json, body_text,
        lifecycle_state, quality_tier, score_composite, score_evidence, score_market, score_moat, score_risk,
        heat_score, exhibit_count, verified_exhibit_count, challenge_count, comment_count, precedent_count,
        vote_score, hidden_at, hidden_reason, deleted_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    for (const c of seed.cases) {
      insertCase.run(
        c.id,
        c.slug,
        c.authorId,
        c.title,
        c.oneLiner,
        c.targetPersona,
        c.category,
        c.bodyJson,
        c.bodyText,
        c.lifecycleState,
        c.qualityTier,
        c.scoreComposite,
        c.scoreEvidence,
        c.scoreMarket,
        c.scoreMoat,
        c.scoreRisk,
        c.heatScore,
        c.exhibitCount,
        c.verifiedExhibitCount,
        c.challengeCount,
        c.commentCount,
        c.precedentCount,
        c.voteScore,
        c.hiddenAt,
        c.hiddenReason,
        c.deletedAt,
        c.createdAt,
        c.updatedAt,
      );
    }

    const matches = db
      .prepare(
        `SELECT c.slug FROM cases_fts f
         JOIN cases c ON c.rowid = f.rowid
         WHERE cases_fts MATCH ?`,
      )
      .all('reconciler') as Array<{ slug: string }>;

    expect(matches.map((row) => row.slug)).toContain('multi-currency-invoice-reconciler-cli');

    db.prepare(`UPDATE cases SET title = ? WHERE slug = ?`).run(
      'Quantum invoice audit ledger',
      'multi-currency-invoice-reconciler-cli',
    );

    const oldMatch = db
      .prepare(`SELECT rowid FROM cases_fts WHERE cases_fts MATCH ?`)
      .all('reconciler');

    expect(oldMatch).toHaveLength(0);

    const newMatch = db
      .prepare(
        `SELECT c.slug FROM cases_fts f JOIN cases c ON c.rowid = f.rowid WHERE cases_fts MATCH ?`,
      )
      .all('quantum') as Array<{ slug: string }>;

    expect(newMatch.map((row) => row.slug)).toEqual(['multi-currency-invoice-reconciler-cli']);

    db.prepare(`DELETE FROM cases WHERE slug = ?`).run('multi-currency-invoice-reconciler-cli');

    const afterDelete = db
      .prepare(`SELECT rowid FROM cases_fts WHERE cases_fts MATCH ?`)
      .all('quantum');

    expect(afterDelete).toHaveLength(0);

    const sampleAuthor = seed.users[0]!;

    expect(() =>
      insertCase.run(
        'bad_case',
        'bad-case',
        sampleAuthor.id,
        'Bad lifecycle case',
        'Should fail CHECK constraint on lifecycle_state.',
        'Developers',
        'devtools',
        '{}',
        'body',
        'BOGUS_STATE',
        'UNVERIFIED',
        0,
        0,
        0,
        0,
        50,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        null,
        null,
        null,
        Date.now(),
        Date.now(),
      ),
    ).toThrow();

    expect(() =>
      db
        .prepare(
          `INSERT INTO daily_budgets (date_utc, resource, used_count, updated_at)
           VALUES ('2026-12-21', 'invalid_resource', 1, ?)`,
        )
        .run(Date.now()),
    ).toThrow();

    expect(() =>
      db
        .prepare(
          `INSERT INTO challenges (id, case_id, author_id, basis, risk_code, severity, rationale, linked_exhibit_ids_json, status, created_at)
           VALUES ('bad_chl', ?, ?, 'RUMOR', 'RISK', 'HIGH', 'Invalid basis must fail check.', '[]', 'OPEN', ?)`,
        )
        .run(seed.cases[1]!.id, sampleAuthor.id, Date.now()),
    ).toThrow();
  });
});

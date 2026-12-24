// @vitest-environment node
import { readFileSync, readdirSync } from 'node:fs';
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
import { buildSeedSql } from './seed-sql.ts';
import { buildSeedData } from './seed.ts';

const MIGRATIONS_DIR = resolve(import.meta.dirname, 'migrations');

function createMigratedDatabase() {
  const db = new DatabaseSync(':memory:');

  db.exec('PRAGMA foreign_keys = ON;');

  const files = readdirSync(MIGRATIONS_DIR)
    .filter((name) => name.endsWith('.sql'))
    .sort();

  for (const file of files) {
    const sql = readFileSync(resolve(MIGRATIONS_DIR, file), 'utf8');

    db.exec(sql);
  }

  return db;
}

describe('schema exports', () => {
  it('exposes Better Auth, operational, and domain tables', () => {
    expect(schema.user).toBeDefined();
    expect(schema.session).toBeDefined();
    expect(schema.account).toBeDefined();
    expect(schema.verification).toBeDefined();
    expect(schema.apikey).toBeDefined();
    expect(schema.rateLimit).toBeDefined();
    expect(schema.rateLimitBuckets).toBeDefined();
    expect(schema.dailyBudgets).toBeDefined();
    expect(schema.exhibitUrlCache).toBeDefined();
    expect(schema.cases).toBeDefined();
    expect(schema.exhibits).toBeDefined();
    expect(schema.challenges).toBeDefined();
    expect(schema.evaluations).toBeDefined();
    expect(schema.panelRuns).toBeDefined();
    expect(schema.comments).toBeDefined();
    expect(schema.precedents).toBeDefined();
    expect(schema.caseVotes).toBeDefined();
    expect(schema.reputationEvents).toBeDefined();

    expect(schema.cases.dismissReason).toBeDefined();
    expect(schema.cases.editedAt).toBeDefined();
    expect(schema.exhibits.excerptMatchStatus).toBeDefined();
    expect(schema.exhibits.excerptMatchScore).toBeDefined();
    expect(schema.exhibits.fetchedPreview).toBeDefined();
    expect(schema.exhibits.verificationNote).toBeDefined();
    expect(schema.exhibitUrlCache.fetchSource).toBeDefined();
    expect(schema.precedents.verificationStatus).toBeDefined();
    expect(schema.precedents.verifiedBy).toBeDefined();
    expect(schema.precedents.verifiedAt).toBeDefined();
    expect(schema.evaluations.panelRunId).toBeDefined();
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

    for (const seededUser of seed.users) {
      const eventSum = seed.reputationEvents
        .filter((event) => event.userId === seededUser.id)
        .reduce((sum, event) => sum + event.delta, 0);

      expect(seededUser.reputationScore).toBe(eventSum);
    }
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
  it('loads all 9 seeded tables via buildSeedSql and enforces FTS5 sync and CHECK constraints', () => {
    const db = createMigratedDatabase();

    const seed = buildSeedData();

    db.exec(buildSeedSql());

    const countRow = (table: string) =>
      (db.prepare(`SELECT COUNT(*) AS n FROM \`${table}\``).get() as { n: number }).n;

    expect(countRow('user')).toBe(seed.users.length);
    expect(countRow('cases')).toBe(seed.cases.length);
    expect(countRow('cases_fts')).toBe(seed.cases.length);
    expect(countRow('exhibits')).toBe(seed.exhibits.length);
    expect(countRow('challenges')).toBe(seed.challenges.length);
    expect(countRow('evaluations')).toBe(seed.evaluations.length);
    expect(countRow('comments')).toBe(seed.comments.length);
    expect(countRow('precedents')).toBe(seed.precedents.length);
    expect(countRow('case_votes')).toBe(seed.caseVotes.length);
    expect(countRow('reputation_events')).toBe(seed.reputationEvents.length);
    expect(countRow('rate_limit')).toBe(0);

    const apiKeyIndexes = db.prepare(`PRAGMA index_list('apikey')`).all() as Array<{
      name: string;
    }>;

    expect(apiKeyIndexes.map((idx) => idx.name)).toContain('apikey_config_id_idx');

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

    const sampleCaseId = seed.cases[0]!.id;

    const now = Date.now();

    expect(() =>
      db
        .prepare(
          `INSERT INTO cases (
            id, slug, author_id, title, one_liner, target_persona, category, body_json, body_text,
            lifecycle_state, quality_tier, created_at, updated_at
          ) VALUES ('bad_lifecycle', 'bad-lifecycle', ?, 'Bad case', 'Invalid lifecycle state test.', 'Devs', 'devtools', '{}', 'body', 'BOGUS_STATE', 'UNVERIFIED', ?, ?)`,
        )
        .run(sampleAuthor.id, now, now),
    ).toThrow();

    expect(() =>
      db
        .prepare(
          `INSERT INTO cases (
            id, slug, author_id, title, one_liner, target_persona, category, body_json, body_text,
            lifecycle_state, quality_tier, created_at, updated_at
          ) VALUES ('bad_tier', 'bad-tier', ?, 'Bad tier', 'Invalid quality tier test.', 'Devs', 'devtools', '{}', 'body', 'FILED', 'GOLD', ?, ?)`,
        )
        .run(sampleAuthor.id, now, now),
    ).toThrow();

    expect(() =>
      db
        .prepare(
          `INSERT INTO exhibits (id, case_id, author_id, signal_type, source_url, excerpt_text, snapshot_sha256, verification_status, captured_at, created_at)
           VALUES ('bad_exh', ?, ?, 'OPEN_ISSUE', 'https://example.org', 'Bad verification status.', '${'a'.repeat(64)}', 'MAYBE', ?, ?)`,
        )
        .run(sampleCaseId, sampleAuthor.id, now, now),
    ).toThrow();

    expect(() =>
      db
        .prepare(
          `INSERT INTO challenges (id, case_id, author_id, basis, risk_code, severity, rationale, linked_exhibit_ids_json, status, created_at)
           VALUES ('bad_basis', ?, ?, 'RUMOR', 'RISK', 'HIGH', 'Invalid basis must fail check.', '[]', 'OPEN', ?)`,
        )
        .run(sampleCaseId, sampleAuthor.id, now),
    ).toThrow();

    expect(() =>
      db
        .prepare(
          `INSERT INTO challenges (id, case_id, author_id, basis, risk_code, severity, rationale, linked_exhibit_ids_json, status, created_at)
           VALUES ('bad_status', ?, ?, 'HYPOTHESIS', 'RISK', 'HIGH', 'Invalid status must fail check.', '[]', 'IGNORED', ?)`,
        )
        .run(sampleCaseId, sampleAuthor.id, now),
    ).toThrow();

    expect(() =>
      db
        .prepare(
          `INSERT INTO precedents (id, case_id, author_id, name, outcome, summary, created_at)
           VALUES ('bad_prc', ?, ?, 'bad-precedent', 'ABANDONED', 'Invalid outcome must fail check.', ?)`,
        )
        .run(sampleCaseId, sampleAuthor.id, now),
    ).toThrow();

    expect(() =>
      db
        .prepare(
          `INSERT INTO daily_budgets (date_utc, resource, used_count, updated_at)
           VALUES ('2026-12-21', 'invalid_resource', 1, ?)`,
        )
        .run(now),
    ).toThrow();

    expect(() =>
      db
        .prepare(
          `INSERT INTO case_votes (case_id, user_id, value, created_at)
           VALUES (?, ?, 5, ?)`,
        )
        .run(sampleCaseId, seed.users[2]!.id, now),
    ).toThrow();

    const verifiedExhibits = db
      .prepare(
        `SELECT DISTINCT excerpt_match_status AS s FROM exhibits WHERE verification_status = 'VERIFIED'`,
      )
      .all() as Array<{ s: string }>;

    expect(verifiedExhibits).toEqual([{ s: 'EXACT' }]);

    const verifiedPrecedents = db
      .prepare(`SELECT DISTINCT verification_status AS s FROM precedents`)
      .all() as Array<{ s: string }>;

    expect(verifiedPrecedents).toEqual([{ s: 'VERIFIED' }]);

    const dismissedCase = db
      .prepare(`SELECT dismiss_reason FROM cases WHERE id = 'case_ai_commit'`)
      .get() as { dismiss_reason: string | null };

    expect(dismissedCase.dismiss_reason).toBeTruthy();
  });
});

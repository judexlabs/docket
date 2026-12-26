// @vitest-environment node
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vite-plus/test';
import * as schema from './schema.ts';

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

describe('0000_init.sql and schema migrations', () => {
  it('enforces FTS5 sync triggers, apikey index, and SQLite CHECK constraints', () => {
    const db = createMigratedDatabase();

    const now = Date.now();

    const countRow = (table: string) =>
      (db.prepare(`SELECT COUNT(*) AS n FROM \`${table}\``).get() as { n: number }).n;

    expect(countRow('rate_limit')).toBe(0);

    const apiKeyIndexes = db.prepare(`PRAGMA index_list('apikey')`).all() as Array<{
      name: string;
    }>;

    expect(apiKeyIndexes.map((idx) => idx.name)).toContain('apikey_config_id_idx');

    const insertUser = db.prepare(
      `INSERT INTO user (id, name, email, handle, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
    );

    insertUser.run('u_author', 'Test Author', 'author@example.org', 'test-author', now, now);

    insertUser.run('u_voter', 'Test Voter', 'voter@example.org', 'test-voter', now, now);

    db.prepare(
      `INSERT INTO cases (
        id, slug, author_id, title, one_liner, target_persona, category, body_json, body_text,
        lifecycle_state, quality_tier, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'case_fts_1',
      'invoice-reconciler-check',
      'u_author',
      'Invoice reconciler CLI',
      'Matches PDF invoices to CSV exports.',
      'Solo consultants',
      'devtools',
      '{"type":"doc","content":[]}',
      'Manual reconciliation takes hours every week.',
      'FILED',
      'UNVERIFIED',
      now,
      now,
    );

    const matches = db
      .prepare(
        `SELECT c.slug FROM cases_fts f
         JOIN cases c ON c.rowid = f.rowid
         WHERE cases_fts MATCH ?`,
      )
      .all('reconciler') as Array<{ slug: string }>;

    expect(matches.map((row) => row.slug)).toEqual(['invoice-reconciler-check']);

    db.prepare(`UPDATE cases SET title = ? WHERE slug = ?`).run(
      'Quantum invoice audit ledger',
      'invoice-reconciler-check',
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

    expect(newMatch.map((row) => row.slug)).toEqual(['invoice-reconciler-check']);

    expect(() =>
      db
        .prepare(
          `INSERT INTO cases (
            id, slug, author_id, title, one_liner, target_persona, category, body_json, body_text,
            lifecycle_state, quality_tier, created_at, updated_at
          ) VALUES ('bad_lifecycle', 'bad-lifecycle', 'u_author', 'Bad case', 'Invalid lifecycle state test.', 'Devs', 'devtools', '{}', 'body', 'BOGUS_STATE', 'UNVERIFIED', ?, ?)`,
        )
        .run(now, now),
    ).toThrow();

    expect(() =>
      db
        .prepare(
          `INSERT INTO cases (
            id, slug, author_id, title, one_liner, target_persona, category, body_json, body_text,
            lifecycle_state, quality_tier, created_at, updated_at
          ) VALUES ('bad_tier', 'bad-tier', 'u_author', 'Bad tier', 'Invalid quality tier test.', 'Devs', 'devtools', '{}', 'body', 'FILED', 'GOLD', ?, ?)`,
        )
        .run(now, now),
    ).toThrow();

    expect(() =>
      db
        .prepare(
          `INSERT INTO exhibits (id, case_id, author_id, signal_type, source_url, excerpt_text, snapshot_sha256, verification_status, captured_at, created_at)
           VALUES ('bad_exh', 'case_fts_1', 'u_author', 'OPEN_ISSUE', 'https://example.org', 'Bad verification status.', '${'a'.repeat(64)}', 'MAYBE', ?, ?)`,
        )
        .run(now, now),
    ).toThrow();

    expect(() =>
      db
        .prepare(
          `INSERT INTO challenges (id, case_id, author_id, basis, risk_code, severity, rationale, linked_exhibit_ids_json, status, created_at)
           VALUES ('bad_basis', 'case_fts_1', 'u_author', 'RUMOR', 'RISK', 'HIGH', 'Invalid basis must fail check.', '[]', 'OPEN', ?)`,
        )
        .run(now),
    ).toThrow();

    expect(() =>
      db
        .prepare(
          `INSERT INTO challenges (id, case_id, author_id, basis, risk_code, severity, rationale, linked_exhibit_ids_json, status, created_at)
           VALUES ('bad_status', 'case_fts_1', 'u_author', 'HYPOTHESIS', 'RISK', 'HIGH', 'Invalid status must fail check.', '[]', 'IGNORED', ?)`,
        )
        .run(now),
    ).toThrow();

    expect(() =>
      db
        .prepare(
          `INSERT INTO precedents (id, case_id, author_id, name, outcome, summary, created_at)
           VALUES ('bad_prc', 'case_fts_1', 'u_author', 'bad-precedent', 'ABANDONED', 'Invalid outcome must fail check.', ?)`,
        )
        .run(now),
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
           VALUES ('case_fts_1', 'u_voter', 5, ?)`,
        )
        .run(now),
    ).toThrow();

    db.prepare(`DELETE FROM cases WHERE slug = ?`).run('invoice-reconciler-check');

    const afterDelete = db
      .prepare(`SELECT rowid FROM cases_fts WHERE cases_fts MATCH ?`)
      .all('quantum');

    expect(afterDelete).toHaveLength(0);
  });
});

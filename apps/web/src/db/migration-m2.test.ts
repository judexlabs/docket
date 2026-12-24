// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vite-plus/test';

const MIGRATIONS_DIR = resolve(import.meta.dirname, 'migrations');

describe('0002_m2_trust_and_evals.sql migration', () => {
  it('backfills legacy rows, creates panel_runs + 12 indexes, and enforces CHECK/FK rules', () => {
    const db = new DatabaseSync(':memory:');

    db.exec('PRAGMA foreign_keys = ON;');

    db.exec(readFileSync(resolve(MIGRATIONS_DIR, '0000_init.sql'), 'utf8'));

    db.exec(readFileSync(resolve(MIGRATIONS_DIR, '0001_auth_parity.sql'), 'utf8'));

    const now = Date.now();

    db.prepare(
      `INSERT INTO user (id, name, email, handle, created_at, updated_at) VALUES ('u1', 'U1', 'u1@e.org', 'u1', ?, ?)`,
    ).run(now, now);

    db.prepare(
      `INSERT INTO cases (id, slug, author_id, title, one_liner, target_persona, category, body_json, body_text, created_at, updated_at) VALUES ('c1', 'c1', 'u1', 'T', 'O', 'P', 'devtools', '{}', 'b', ?, ?)`,
    ).run(now, now);

    for (const [id, status] of [
      ['e_v', 'VERIFIED'],
      ['e_u', 'UNVERIFIED'],
      ['e_p', 'PENDING'],
    ] as const) {
      db.prepare(
        `INSERT INTO exhibits (id, case_id, author_id, signal_type, source_url, excerpt_text, snapshot_sha256, verification_status, captured_at, created_at) VALUES (?, 'c1', 'u1', 'OPEN_ISSUE', 'https://example.org', 'ex', ?, ?, ?, ?)`,
      ).run(id, 'a'.repeat(64), status, now, now);
    }

    db.prepare(
      `INSERT INTO precedents (id, case_id, author_id, name, outcome, summary, created_at) VALUES ('p1', 'c1', 'u1', 'prev', 'SHIPPED_ACTIVE', 'sum', ?)`,
    ).run(now);

    db.exec(readFileSync(resolve(MIGRATIONS_DIR, '0002_m2_trust_and_evals.sql'), 'utf8'));

    const exhRows = db
      .prepare(`SELECT id, excerpt_match_status FROM exhibits ORDER BY id`)
      .all() as Array<{ id: string; excerpt_match_status: string }>;

    expect(exhRows).toEqual([
      { id: 'e_p', excerpt_match_status: 'PENDING' },
      { id: 'e_u', excerpt_match_status: 'UNCHECKED' },
      { id: 'e_v', excerpt_match_status: 'EXACT' },
    ]);

    const precRow = db
      .prepare(`SELECT verification_status FROM precedents WHERE id = 'p1'`)
      .get() as { verification_status: string };

    expect(precRow.verification_status).toBe('VERIFIED');

    db.prepare(
      `INSERT INTO panel_runs (id, case_id, triggered_by, status, consensus_verdict, created_at) VALUES ('pr1', 'c1', 'u1', 'COMPLETED', 'VIABLE', ?)`,
    ).run(now);

    db.prepare(
      `INSERT INTO evaluations (id, case_id, panel_role, model_id, verdict, scores_json, kill_criteria_json, evidence_ledger_json, summary, openui_spec, created_at, panel_run_id) VALUES ('ev1', 'c1', 'INTAKE_TRIAGE', 'm', 'VIABLE', '{}', '[]', '[]', 's', '{}', ?, 'pr1')`,
    ).run(now);

    db.prepare(`DELETE FROM panel_runs WHERE id = 'pr1'`).run();

    const evalRow = db.prepare(`SELECT panel_run_id FROM evaluations WHERE id = 'ev1'`).get() as {
      panel_run_id: string | null;
    };

    expect(evalRow.panel_run_id).toBeNull();

    expect(() =>
      db
        .prepare(
          `INSERT INTO panel_runs (id, case_id, triggered_by, status, created_at) VALUES ('pr_bad', 'c1', 'u1', 'CANCELLED', ?)`,
        )
        .run(now),
    ).toThrow();

    expect(() =>
      db
        .prepare(
          `INSERT INTO panel_runs (id, case_id, triggered_by, consensus_verdict, created_at) VALUES ('pr_bad2', 'c1', 'u1', 'BOGUS', ?)`,
        )
        .run(now),
    ).toThrow();

    expect(() =>
      db
        .prepare(
          `INSERT INTO exhibits (id, case_id, author_id, signal_type, source_url, excerpt_text, snapshot_sha256, excerpt_match_status, captured_at, created_at) VALUES ('e_bad', 'c1', 'u1', 'OPEN_ISSUE', 'https://example.org', 'x', ?, 'BAD', ?, ?)`,
        )
        .run('a'.repeat(64), now, now),
    ).toThrow();

    expect(() =>
      db
        .prepare(
          `INSERT INTO exhibit_url_cache (normalized_url_hash, normalized_url, snapshot_sha256, excerpt_preview, verification_status, expires_at, created_at, fetch_source) VALUES ('h', 'https://e.org', ?, 'p', 'VERIFIED', ?, ?, 'crawl')`,
        )
        .run('a'.repeat(64), now, now),
    ).toThrow();

    expect(() =>
      db
        .prepare(
          `INSERT INTO precedents (id, case_id, author_id, name, outcome, summary, verification_status, created_at) VALUES ('p_bad', 'c1', 'u1', 'n', 'SHIPPED_ACTIVE', 's', 'APPROVED', ?)`,
        )
        .run(now),
    ).toThrow();

    const indexes = new Set(
      (
        db.prepare(`SELECT name FROM sqlite_master WHERE type = 'index'`).all() as Array<{
          name: string;
        }>
      ).map((r) => r.name),
    );

    for (const name of [
      'cases_lifecycle_score_id_idx',
      'cases_lifecycle_updated_id_idx',
      'cases_author_created_idx',
      'exhibits_status_created_idx',
      'exhibits_author_created_idx',
      'challenges_author_created_idx',
      'precedents_status_created_idx',
      'precedents_author_created_idx',
      'panel_runs_case_created_idx',
      'evaluations_panel_run_idx',
      'rate_limit_buckets_window_idx',
      'reputation_events_lookup_idx',
    ]) {
      expect(indexes.has(name)).toBe(true);
    }

    const repIdx = (
      db.prepare(`PRAGMA index_list('reputation_events')`).all() as Array<{
        name: string;
        unique: number;
      }>
    ).find((r) => r.name === 'reputation_events_lookup_idx');

    expect(repIdx?.unique).toBe(0);
  });
});

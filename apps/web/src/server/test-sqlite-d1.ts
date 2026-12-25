import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { D1Database } from '@cloudflare/workers-types';

const MIGRATIONS_DIR = resolve(import.meta.dirname, '../db/migrations');

const statementRunners = new WeakMap<object, () => unknown>();

function createPreparedStatement(sqlite: DatabaseSync, query: string, boundValues: unknown[] = []) {
  const params = () => boundValues as SQLInputValue[];

  const executeSync = () => {
    const stmt = sqlite.prepare(query);

    if (stmt.columns().length > 0) {
      const rows = stmt.all(...params()) as Record<string, unknown>[];

      return {
        results: rows,
        success: true,
        meta: {
          duration: 0,
          changes: 0,
          last_row_id: 0,
          changed_db: false,
          size_after: 0,
          rows_read: rows.length,
          rows_written: 0,
        },
      };
    }

    const result = stmt.run(...params());

    return {
      results: [],
      success: true,
      meta: {
        duration: 0,
        changes: Number(result.changes),
        last_row_id: Number(result.lastInsertRowid),
        changed_db: Number(result.changes) > 0,
        size_after: 0,
        rows_read: 0,
        rows_written: Number(result.changes),
      },
    };
  };

  const prepared = {
    bind(...values: unknown[]) {
      return createPreparedStatement(sqlite, query, values);
    },
    async all<T = Record<string, unknown>>() {
      const stmt = sqlite.prepare(query);

      const rows = stmt.all(...params()) as T[];

      return {
        results: rows,
        success: true,
        meta: {
          duration: 0,
          changes: 0,
          last_row_id: 0,
          changed_db: false,
          size_after: 0,
          rows_read: rows.length,
          rows_written: 0,
        },
      };
    },
    async first<T = Record<string, unknown>>(colName?: string) {
      const stmt = sqlite.prepare(query);

      const row = stmt.get(...params()) as Record<string, unknown> | undefined;

      if (!row) {
        return null;
      }

      if (colName !== undefined) {
        return (row[colName] ?? null) as T;
      }

      return row as T;
    },
    async raw<T = unknown[]>(options?: { columnNames?: boolean }) {
      const stmt = sqlite.prepare(query);

      stmt.setReturnArrays(true);

      const rows = stmt.all(...params()) as unknown as unknown[][];

      if (options?.columnNames) {
        const columns = stmt.columns().map((col) => col.name);

        return [columns, ...rows] as T[];
      }

      return rows as T[];
    },
    async run() {
      const stmt = sqlite.prepare(query);

      const result = stmt.run(...params());

      return {
        results: [],
        success: true,
        meta: {
          duration: 0,
          changes: Number(result.changes),
          last_row_id: Number(result.lastInsertRowid),
          changed_db: Number(result.changes) > 0,
          size_after: 0,
          rows_read: 0,
          rows_written: Number(result.changes),
        },
      };
    },
  };

  statementRunners.set(prepared, executeSync);

  return prepared;
}

export function createTestD1() {
  const sqlite = new DatabaseSync(':memory:');

  sqlite.exec('PRAGMA foreign_keys = ON;');

  const files = readdirSync(MIGRATIONS_DIR)
    .filter((name) => name.endsWith('.sql'))
    .sort();

  for (const file of files) {
    const sql = readFileSync(resolve(MIGRATIONS_DIR, file), 'utf8');

    sqlite.exec(sql);
  }

  const d1 = {
    prepare(query: string) {
      return createPreparedStatement(sqlite, query);
    },
    async batch<T = unknown>(statements: Array<{ all: () => Promise<T> }>) {
      const allSync = statements.every((stmt) => statementRunners.has(stmt));

      sqlite.exec('BEGIN IMMEDIATE;');

      try {
        const results: T[] = [];

        for (const stmt of statements) {
          const runner = allSync ? statementRunners.get(stmt) : undefined;

          results.push(runner ? (runner() as T) : await stmt.all());
        }

        sqlite.exec('COMMIT;');

        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK;');

        throw error;
      }
    },
    async exec(query: string) {
      sqlite.exec(query);

      return { count: 1, duration: 0 };
    },
    withSession() {
      return d1;
    },
  } as unknown as D1Database;

  return { sqlite, d1 };
}

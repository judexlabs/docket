// @vitest-environment node
import { describe, expect, it } from 'vite-plus/test';
import { createDb } from '../db/index.ts';
import { getUtcDateKey, tryConsumeDailyBudget } from './budgets.ts';
import { createTestD1 } from './test-sqlite-d1.ts';

describe('tryConsumeDailyBudget', () => {
  it('enforces exact maxDaily ceiling without throwing when exhausted', async () => {
    const { d1 } = createTestD1();

    const db = createDb(d1);

    const dateUtc = '2026-12-21';

    const r1 = await tryConsumeDailyBudget(db, 'browser_run', 2, dateUtc);

    const r2 = await tryConsumeDailyBudget(db, 'browser_run', 2, dateUtc);

    const r3 = await tryConsumeDailyBudget(db, 'browser_run', 2, dateUtc);

    expect(r1).toEqual({ allowed: true, used: 1, limit: 2 });
    expect(r2).toEqual({ allowed: true, used: 2, limit: 2 });
    expect(r3).toEqual({ allowed: false, used: 2, limit: 2 });
  });

  it('enforces exact ceiling under concurrent bursts', async () => {
    const { d1 } = createTestD1();

    const db = createDb(d1);

    const results = await Promise.all(
      Array.from({ length: 10 }, () => tryConsumeDailyBudget(db, 'ai_eval', 3, '2026-12-21')),
    );

    expect(results.filter((result) => result.allowed)).toHaveLength(3);
    expect(results.filter((result) => !result.allowed)).toHaveLength(7);
  });

  it('resets budget on the next UTC date and isolates resources', async () => {
    const { d1 } = createTestD1();

    const db = createDb(d1);

    const dayOne = '2026-12-21';

    const dayTwo = '2026-12-22';

    expect(await tryConsumeDailyBudget(db, 'workflow_run', 1, dayOne)).toEqual({
      allowed: true,
      used: 1,
      limit: 1,
    });

    expect(await tryConsumeDailyBudget(db, 'workflow_run', 1, dayOne)).toEqual({
      allowed: false,
      used: 1,
      limit: 1,
    });

    expect(await tryConsumeDailyBudget(db, 'ai_copilot', 1, dayOne)).toEqual({
      allowed: true,
      used: 1,
      limit: 1,
    });

    expect(await tryConsumeDailyBudget(db, 'workflow_run', 1, dayTwo)).toEqual({
      allowed: true,
      used: 1,
      limit: 1,
    });
  });

  it('returns disallowed zero-limit result when maxDaily is zero or negative', async () => {
    const { d1 } = createTestD1();

    const db = createDb(d1);

    expect(await tryConsumeDailyBudget(db, 'browser_run', 0, '2026-12-21')).toEqual({
      allowed: false,
      used: 0,
      limit: 0,
    });

    expect(await tryConsumeDailyBudget(db, 'browser_run', -5, '2026-12-21')).toEqual({
      allowed: false,
      used: 0,
      limit: 0,
    });
  });

  it('formats UTC date keys as YYYY-MM-DD', () => {
    expect(getUtcDateKey(new Date('2026-12-21T23:59:59.000Z'))).toBe('2026-12-21');
    expect(getUtcDateKey(new Date('2026-12-22T00:00:00.000Z'))).toBe('2026-12-22');
  });
});

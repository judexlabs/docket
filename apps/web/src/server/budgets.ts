import { and, eq, sql } from 'drizzle-orm';
import type { DocketDb } from '../db/index.ts';
import { dailyBudgets } from '../db/schema.ts';

export type BudgetResource = 'ai_eval' | 'ai_copilot' | 'browser_run' | 'workflow_run';

export interface DailyBudgetResult {
  allowed: boolean;
  used: number;
  limit: number;
}

export function getUtcDateKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

export async function getDailyBudgetUsed(
  db: DocketDb,
  resource: BudgetResource,
  dateUtc = getUtcDateKey(),
) {
  const [existing] = await db
    .select({ usedCount: dailyBudgets.usedCount })
    .from(dailyBudgets)
    .where(and(eq(dailyBudgets.dateUtc, dateUtc), eq(dailyBudgets.resource, resource)))
    .limit(1);

  return existing?.usedCount ?? 0;
}

export async function tryConsumeDailyBudget(
  db: DocketDb,
  resource: BudgetResource,
  maxDaily: number,
  dateUtc = getUtcDateKey(),
  amount = 1,
) {
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new RangeError('amount must be a positive safe integer.');
  }

  if (!Number.isSafeInteger(maxDaily) || maxDaily <= 0) {
    return { allowed: false, used: 0, limit: 0 } satisfies DailyBudgetResult;
  }

  if (amount > maxDaily) {
    const used = await getDailyBudgetUsed(db, resource, dateUtc);

    return { allowed: false, used, limit: maxDaily } satisfies DailyBudgetResult;
  }

  const now = Date.now();

  const rows = await db
    .insert(dailyBudgets)
    .values({
      dateUtc,
      resource,
      usedCount: amount,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [dailyBudgets.dateUtc, dailyBudgets.resource],
      set: {
        usedCount: sql`${dailyBudgets.usedCount} + ${amount}`,
        updatedAt: now,
      },
      setWhere: sql`${dailyBudgets.usedCount} + ${amount} <= ${maxDaily}`,
    })
    .returning({ usedCount: dailyBudgets.usedCount });

  const updated = rows[0];

  if (updated) {
    return {
      allowed: true,
      used: updated.usedCount,
      limit: maxDaily,
    } satisfies DailyBudgetResult;
  }

  const [existing] = await db
    .select({ usedCount: dailyBudgets.usedCount })
    .from(dailyBudgets)
    .where(and(eq(dailyBudgets.dateUtc, dateUtc), eq(dailyBudgets.resource, resource)))
    .limit(1);

  return {
    allowed: false,
    used: existing?.usedCount ?? maxDaily,
    limit: maxDaily,
  } satisfies DailyBudgetResult;
}

import { and, inArray, lt, sql } from 'drizzle-orm';
import type { DocketDb } from '../../db/index.ts';
import { dailyBudgets, exhibitUrlCache, panelRuns, rateLimitBuckets } from '../../db/schema.ts';
import { getUtcDateKey } from '../budgets.ts';

const ONE_HOUR_MS = 60 * 60 * 1000;

const SEVEN_DAYS_MS = 7 * 24 * ONE_HOUR_MS;

const NINETY_DAYS_MS = 90 * 24 * ONE_HOUR_MS;

const STUCK_PANEL_RUN_ERROR = 'Timed out during background panel review.';

export interface DailyMaintenanceResult {
  expiredUrlCacheDeleted: number;
  staleRateLimitsDeleted: number;
  staleBudgetsDeleted: number;
  stuckPanelRunsClosed: number;
}

export async function runDailyMaintenance(db: DocketDb, nowMs = Date.now()) {
  const rateLimitCutoffMs = nowMs - SEVEN_DAYS_MS;

  const budgetCutoffDateUtc = getUtcDateKey(new Date(nowMs - NINETY_DAYS_MS));

  const stuckPanelCutoffMs = nowMs - ONE_HOUR_MS;

  const expiredUrlCacheRows = await db
    .delete(exhibitUrlCache)
    .where(lt(exhibitUrlCache.expiresAt, nowMs))
    .returning({ hash: exhibitUrlCache.normalizedUrlHash });

  const staleRateLimitRows = await db
    .delete(rateLimitBuckets)
    .where(lt(rateLimitBuckets.windowStart, rateLimitCutoffMs))
    .returning({ userId: rateLimitBuckets.userId });

  const staleBudgetRows = await db
    .delete(dailyBudgets)
    .where(lt(dailyBudgets.dateUtc, budgetCutoffDateUtc))
    .returning({ dateUtc: dailyBudgets.dateUtc });

  const stuckPanelRows = await db
    .update(panelRuns)
    .set({
      status: sql`CASE WHEN ${panelRuns.seatsCompleted} > 0 THEN 'PARTIAL' ELSE 'FAILED' END`,
      completedAt: nowMs,
      errorMessage: sql`COALESCE(${panelRuns.errorMessage}, ${STUCK_PANEL_RUN_ERROR})`,
    })
    .where(
      and(
        inArray(panelRuns.status, ['QUEUED', 'RUNNING']),
        lt(panelRuns.createdAt, stuckPanelCutoffMs),
      ),
    )
    .returning({ id: panelRuns.id });

  return {
    expiredUrlCacheDeleted: expiredUrlCacheRows.length,
    staleRateLimitsDeleted: staleRateLimitRows.length,
    staleBudgetsDeleted: staleBudgetRows.length,
    stuckPanelRunsClosed: stuckPanelRows.length,
  } satisfies DailyMaintenanceResult;
}

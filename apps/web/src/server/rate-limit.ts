import { sql } from 'drizzle-orm';
import type { DocketDb } from '../db/index.ts';
import { rateLimitBuckets } from '../db/schema.ts';

export type RateLimitAction =
  | 'case:create'
  | 'case:transition'
  | 'exhibit:add'
  | 'challenge:add'
  | 'comment:add'
  | 'precedent:add'
  | 'vote'
  | 'eval:trigger'
  | 'eval:persist'
  | 'panel:trigger'
  | 'ai:draft'
  | 'ai:copilot'
  | 'api_key:create'
  | 'browser_run'
  | 'mcp:write';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
}

export async function consumeRateLimit(
  db: DocketDb,
  opts: {
    userId: string;
    action: RateLimitAction;
    limit: number;
    windowSeconds: number;
    nowMs?: number;
  },
) {
  if (!Number.isSafeInteger(opts.windowSeconds) || opts.windowSeconds <= 0) {
    throw new RangeError('windowSeconds must be a positive safe integer.');
  }

  const now = opts.nowMs ?? Date.now();

  const windowMs = opts.windowSeconds * 1000;

  const windowStart = Math.floor(now / windowMs) * windowMs;

  const resetAt = windowStart + windowMs;

  if (!Number.isSafeInteger(opts.limit) || opts.limit <= 0) {
    return { allowed: false, remaining: 0, resetAt } satisfies RateLimitResult;
  }

  const rows = await db
    .insert(rateLimitBuckets)
    .values({
      userId: opts.userId,
      action: opts.action,
      windowStart,
      count: 1,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [rateLimitBuckets.userId, rateLimitBuckets.action, rateLimitBuckets.windowStart],
      set: {
        count: sql`${rateLimitBuckets.count} + 1`,
        updatedAt: now,
      },
      setWhere: sql`${rateLimitBuckets.count} < ${opts.limit}`,
    })
    .returning({ count: rateLimitBuckets.count });

  const row = rows[0];

  if (!row) {
    return { allowed: false, remaining: 0, resetAt } satisfies RateLimitResult;
  }

  return {
    allowed: true,
    remaining: Math.max(0, opts.limit - row.count),
    resetAt,
  } satisfies RateLimitResult;
}

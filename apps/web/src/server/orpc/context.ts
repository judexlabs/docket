import type { ExecutionContext } from '@cloudflare/workers-types';
import type { ApiKeyScope } from '@judexlabs/docket-protocol';
import { ORPCError, os } from '@orpc/server';
import type { ResponseHeadersPluginContext } from '@orpc/server/plugins';
import type { DocketDb } from '../../db/index.ts';
import type { AuthActor } from '../auth-context.ts';
import { type DocketEnv, isFlagEnabled } from '../env.ts';
import { type RateLimitAction, consumeRateLimit } from '../rate-limit.ts';

export interface DocketRpcContext extends ResponseHeadersPluginContext {
  request: Request;
  env: DocketEnv;
  db: DocketDb;
  actor: AuthActor | null;
  hasCredentials?: boolean;
  banned?: boolean;
  ctx?: ExecutionContext;
}

export const publicProcedure = os.$context<DocketRpcContext>();

export const cachedPublicProcedure = publicProcedure.use(async ({ context, next }) => {
  const result = await next();

  if (!context.actor && !context.hasCredentials) {
    context.resHeaders?.set('Cache-Control', 'public, s-maxage=30, stale-while-revalidate=120');
  } else {
    context.resHeaders?.set('Cache-Control', 'private, no-store');
  }

  return result;
});

export const mutationProcedure = publicProcedure.use(({ context, next }) => {
  if (isFlagEnabled(context.env.MAINTENANCE_READ_ONLY, false)) {
    throw new ORPCError('SERVICE_UNAVAILABLE', {
      message: 'Docket is currently in read-only maintenance mode.',
    });
  }

  if (context.banned) {
    throw new ORPCError('FORBIDDEN', {
      message: 'Account is banned.',
    });
  }

  if (!context.actor) {
    throw new ORPCError('UNAUTHORIZED', {
      message: 'Authentication is required for this action.',
    });
  }

  return next({
    context: {
      actor: context.actor,
    },
  });
});

export async function enforceScopeAndRateLimit(
  context: DocketRpcContext & { actor: AuthActor },
  opts: {
    scope?: ApiKeyScope;
    action?: RateLimitAction;
    limit?: number;
    windowSeconds?: number;
    sessionOnly?: boolean;
  },
) {
  if (opts.sessionOnly && context.actor.via !== 'session') {
    throw new ORPCError('FORBIDDEN', {
      message: 'This action requires an authenticated browser session.',
    });
  }

  if (opts.scope && context.actor.via === 'api_key' && !context.actor.scopes.includes(opts.scope)) {
    throw new ORPCError('FORBIDDEN', {
      message: `API key is missing required scope: ${opts.scope}.`,
    });
  }

  if (opts.action && opts.limit !== undefined && opts.windowSeconds !== undefined) {
    const result = await consumeRateLimit(context.db, {
      userId: context.actor.user.id,
      action: opts.action,
      limit: opts.limit,
      windowSeconds: opts.windowSeconds,
    });

    if (!result.allowed) {
      throw new ORPCError('TOO_MANY_REQUESTS', {
        message: `Rate limit exceeded for ${opts.action}.`,
        data: { resetAt: result.resetAt },
      });
    }
  }
}

export function requireModOrAdmin(actor: AuthActor) {
  if (actor.user.role !== 'mod' && actor.user.role !== 'admin') {
    throw new ORPCError('FORBIDDEN', {
      message: 'Moderator or admin privileges are required.',
    });
  }

  return actor.user.role;
}

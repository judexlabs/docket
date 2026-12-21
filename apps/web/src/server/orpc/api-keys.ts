import { ApiKeyScopeSchema } from '@judexlabs/docket-protocol';
import { ORPCError } from '@orpc/server';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { apikey } from '../../db/schema.ts';
import { ALL_API_KEY_SCOPES, createAuth } from '../../lib/auth.ts';
import { enforceScopeAndRateLimit, mutationProcedure, publicProcedure } from './context.ts';

export const apiKeysRouter = {
  list: publicProcedure.input(z.object({}).default({})).handler(async ({ context }) => {
    if (context.banned) {
      throw new ORPCError('FORBIDDEN', {
        message: 'Account is banned.',
      });
    }

    if (!context.actor) {
      throw new ORPCError('UNAUTHORIZED', {
        message: 'Authentication is required to list API keys.',
      });
    }

    await enforceScopeAndRateLimit({ ...context, actor: context.actor }, { sessionOnly: true });

    const auth = createAuth(context.env, context.ctx, { includeOidc: false });

    const result = await auth.api.listApiKeys({
      headers: context.request.headers,
    });

    return {
      keys: result.apiKeys,
      total: result.total,
    };
  }),

  create: mutationProcedure
    .input(
      z.object({
        name: z.string().min(1).max(80),
        scopes: z
          .array(ApiKeyScopeSchema)
          .min(1)
          .default([...ALL_API_KEY_SCOPES]),
        expiresInSeconds: z.number().int().min(60).max(31_536_000).optional(),
      }),
    )
    .handler(async ({ input, context }) => {
      await enforceScopeAndRateLimit(context, {
        sessionOnly: true,
        action: 'api_key:create',
        limit: 10,
        windowSeconds: 86_400,
      });

      const auth = createAuth(context.env, context.ctx, { includeOidc: false });

      const uniqueScopes = [...new Set(input.scopes)];

      const created = await auth.api.createApiKey({
        body: {
          name: input.name.trim(),
          userId: context.actor.user.id,
          permissions: {
            docket: uniqueScopes,
          },
          expiresIn: input.expiresInSeconds,
        },
      });

      return created;
    }),

  revoke: mutationProcedure
    .input(z.object({ keyId: z.string().min(1) }))
    .handler(async ({ input, context }) => {
      await enforceScopeAndRateLimit(context, { sessionOnly: true });

      const [existing] = await context.db
        .select({ id: apikey.id })
        .from(apikey)
        .where(and(eq(apikey.id, input.keyId), eq(apikey.referenceId, context.actor.user.id)))
        .limit(1);

      if (!existing) {
        throw new ORPCError('NOT_FOUND', { message: 'API key not found.' });
      }

      const auth = createAuth(context.env, context.ctx, { includeOidc: false });

      return auth.api.deleteApiKey({
        headers: context.request.headers,
        body: { keyId: existing.id },
      });
    }),
};

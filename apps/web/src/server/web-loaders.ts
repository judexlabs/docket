import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import type { PublicAuthConfig } from './env.ts';
import { readDocketEnv } from './read-env.ts';

export interface ViewerInfo {
  id: string;
  name: string;
  email: string;
  handle: string;
  role: 'user' | 'mod' | 'admin';
  reputationScore: number;
  via: 'session' | 'api_key';
}

const ListInputSchema = z.object({
  sort: z.enum(['hot', 'top', 'challenged', 'kill_log', 'precedents', 'newest']).default('hot'),
  category: z.string().min(1).max(64).optional(),
  query: z.string().max(200).optional(),
  cursor: z.string().max(300).optional(),
  limit: z.number().int().min(1).max(50).optional(),
});

const SlugInputSchema = z.object({
  slug: z.string().min(1).max(200),
});

const HandleInputSchema = z.object({
  handle: z.string().min(1).max(64),
});

async function buildServerRpcBundle() {
  const [
    { env },
    { getRequest },
    { createRouterClient },
    dbMod,
    authCtxMod,
    execCtxMod,
    routerMod,
  ] = await Promise.all([
    import('cloudflare:workers'),
    import('@tanstack/react-start/server'),
    import('@orpc/server'),
    import('../db/index.ts'),
    import('./auth-context.ts'),
    import('./execution-context.ts'),
    import('./orpc/router.ts'),
  ]);

  const typedEnv = readDocketEnv(env);

  const request = getRequest();

  const ctx = execCtxMod.getExecutionContext();

  const actor = request ? await authCtxMod.resolveAuthActor(request, typedEnv, ctx) : null;

  const db = dbMod.createDb(typedEnv.DB);

  const client = createRouterClient(routerMod.appRouter, {
    context: {
      request: request ?? new Request('https://localhost/'),
      env: typedEnv,
      db,
      actor,
      ctx,
    },
  });

  const viewer: ViewerInfo | null = actor
    ? {
        id: actor.user.id,
        name: actor.user.name,
        email: actor.user.email,
        handle: actor.user.handle,
        role: actor.user.role,
        reputationScore: actor.user.reputationScore,
        via: actor.via,
      }
    : null;

  return { client, viewer, typedEnv };
}

export const loadCasesList = createServerFn({ method: 'GET' })
  .validator(ListInputSchema)
  .handler(async ({ data }) => {
    const { client } = await buildServerRpcBundle();

    return client.cases.list(data);
  });

export const loadCaseBySlug = createServerFn({ method: 'GET' })
  .validator(SlugInputSchema)
  .handler(async ({ data }) => {
    const { client, viewer } = await buildServerRpcBundle();

    try {
      const dossier = await client.cases.getBySlug({ slug: data.slug });

      return { found: true as const, dossier, viewer };
    } catch {
      return { found: false as const, dossier: null, viewer };
    }
  });

export const loadUserProfile = createServerFn({ method: 'GET' })
  .validator(HandleInputSchema)
  .handler(async ({ data }) => {
    const { client, viewer } = await buildServerRpcBundle();

    try {
      const profile = await client.users.getByHandle({ handle: data.handle });

      return { found: true as const, profile, viewer };
    } catch {
      return { found: false as const, profile: null, viewer };
    }
  });

export const loadAuthPageConfig = createServerFn({ method: 'GET' }).handler(async () => {
  const [{ env }, envMod] = await Promise.all([import('cloudflare:workers'), import('./env.ts')]);

  return envMod.getPublicAuthConfig(readDocketEnv(env)) satisfies PublicAuthConfig;
});

export const loadViewerSession = createServerFn({ method: 'GET' }).handler(async () => {
  const { viewer } = await buildServerRpcBundle();

  return viewer;
});

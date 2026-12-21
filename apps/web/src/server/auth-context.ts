import type { ExecutionContext } from '@cloudflare/workers-types';
import { ApiKeyScopeSchema, type ApiKeyScope } from '@judexlabs/docket-protocol';
import { eq } from 'drizzle-orm';
import { createDb } from '../db/index.ts';
import * as schema from '../db/schema.ts';
import { ALL_API_KEY_SCOPES, createAuth } from '../lib/auth.ts';
import type { DocketEnv } from './env.ts';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  handle: string;
  role: 'user' | 'mod' | 'admin';
  banned: boolean;
  reputationScore: number;
}

export interface AuthActor {
  user: AuthUser;
  apiKeyId?: string;
  scopes: ApiKeyScope[];
  via: 'session' | 'api_key';
}

function readExplicitApiKey(request: Request) {
  const direct = request.headers.get('x-api-key');

  if (direct !== null) {
    const trimmed = direct.trim();

    return { present: true, value: trimmed.length > 0 ? trimmed : null };
  }

  const authHeader = request.headers.get('authorization');

  if (authHeader !== null) {
    const trimmed = authHeader.trim();

    const match = /^Bearer\s+(dk_\S+)$/i.exec(trimmed);

    if (match?.[1]) {
      return { present: true, value: match[1] };
    }
  }

  return { present: false, value: null };
}

function normalizeUserRole(raw: string) {
  if (raw === 'admin' || raw === 'mod') {
    return raw;
  }

  return 'user' as const;
}

function extractScopes(permissions: unknown) {
  if (!permissions || typeof permissions !== 'object') {
    return [] as ApiKeyScope[];
  }

  const record = permissions as Record<string, unknown>;

  const rawScopes = record.docket;

  if (!Array.isArray(rawScopes)) {
    return [] as ApiKeyScope[];
  }

  const valid: ApiKeyScope[] = [];

  for (const item of rawScopes) {
    const parsed = ApiKeyScopeSchema.safeParse(item);

    if (parsed.success && !valid.includes(parsed.data)) {
      valid.push(parsed.data);
    }
  }

  return valid;
}

async function fetchUserById(db: ReturnType<typeof createDb>, userId: string) {
  const [row] = await db
    .select({
      id: schema.user.id,
      name: schema.user.name,
      email: schema.user.email,
      emailVerified: schema.user.emailVerified,
      image: schema.user.image,
      handle: schema.user.handle,
      role: schema.user.role,
      banned: schema.user.banned,
      reputationScore: schema.user.reputationScore,
    })
    .from(schema.user)
    .where(eq(schema.user.id, userId))
    .limit(1);

  if (!row) {
    return null;
  }

  return {
    id: row.id,
    name: row.name,
    email: row.email,
    emailVerified: row.emailVerified,
    image: row.image,
    handle: row.handle,
    role: normalizeUserRole(row.role),
    banned: row.banned,
    reputationScore: row.reputationScore,
  } satisfies AuthUser;
}

export async function resolveAuthActorDetailed(
  request: Request,
  env: DocketEnv,
  ctx?: ExecutionContext,
) {
  const hasCredentials =
    Boolean(request.headers.get('cookie')?.trim()) ||
    request.headers.get('x-api-key') !== null ||
    Boolean(request.headers.get('authorization')?.trim());

  if (!hasCredentials) {
    return {
      actor: null as AuthActor | null,
      banned: false,
      hasCredentials: false,
    };
  }

  const auth = createAuth(env, ctx, { includeOidc: false });

  const db = createDb(env.DB);

  const apiKeyHeader = readExplicitApiKey(request);

  if (apiKeyHeader.present) {
    if (!apiKeyHeader.value) {
      return {
        actor: null as AuthActor | null,
        banned: false,
        hasCredentials: true,
      };
    }

    const verified = await auth.api.verifyApiKey({
      body: { key: apiKeyHeader.value },
    });

    if (!verified.valid || !verified.key) {
      return {
        actor: null as AuthActor | null,
        banned: false,
        hasCredentials: true,
      };
    }

    const user = await fetchUserById(db, verified.key.referenceId);

    if (!user) {
      return {
        actor: null as AuthActor | null,
        banned: false,
        hasCredentials: true,
      };
    }

    if (user.banned) {
      return {
        actor: null as AuthActor | null,
        banned: true,
        hasCredentials: true,
      };
    }

    return {
      actor: {
        user,
        apiKeyId: verified.key.id,
        scopes: extractScopes(verified.key.permissions),
        via: 'api_key',
      } satisfies AuthActor,
      banned: false,
      hasCredentials: true,
    };
  }

  const session = await auth.api.getSession({
    headers: request.headers,
  });

  if (!session?.user?.id) {
    return {
      actor: null as AuthActor | null,
      banned: false,
      hasCredentials: true,
    };
  }

  const user = await fetchUserById(db, session.user.id);

  if (!user) {
    return {
      actor: null as AuthActor | null,
      banned: false,
      hasCredentials: true,
    };
  }

  if (user.banned) {
    return {
      actor: null as AuthActor | null,
      banned: true,
      hasCredentials: true,
    };
  }

  return {
    actor: {
      user,
      scopes: [...ALL_API_KEY_SCOPES],
      via: 'session',
    } satisfies AuthActor,
    banned: false,
    hasCredentials: true,
  };
}

export async function resolveAuthActor(request: Request, env: DocketEnv, ctx?: ExecutionContext) {
  const result = await resolveAuthActorDetailed(request, env, ctx);

  return result.actor;
}

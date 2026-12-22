import { apiKey } from '@better-auth/api-key';
import type { ExecutionContext } from '@cloudflare/workers-types';
import type { ApiKeyScope } from '@judexlabs/docket-protocol';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { tanstackStartCookies } from 'better-auth/tanstack-start';
import { eq } from 'drizzle-orm';
import { createDb } from '../db/index.ts';
import * as schema from '../db/schema.ts';
import { type DocketEnv, isFlagEnabled } from '../server/env.ts';
import { createCachedOidcPlugin } from './oidc-discovery.ts';
import { resolveConfiguredSocialProviders } from './social-providers.ts';

export const ALL_API_KEY_SCOPES: readonly ApiKeyScope[] = [
  'cases:read',
  'cases:write',
  'mcp:read',
  'mcp:write',
];

export interface CreateAuthOptions {
  includeOidc?: boolean;
  oidcDiscoveryTimeoutMs?: number;
}

function nonEmpty(value: string | undefined) {
  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();

  return trimmed.length > 0 ? trimmed : null;
}

function buildOidcDiscoveryUrl(issuerUrl: string) {
  const cleaned = issuerUrl.trim().replace(/\/+$/, '');

  const suffix = '/.well-known/openid-configuration';

  const discoveryUrl = cleaned.endsWith(suffix) ? cleaned : `${cleaned}${suffix}`;

  const parsed = new URL(discoveryUrl);

  const isLocalHttp =
    parsed.protocol === 'http:' &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');

  if (parsed.protocol !== 'https:' && !isLocalHttp) {
    throw new Error('OIDC_ISSUER_URL must use https:// (or http://localhost for local testing).');
  }

  return discoveryUrl;
}

function extractApiKeyFromHeaders(headers: Headers | undefined) {
  if (!headers) {
    return null;
  }

  const direct = headers.get('x-api-key')?.trim();

  if (direct) {
    return direct;
  }

  const authHeader = headers.get('authorization')?.trim();

  if (!authHeader) {
    return null;
  }

  const match = /^Bearer\s+(dk_\S+)$/i.exec(authHeader);

  return match?.[1] ?? null;
}

function sanitizeHandleBase(raw: unknown, email: string) {
  const source =
    typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : (email.split('@')[0] ?? 'user');

  const cleaned = source
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);

  if (cleaned.length >= 3) {
    return cleaned;
  }

  return `user-${cleaned || 'acct'}`;
}

async function resolveUniqueHandle(
  db: ReturnType<typeof createDb>,
  rawHandle: unknown,
  email: string,
) {
  const base = sanitizeHandleBase(rawHandle, email);

  const suppliedExplicitly = typeof rawHandle === 'string' && rawHandle.trim().length > 0;

  const candidate = suppliedExplicitly ? base : `${base}-${crypto.randomUUID().slice(0, 6)}`;

  const existing = await db
    .select({ id: schema.user.id })
    .from(schema.user)
    .where(eq(schema.user.handle, candidate))
    .limit(1);

  if (existing.length === 0) {
    return candidate;
  }

  return `${base.slice(0, 17)}-${crypto.randomUUID().slice(0, 6)}`;
}

const OIDC_PATH_SEGMENTS = [
  '/oauth2/',
  '/callback/',
  '/sign-in/oauth2',
  '/sign-in/social',
  '/link-social',
];

const REMOVED_PASSWORD_AUTH_PATHS = new Set([
  '/api/auth/sign-up/email',
  '/api/auth/sign-in/email',
  '/api/auth/request-password-reset',
]);

function normalizePathname(pathname: string) {
  return pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
}

function isOidcAuthPath(pathname: string) {
  return OIDC_PATH_SEGMENTS.some((segment) => pathname.includes(segment));
}

function isRemovedPasswordAuthPath(pathname: string) {
  return REMOVED_PASSWORD_AUTH_PATHS.has(normalizePathname(pathname));
}

export function createAuth(env: DocketEnv, ctx?: ExecutionContext, options?: CreateAuthOptions) {
  const secret = nonEmpty(env.BETTER_AUTH_SECRET);

  if (!secret) {
    throw new Error('BETTER_AUTH_SECRET must be configured.');
  }

  const db = createDb(env.DB);

  const signupsEnabled = isFlagEnabled(env.ENABLE_SIGNUPS, true);

  const baseURL = nonEmpty(env.BETTER_AUTH_URL) ?? undefined;

  const bootstrapAdminEmail = nonEmpty(env.DOCKET_BOOTSTRAP_ADMIN_EMAIL)?.toLowerCase() ?? null;

  const configuredSocialProviders = resolveConfiguredSocialProviders(env, {
    disableSignUp: !signupsEnabled,
  });

  const socialProviders =
    Object.keys(configuredSocialProviders).length > 0 ? configuredSocialProviders : undefined;

  const oidcIssuerUrl = nonEmpty(env.OIDC_ISSUER_URL);

  const oidcClientId = nonEmpty(env.OIDC_CLIENT_ID);

  const oidcClientSecret = nonEmpty(env.OIDC_CLIENT_SECRET);

  const includeOidc = options?.includeOidc ?? true;

  const oidcEnabled =
    includeOidc && oidcIssuerUrl !== null && oidcClientId !== null && oidcClientSecret !== null;

  const plugins = [
    apiKey({
      defaultPrefix: 'dk_',
      enableMetadata: true,
      enableSessionForAPIKeys: false,
      deferUpdates: false,
      rateLimit: {
        enabled: false,
      },
      customAPIKeyGetter: (hookCtx) => extractApiKeyFromHeaders(hookCtx.headers),
      permissions: {
        defaultPermissions: {
          docket: [...ALL_API_KEY_SCOPES],
        },
      },
    }),
    ...(oidcEnabled
      ? [
          createCachedOidcPlugin(
            {
              providerId: 'oidc',
              name: nonEmpty(env.OIDC_PROVIDER_NAME) ?? 'SSO',
              discoveryUrl: buildOidcDiscoveryUrl(oidcIssuerUrl),
              clientId: oidcClientId,
              clientSecret: oidcClientSecret,
              scopes: ['openid', 'profile', 'email'],
              pkce: true,
              requireIdTokenVerification: true,
              disableSignUp: !signupsEnabled,
            },
            { timeoutMs: options?.oidcDiscoveryTimeoutMs },
          ),
        ]
      : []),
    tanstackStartCookies(),
  ];

  return betterAuth({
    baseURL,
    secret,
    trustedOrigins: baseURL ? [baseURL] : undefined,
    database: drizzleAdapter(db, {
      provider: 'sqlite',
      schema,
    }),
    emailAndPassword: {
      enabled: false,
    },
    socialProviders,
    account: {
      accountLinking: {
        enabled: true,
        trustedProviders: [],
        allowDifferentEmails: true,
        allowUnlinkingAll: false,
      },
    },
    user: {
      additionalFields: {
        handle: {
          type: 'string',
          required: false,
          input: true,
        },
        role: {
          type: 'string',
          required: false,
          defaultValue: 'user',
          input: false,
        },
        banned: {
          type: 'boolean',
          required: false,
          defaultValue: false,
          input: false,
        },
        reputationScore: {
          type: 'number',
          required: false,
          defaultValue: 0,
          input: false,
        },
      },
    },
    rateLimit: {
      enabled: true,
      storage: 'database',
      window: 60,
      max: 60,
      customRules: {
        '/sign-in/social': { window: 60, max: 30 },
        '/link-social': { window: 60, max: 20 },
      },
    },
    advanced: {
      ipAddress: {
        ipAddressHeaders: ['cf-connecting-ip'],
      },
      backgroundTasks: ctx
        ? {
            handler: (promise: Promise<unknown>) => {
              ctx.waitUntil(promise);
            },
          }
        : undefined,
    },
    hooks: {
      before: createAuthMiddleware(async (hookCtx) => {
        const requiresUnbannedSession =
          hookCtx.path.startsWith('/api-key') ||
          hookCtx.path.startsWith('/link-social') ||
          hookCtx.path.startsWith('/unlink-account');

        if (requiresUnbannedSession) {
          const activeSession = await getSessionFromCtx(hookCtx, { disableCookieCache: true });

          if (activeSession?.user?.id) {
            const [accountUser] = await db
              .select({ banned: schema.user.banned })
              .from(schema.user)
              .where(eq(schema.user.id, activeSession.user.id))
              .limit(1);

            if (!accountUser || accountUser.banned) {
              throw new APIError('FORBIDDEN', {
                code: 'account_suspended',
                message: 'Account is banned.',
              });
            }
          }
        }
      }),
    },
    databaseHooks: {
      user: {
        create: {
          before: async (incomingUser) => {
            if (!signupsEnabled) {
              throw new APIError('FORBIDDEN', {
                code: 'signup_disabled',
                message: 'Signups are currently disabled.',
              });
            }

            const email = typeof incomingUser.email === 'string' ? incomingUser.email.trim() : '';

            if (email.length === 0 || incomingUser.emailVerified !== true) {
              throw new APIError('FORBIDDEN', {
                code: 'verified_email_required',
                message: 'A verified email address from your identity provider is required.',
              });
            }

            const handle = await resolveUniqueHandle(db, incomingUser.handle, email);

            let role: 'user' | 'mod' | 'admin' = 'user';

            if (bootstrapAdminEmail && email.toLowerCase() === bootstrapAdminEmail) {
              const existingAdmin = await db
                .select({ id: schema.user.id })
                .from(schema.user)
                .where(eq(schema.user.role, 'admin'))
                .limit(1);

              if (existingAdmin.length === 0) {
                role = 'admin';
              }
            }

            return {
              data: {
                ...incomingUser,
                email: email.toLowerCase(),
                handle,
                role,
                banned: false,
                reputationScore: 0,
              },
            };
          },
        },
      },
      session: {
        create: {
          before: async (incomingSession) => {
            const [accountUser] = await db
              .select({ banned: schema.user.banned })
              .from(schema.user)
              .where(eq(schema.user.id, incomingSession.userId))
              .limit(1);

            if (!accountUser || accountUser.banned) {
              throw new APIError('FORBIDDEN', {
                code: 'account_suspended',
                message: 'Account is banned.',
              });
            }
          },
        },
      },
    },
    plugins,
  });
}

export async function handleAuthApiRequest(
  request: Request,
  env: DocketEnv,
  ctx?: ExecutionContext,
) {
  const { pathname } = new URL(request.url);

  if (isRemovedPasswordAuthPath(pathname)) {
    return Response.json({ code: 'NOT_FOUND', message: 'Not found.' }, { status: 404 });
  }

  const auth = createAuth(env, ctx, {
    includeOidc: isOidcAuthPath(pathname),
  });

  return auth.handler(request);
}

export type DocketAuth = ReturnType<typeof createAuth>;

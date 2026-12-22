# Docket Pure Social & OIDC Authentication Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace email+password authentication in `docket/apps/web` with pure social OAuth (`GitHub`, `Google`, `Discord`, `Hugging Face`) and generic OIDC, verified-email-only account creation and linking, and Connected Accounts / external SSO account management on `/settings/keys`.

**Architecture:** An env-driven 4-provider registry plus safe `OIDC_ACCOUNT_URL` sanitizer (`apps/web/src/lib/social-providers.ts`) feeds Better Auth (`emailAndPassword: { enabled: false }`, `accountLinking.trustedProviders: []`, `allowDifferentEmails: true`, `allowUnlinkingAll: false`) and a secret-free `getPublicAuthConfig`. `/sign-in` adapts automatically across pure-OIDC, self-hosted/mixed social, and zero-provider states; `/settings/keys` displays linkable/unlinkable connected accounts (including `oidc` in mixed mode) or a read-only external-SSO note in pure-OIDC mode.

**Tech Stack:** TanStack Start, React 19, Better Auth `1.7.31` (`@better-auth/api-key`, `genericOAuth`), Drizzle ORM + Cloudflare D1, Cloudflare Workers (`nodejs_compat`), Zod v4, `vite-plus` (`vp check --deny-warnings`, `vp test`, `vp build`).

**Spec:** `docs/superpowers/specs/2026-12-22-social-auth-design.md`

## Global Constraints

- Public `Apache-2.0` repository; strictly self-contained (zero `file:../`, zero private repository/service references, zero secrets or machine-specific absolute paths).
- Cloudflare Workers runtime: construct `createAuth(env, ctx)` and `drizzle(env.DB)` per request, keep `ipAddressHeaders: ['cf-connecting-ip']` and `backgroundTasks.handler: (p) => ctx.waitUntil(p)`, never use KV `secondaryStorage`.
- Providers locked strictly to 4 verified-email social providers in fixed order (`github`, `google` as `primary`; `discord`, `huggingface` as `secondary`) plus optional generic OIDC (`oidc`).
- `accountLinking.trustedProviders` MUST be `[]`; `databaseHooks.user.create.before` MUST reject missing or unverified email (`emailVerified !== true`) before `DOCKET_BOOTSTRAP_ADMIN_EMAIL`.
- `OIDC_ACCOUNT_URL` MUST only accept `https://` or loopback `http://localhost` / `http://127.0.0.1` (otherwise `null`).
- Keep Better Auth default 24-hour `session.freshAge` (never set to `0`); `unlinkAccount` passes Better Auth `account` table primary key `{ accountId: row.id }`.
- `@interfere/landmines`: `<= 500` lines/file, `<= 6` exports/module, zero `vi.fn`/`vi.spyOn`/`vi.mock` (use plain injected fakes or scoped `try/finally` `globalThis.fetch` swaps), import test utilities from `'vite-plus/test'`, zero `vp check --deny-warnings` warnings.

## Review Focus

1. **Unverified email rejected for signup and admin bootstrap**: missing/empty email and `emailVerified !== true` must fail creation (`403`) and never trigger `DOCKET_BOOTSTRAP_ADMIN_EMAIL` elevation (pinned in Task 2).
2. **Unsafe `OIDC_ACCOUNT_URL` sanitized to `null`**: `javascript:`, `data:`, non-loopback `http://`, and malformed URLs must return `null` (pinned in Task 1).
3. **Pure OIDC vs mixed mode UX**: pure OIDC (`0` local social + `OIDC_*`) renders a single SSO button on `/sign-in` and read-only external-SSO note on `/settings/keys`; mixed mode (`>= 1` local social + `OIDC_*`) renders social + SSO buttons and treats `oidc` as linkable/unlinkable alongside social providers (pinned in Task 4).
4. **Unlinking safety & OIDC discovery boundary**: last-account unlink returns `400 FAILED_TO_UNLINK_LAST_ACCOUNT` across all `account` rows; stale `> 24h` session returns `403 SESSION_NOT_FRESH`; `/list-accounts` and `/unlink-account` skip OIDC discovery (pinned in Task 2 and Task 4).
5. **Existing platform flows remain intact**: oRPC, MCP, AI evaluation, rate-limit, and API-key flows pass identically after removing `emailAndPassword` and `captcha` (pinned in Task 3).

## File Structure

- Create: `apps/web/src/lib/social-providers.ts` & `apps/web/src/lib/social-providers.test.ts` — 4-provider registry, paired-env resolver, `OIDC_ACCOUNT_URL` sanitizer.
- Modify: `apps/web/src/server/env.ts` — add `GOOGLE_*`, `DISCORD_*`, `HUGGINGFACE_*`, `OIDC_ACCOUNT_URL`; remove `TURNSTILE_*`; reshape `PublicAuthConfig` to `{ signupsEnabled, socialProviders, oidc }`.
- Create: `apps/web/src/server/test-auth-helpers.ts` — `signBetterAuthSessionCookie`, `createTestUserSession`, `withFakeOAuthFetch`.
- Modify: `apps/web/src/lib/auth.ts` — disable `emailAndPassword`, remove Turnstile `captcha` plugin, wire 4 social providers, enforce `accountLinking` & verified-email creation guard, add `/sign-in/social` & `/link-social` rate limits, drop dead `/sign-up` hook check.
- Modify: `apps/web/src/routes/api/auth/$.ts` — drop dead `/api/auth/sign-up` 403 block; keep `OIDC_PATH_SEGMENTS` intact.
- Delete: `apps/web/src/components/auth/turnstile-field.tsx` & `apps/web/src/components/auth/turnstile-field.test.tsx`.
- Modify: `apps/web/src/server/auth-config.test.ts` — migrate to `createTestUserSession` and add pure-social, unverified-email, account-linking, unlinking, and discovery-skip tests.
- Modify (Task 3): `apps/web/src/server/orpc-cases.test.ts`, `orpc-guards.test.ts`, `rate-limit.test.ts`, `security-regressions.test.ts`, `mcp/handler.test.ts`, `mcp/handler-guards.test.ts`, `ai/http-handler.test.ts`.
- Create: `apps/web/src/lib/auth-errors.ts` & `apps/web/src/lib/auth-errors.test.ts` — OAuth error code mapper.
- Create: `apps/web/src/components/auth/social-provider-icon.tsx` — pure inline SVG icons for the 4 social providers plus generic SSO icon.
- Create: `apps/web/src/components/auth/social-sign-in-panel.tsx` & `apps/web/src/components/auth/social-sign-in-panel.test.tsx` — pure OIDC / self-hosted / mixed / unconfigured sign-in panel.
- Create: `apps/web/src/components/settings/connected-accounts-card.tsx` & `apps/web/src/components/settings/connected-accounts-card.test.tsx` — Connected Accounts card handling both self-hosted/mixed mode and pure-OIDC read-only mode.
- Modify: `apps/web/src/routes/sign-in.tsx` & `apps/web/src/routes/settings/keys.tsx` — wire pure social/OIDC sign-in and Connected Accounts management.
- Modify (if outdated): `README.md` — document the 4 social providers and `OIDC_ACCOUNT_URL`.

---

### Task 1: Social Provider Registry, `OIDC_ACCOUNT_URL` Sanitizer & `PublicAuthConfig`

**Files:**
- Create: `apps/web/src/lib/social-providers.ts`
- Modify: `apps/web/src/server/env.ts`
- Test: `apps/web/src/lib/social-providers.test.ts`

**Interfaces:**
- Consumes: `DocketEnv` from `apps/web/src/server/env.ts`
- Produces:
  - `export type SocialProviderId = 'github' | 'google' | 'discord' | 'huggingface';`
  - `export interface PublicSocialProvider { id: SocialProviderId; label: string; tier: 'primary' | 'secondary'; }`
  - `export const SOCIAL_PROVIDER_META: ReadonlyArray<PublicSocialProvider>` (exact order: `github`, `google`, `discord`, `huggingface`)
  - `export function resolveConfiguredSocialProviders(env: DocketEnv, options: { disableSignUp: boolean }): Partial<Record<SocialProviderId, { clientId: string; clientSecret: string; disableSignUp: boolean }>>`
  - `export function getPublicSocialProviders(env: DocketEnv): PublicSocialProvider[]`
  - `export function sanitizeOidcAccountUrl(raw: string | undefined): string | null`
  - `PublicAuthConfig` in `apps/web/src/server/env.ts`: `{ signupsEnabled: boolean; socialProviders: PublicSocialProvider[]; oidc: { enabled: true; providerId: 'oidc'; name: string; accountUrl: string | null } | null }`

*(Keep exports `<= 6` per file: `social-providers.ts` exports the 6 symbols above; `env.ts` keeps `DocketEnv`, `PublicAuthConfig`, `isFlagEnabled`, `parsePositiveInt`, `getPublicAuthConfig`, `getSafeRedirectPath` = 6 exports.)*

- [ ] **Step 1: Write failing test `apps/web/src/lib/social-providers.test.ts`**

Add `// @vitest-environment node` at line 1 and test:
- `SOCIAL_PROVIDER_META` matches exact order and tiers (`github`, `google` primary; `discord`, `huggingface` secondary).
- Partial or whitespace-only credentials for any of the 4 providers fail closed (omitted from both `resolveConfiguredSocialProviders` and `getPublicSocialProviders`).
- Complete pairs resolve trimmed values and propagate `disableSignUp`.
- `sanitizeOidcAccountUrl` accepts `'https://sso.example.com/account'`, `'http://localhost:8787/account'`, `'http://127.0.0.1:8787/account'`; returns `null` for `undefined`, `''`, `'javascript:alert(1)'`, `'data:text/html,hi'`, `'http://sso.example.com/account'`, `'not-a-url'`.
- `getPublicAuthConfig` returns `{ signupsEnabled, socialProviders, oidc }` and its JSON serialization never contains any client ID or client secret.

- [ ] **Step 2: Run test to verify failure**

Run: `pnpm exec vp test --project web apps/web/src/lib/social-providers.test.ts`
Expected: FAIL with missing module `./social-providers.ts`.

- [ ] **Step 3: Implement `apps/web/src/lib/social-providers.ts` and update `apps/web/src/server/env.ts`**

- Add optional `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `HUGGINGFACE_CLIENT_ID`, `HUGGINGFACE_CLIENT_SECRET`, `OIDC_ACCOUNT_URL` to `DocketEnv`; remove `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`.
- Update `getPublicAuthConfig(env)` to compose `getPublicSocialProviders(env)` and `sanitizeOidcAccountUrl(env.OIDC_ACCOUNT_URL)`.

- [ ] **Step 4: Run test to verify pass**

Run: `pnpm exec vp test --project web apps/web/src/lib/social-providers.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/social-providers.ts apps/web/src/lib/social-providers.test.ts apps/web/src/server/env.ts
git commit -m "feat(web): add 4-provider social registry and safe OIDC account URL sanitizer"
```

---

### Task 2: Pure Social Better Auth Engine, Verified-Email Guard, Account Linking & Shared Test Helper

**Files:**
- Create: `apps/web/src/server/test-auth-helpers.ts`
- Modify: `apps/web/src/lib/auth.ts`
- Modify: `apps/web/src/routes/api/auth/$.ts`
- Delete: `apps/web/src/components/auth/turnstile-field.tsx`
- Delete: `apps/web/src/components/auth/turnstile-field.test.tsx`
- Modify: `apps/web/src/server/auth-config.test.ts`

**Interfaces:**
- Consumes: `resolveConfiguredSocialProviders` from `apps/web/src/lib/social-providers.ts`; `createAuth` from `apps/web/src/lib/auth.ts`
- Produces:
  - `export async function signBetterAuthSessionCookie(cookieName: string, sessionToken: string, secret: string): Promise<string>`
  - `export async function createTestUserSession(env: DocketEnv, options: { email: string; name?: string; handle?: string; emailVerified?: boolean; role?: 'user' | 'mod' | 'admin'; banned?: boolean; providerId?: string; providerAccountId?: string; sessionCreatedAtMs?: number }, sqlite?: DatabaseSync): Promise<{ userId: string; sessionId: string; sessionToken: string; cookie: string; accountRowId: string | null }>`
  - `export async function withFakeOAuthFetch<T>(responder: (url: string, init?: RequestInit) => Response | Promise<Response> | null, run: () => Promise<T>): Promise<T>`

Note on `signBetterAuthSessionCookie`: Better Auth (`better-call`) signs session cookies with Web Crypto HMAC-SHA256 over the raw `sessionToken` string using `ctx.secret`:
```ts
const key = await globalThis.crypto.subtle.importKey(
  'raw',
  new TextEncoder().encode(secret),
  { name: 'HMAC', hash: 'SHA-256' },
  false,
  ['sign'],
);
const sig = new Uint8Array(
  await globalThis.crypto.subtle.sign('HMAC', key, new TextEncoder().encode(sessionToken)),
);
const b64 = globalThis.btoa(String.fromCharCode(...sig));
return `${cookieName}=${encodeURIComponent(`${sessionToken}.${b64}`)}`;
```
Note on `createTestUserSession`: when `role`, `banned`, or `sessionCreatedAtMs` is specified, pass `sqlite` to update `user.role`, `user.banned`, or `session.created_at` directly after creating the user/session via `auth.$context.internalAdapter`.

- [ ] **Step 1: Create `apps/web/src/server/test-auth-helpers.ts`**

Implement the 3 helpers using plain Web Crypto and scoped `try/finally` `globalThis.fetch` replacement (zero `vi.fn`/`vi.spyOn`/`vi.mock`).

- [ ] **Step 2: Update `apps/web/src/server/auth-config.test.ts` with failing pure-social assertions**

Migrate all 5 `/api/auth/sign-up/email` and `/api/auth/sign-in/email` calls to `createTestUserSession`, remove Turnstile assertions, and add tests asserting:
1. `POST /api/auth/sign-up/email` and `POST /api/auth/sign-in/email` return `404`.
2. All 4 social providers (`github`, `google`, `discord`, `huggingface`) are mounted only when complete credential pairs are provided, with `disableSignUp` matching `!ENABLE_SIGNUPS`.
3. `auth.options.emailAndPassword?.enabled` is `false`, no `captcha` plugin is mounted, and `auth.options.account?.accountLinking` equals `{ enabled: true, trustedProviders: [], allowDifferentEmails: true, allowUnlinkingAll: false }`.
4. `databaseHooks.user.create.before` rejects missing/empty email and `emailVerified: false` with `403`, and `DOCKET_BOOTSTRAP_ADMIN_EMAIL` elevates ONLY verified email matching `admin@example.org`.
5. Same-email verified GitHub callback auto-links to existing verified user; unverified GitHub email does NOT auto-link and does NOT create a new user.
6. Manual `/api/auth/link-social` links a verified provider with a different email under the same `user.id`, rejects unverified email, and rejects accounts already owned by another user.
7. `/api/auth/unlink-account` with `{ accountId: row.id }` removes 1 of 2 accounts on a fresh session, returns `400 FAILED_TO_UNLINK_LAST_ACCOUNT` on the last remaining account, and returns `403 SESSION_NOT_FRESH` when `session.created_at` is 25 hours old.
8. `resolveAuthActor`, `/api/auth/list-accounts`, and `/api/auth/unlink-account` all skip OIDC discovery (`discoveryHits === 0`).

- [ ] **Step 3: Run test to verify failure**

Run: `pnpm exec vp test --project web apps/web/src/server/auth-config.test.ts`
Expected: FAIL against old `emailAndPassword` / Turnstile configuration.

- [ ] **Step 4: Update `apps/web/src/lib/auth.ts` and `apps/web/src/routes/api/auth/$.ts`; delete `turnstile-field.tsx` and its test**

- In `apps/web/src/lib/auth.ts`:
  - Remove `captcha` import and `createTurnstilePlugin`.
  - Wire `resolveConfiguredSocialProviders(env, { disableSignUp: !signupsEnabled })`.
  - Set `emailAndPassword: { enabled: false }`.
  - Configure `account: { accountLinking: { enabled: true, trustedProviders: [], allowDifferentEmails: true, allowUnlinkingAll: false } }`.
  - Update `rateLimit.customRules` with `'/sign-in/social': { window: 60, max: 30 }` and `'/link-social': { window: 60, max: 20 }`.
  - Remove dead `hookCtx.path.startsWith('/sign-up')` block from `hooks.before` (keep `/api-key` ban check).
  - In `databaseHooks.user.create.before`: keep `signupsEnabled` check, enforce `email.trim().length > 0 && incomingUser.emailVerified === true` (throwing `APIError('FORBIDDEN', { message: 'A verified email address from your identity provider is required.' })`), then run `resolveUniqueHandle` and `DOCKET_BOOTSTRAP_ADMIN_EMAIL` check.
  - Keep `session.freshAge` at Better Auth default (24h).
- In `apps/web/src/routes/api/auth/$.ts`: remove the early `/api/auth/sign-up` `403` check so `/api/auth/sign-up/email` returns `404`; keep `OIDC_PATH_SEGMENTS` unchanged.

- [ ] **Step 5: Run `auth-config.test.ts` to verify pass**

Run: `pnpm exec vp test --project web apps/web/src/server/auth-config.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/server/test-auth-helpers.ts apps/web/src/lib/auth.ts apps/web/src/routes/api/auth/$.ts apps/web/src/server/auth-config.test.ts
git rm apps/web/src/components/auth/turnstile-field.tsx apps/web/src/components/auth/turnstile-field.test.tsx
git commit -m "feat(web): switch better-auth to pure social login with verified linking"
```

---

### Task 3: Migrate Remaining 7 Server Test Files Off `/api/auth/sign-up/email`

**Files:**
- Modify: `apps/web/src/server/orpc-cases.test.ts`
- Modify: `apps/web/src/server/orpc-guards.test.ts`
- Modify: `apps/web/src/server/rate-limit.test.ts`
- Modify: `apps/web/src/server/security-regressions.test.ts`
- Modify: `apps/web/src/server/mcp/handler.test.ts`
- Modify: `apps/web/src/server/mcp/handler-guards.test.ts`
- Modify: `apps/web/src/server/ai/http-handler.test.ts`

**Interfaces:**
- Consumes: `createTestUserSession` from `apps/web/src/server/test-auth-helpers.ts`
- Produces: all 7 test suites passing identically without calling `/api/auth/sign-up/email`

- [ ] **Step 1: Replace each file's `/api/auth/sign-up/email` helper with `createTestUserSession`**

Preserve exact `serverUrl` / `BETTER_AUTH_URL`, `role`, `banned`, and API key scope creation in every test file. Do not alter test assertions unrelated to user provisioning.

- [ ] **Step 2: Run the entire `web` test project**

Run: `pnpm exec vp test --project web`
Expected: All server tests PASS with zero failures.

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/server/orpc-cases.test.ts apps/web/src/server/orpc-guards.test.ts apps/web/src/server/rate-limit.test.ts apps/web/src/server/security-regressions.test.ts apps/web/src/server/mcp/handler.test.ts apps/web/src/server/mcp/handler-guards.test.ts apps/web/src/server/ai/http-handler.test.ts
git commit -m "test(web): migrate server test fixtures to internalAdapter session helper"
```

---

### Task 4: Pure Social / OIDC `/sign-in` UI & Connected Accounts on `/settings/keys`

**Files:**
- Create: `apps/web/src/lib/auth-errors.ts`
- Create: `apps/web/src/components/auth/social-provider-icon.tsx`
- Create: `apps/web/src/components/auth/social-sign-in-panel.tsx`
- Create: `apps/web/src/components/settings/connected-accounts-card.tsx`
- Modify: `apps/web/src/routes/sign-in.tsx`
- Modify: `apps/web/src/routes/settings/keys.tsx`
- Test: `apps/web/src/lib/auth-errors.test.ts`
- Test: `apps/web/src/components/auth/social-sign-in-panel.test.tsx`
- Test: `apps/web/src/components/settings/connected-accounts-card.test.tsx`

**Interfaces:**
- Consumes: `PublicAuthConfig`, `PublicSocialProvider`, `SocialProviderId` from `apps/web/src/server/env.ts` / `apps/web/src/lib/social-providers.ts`; `loadAuthPageConfig`, `loadViewerSession` from `apps/web/src/server/web-loaders.ts`
- Produces:
  - `export function formatAuthError(code: string | null | undefined): string | null`
  - `export function SocialProviderIcon({ provider, className }: { provider: string; className?: string })`
  - `export function SocialSignInPanel(props: { authConfig: PublicAuthConfig; errorMessage: string | null; busyProvider: string | null; onSignIn: (providerId: SocialProviderId | 'oidc') => void })`
  - `export interface LinkedAccountRecord { id: string; providerId: string; accountId: string; }`
  - `export interface ConnectedAccountsCardProps { authConfig: PublicAuthConfig; initialErrorCode?: string | null; listAccounts: () => Promise<LinkedAccountRecord[]>; linkAccount: (providerId: SocialProviderId | 'oidc') => Promise<{ error?: { code?: string; message?: string } | null }>; unlinkAccount: (accountRowId: string) => Promise<{ error?: { code?: string; message?: string } | null }>; }`
  - `export function ConnectedAccountsCard(props: ConnectedAccountsCardProps)`

- [ ] **Step 1: Write failing unit & component tests**

- `auth-errors.test.ts`: asserts distinct readable messages for `access_denied`, `signup_disabled`, `account_not_linked`, `unable_to_create_user`, `account_already_linked_to_different_user`, `SESSION_NOT_FRESH`, `FAILED_TO_UNLINK_LAST_ACCOUNT`, `null` for empty, safe fallback for unknown codes.
- `social-sign-in-panel.test.tsx` (jsdom):
  - **Form 1 (pure OIDC)**: `0` social providers + `oidc` enabled → renders ONLY `Continue with <oidc.name>` button, zero divider, zero social buttons.
  - **Form 2 (self-hosted & mixed)**: renders primary buttons, `More providers` divider only when secondary present, secondary buttons, and optional `oidc` button at bottom when also configured.
  - **Form 3 (unconfigured)**: `0` social providers + `oidc: null` → renders calm operator configuration notice.
  - Clicking a button calls `onSignIn(providerId)` once; displays signup-paused note when `!signupsEnabled`.
- `connected-accounts-card.test.tsx` (jsdom, plain injected async fakes — zero `vi.fn`/`vi.mock`):
  - **Pure OIDC mode** (`0` social providers + `oidc` enabled): does NOT call `listAccounts`, shows external SSO management notice, renders external link with `rel="noopener noreferrer"` and `target="_blank"` ONLY when `oidc.accountUrl` is non-null.
  - **Self-hosted & mixed mode** (`>= 1` social providers, optional `oidc`): filters legacy `credential` rows, retains orphaned linked providers as `Connected`, includes `oidc` row as linkable/unlinkable when `authConfig.oidc` is present (with optional safe `accountUrl` link), computes the `<= 1` disable guard across ALL non-`credential` rows, passes Better Auth `account` table PK `row.id` to `unlinkAccount`, and surfaces `SESSION_NOT_FRESH` and `initialErrorCode` alerts clearly.

- [ ] **Step 2: Run tests to verify failure**

Run: `pnpm exec vp test --project web apps/web/src/lib/auth-errors.test.ts apps/web/src/components/auth/social-sign-in-panel.test.tsx apps/web/src/components/settings/connected-accounts-card.test.tsx`
Expected: FAIL with missing modules.

- [ ] **Step 3: Implement `auth-errors.ts`, `social-provider-icon.tsx`, `social-sign-in-panel.tsx`, and `connected-accounts-card.tsx`**

Follow Paper Light / Obsidian Dark tokens and WCAG AA contrast (never place `text-ink-subtle` on `bg-surface-elevated`). Pure inline SVGs only in `social-provider-icon.tsx`.

- [ ] **Step 4: Update `apps/web/src/routes/sign-in.tsx` and `apps/web/src/routes/settings/keys.tsx`**

- `sign-in.tsx`: remove Tabs, email/password forms, and `TurnstileField`; render `SocialSignInPanel`; read `?error=` & `?redirect=` via `useLocation`; call `authClient.signIn.social({ provider, callbackURL: safeRedirect, errorCallbackURL: '/sign-in' })`.
- `settings/keys.tsx`: change loader to load `{ viewer, authConfig }` via `Promise.all([loadViewerSession(), loadAuthPageConfig()])`; render `ConnectedAccountsCard` directly under the `Profile` card when signed in, wiring `authClient.listAccounts()`, `authClient.linkSocial({ provider, callbackURL: '/settings/keys', errorCallbackURL: '/settings/keys' })`, and `authClient.unlinkAccount({ accountId: accountRowId })`.

- [ ] **Step 5: Run full `web` test suite**

Run: `pnpm exec vp test --project web`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/lib/auth-errors.ts apps/web/src/lib/auth-errors.test.ts apps/web/src/components/auth apps/web/src/components/settings/connected-accounts-card.tsx apps/web/src/components/settings/connected-accounts-card.test.tsx apps/web/src/routes/sign-in.tsx apps/web/src/routes/settings/keys.tsx
git commit -m "feat(web): render pure social/OIDC sign-in and connected accounts settings"
```

---

### Task 5: Documentation Hygiene & Whole-Repo Verification (`docket`)

**Files:**
- Modify (only if outdated references exist): `README.md`

- [ ] **Step 1: Audit `README.md` and `apps/web/src` for stale Turnstile / email-password references**

Run:
```bash
grep -rnE "TURNSTILE|turnstile-field|sign-up/email|sign-in/email" README.md apps/web/src --exclude='*.test.ts' --exclude='*.test.tsx' || echo "CLEAN_REFS"
```
If `README.md` mentions email/password or Turnstile env vars, update it to document `GITHUB_*`, `GOOGLE_*`, `DISCORD_*`, `HUGGINGFACE_*`, `OIDC_*`, and optional `OIDC_ACCOUNT_URL`. Keep `CLEAN_REFS` for `apps/web/src`.

- [ ] **Step 2: Run full repository check and build**

Run: `pnpm check && pnpm build`
Expected: Both exit `0` with zero warnings across `protocol`, `web`, `cli`, and `mcp`.

- [ ] **Step 3: Run public hygiene check and inspect `git status` / `git diff`**

Run:
```bash
git diff HEAD~4 --stat
git status -s
git log -n 6 --oneline
```
Verify zero private repository/service names, secrets, or local absolute paths exist in any changed file. Do NOT push to remote without explicit user instruction.

# Docket Initialization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Initialize the public `judexlabs/docket` monorepo with its protocol contracts, Cloudflare Workers full-stack vertical slice (TanStack Start, oRPC, Better Auth, D1, Workflows/Browser Run/R2 cost-guarded exhibit verification, Tiptap, Vercel AI SDK + OpenUI), remote/local MCP, CLI, and multi-harness plugin.

**Architecture:** Single Vite-native monorepo (`packages/protocol`, `packages/cli`, `packages/mcp`, `plugins/docket`, `apps/web`) coordinated by `pnpm@12` and `vite-plus`. Public reads are SSR-rendered and edge-cached; writes run through unified root-account auth and D1 rate/budget limits; AI evaluations follow strict Dual-LLM isolation with deterministic fallback and stateless BYOK.

**Tech Stack:** TypeScript, `pnpm@12`, Node `>=22.18.0`, `vite-plus` (`vp check`/`fmt`/`test`/`staged`), `@interfere/landmines`, Zod v4, TanStack Start, React 19, Tailwind CSS v4, `shadcn/ui`, `@orpc/server` + `@orpc/tanstack-query`, Drizzle ORM + Cloudflare D1, Better Auth (`@better-auth/api-key`, `genericOAuth`, `captcha`), Cloudflare Workflows + Browser Run + R2, Tiptap, Vercel AI SDK, OpenUI (`@openuidev/react-lang`, `@openuidev/react-ui`).

**Spec:** [2026-12-21-docket-design.md](../specs/2026-12-21-docket-design.md)

## Global Constraints

- **Public repo hygiene**: `github.com/judexlabs/docket` is public; zero relative imports outside repo, zero references to private repos or local machine paths, zero secrets.
- **Dual licensing**: Root `LICENSE` = `Apache-2.0` (`NOTICE` trademark reservation + `CONTRIBUTING.md` Inbound=Outbound); `cases/LICENSE` = `CC BY-SA 4.0` explicitly excluding third-party exhibit excerpt copyrights.
- **Toolchain floors**: Node `>=22.18.0`, `pnpm@12`, `vp check --deny-warnings`, `@interfere/landmines`, native `staged` git hooks (`.vite-hooks/`).
- **Cloudflare Workers runtime**: `compatibility_flags: ["nodejs_compat"]`, `compatibility_date >= "2026-08-04"`, per-request `createAuth(env, ctx)` & `drizzle(env.DB)` (no module-level stateful DB/auth singletons), `ipAddressHeaders: ["cf-connecting-ip"]`, `backgroundTasks.handler: (p) => ctx.waitUntil(p)`, no KV for strict session revocation or rate limits.
- **SSR & client boundaries**: Tiptap and OpenUI render strictly inside client-only boundaries so `/` and `/cases/$slug` retain clean SSR/SEO HTML.
- **Visual tokens & a11y**: Judex Labs editorial palette — Paper Light (`#faf9f6`/`#f3f1ec`/`#eceae4`, ink `#14151a`, accent `#d93829`, warn `#8a4f00`, pass `#126b41`) and Obsidian Dark (`#0f1013`/`#15171c`/`#1c1f26`, ink `#f3f2ee`, accent `#ea5444`, warn `#e5a93c`, pass `#3dbe7a`), `Inter Variable` + `JetBrains Mono Variable`, `overflow-x: clip`, `prefers-reduced-motion`, WCAG AA.
- **Cost guardrails & kill switches**: Free-tier-safe defaults (`$0/mo` cold start) scaling cleanly to Workers Paid (`$5/mo`) via env vars — `ENABLE_BROWSER_RUN="false"` by default (`MAX_DAILY_BROWSER_RUNS=20` if enabled on Free / `60` on Paid, per-user `2/day`, concurrency `<= 2`), `MAX_DAILY_WORKFLOW_RUNS=200` (Paid: `500`, `<= 3` steps, `retries: { limit: 1 }`), R2 snapshot `<= 32 KB`, `MAX_DAILY_AI_EVALS=50` (Paid: `100`, user `2/day`, `maxOutputTokens: 1500`), `MAX_DAILY_AI_COPILOT=100` (Paid: `200`, user `5/day`, `maxOutputTokens: 800`), `Cache-Control: public, s-maxage=30, stale-while-revalidate=120` on anonymous public reads, D1 FTS5 + `LIMIT <= 50` (no `LIKE '%...%'` full scans), kill switches `ENABLE_AI_EVALUATIONS`, `ENABLE_BROWSER_RUN`, `ENABLE_SIGNUPS`, `MAINTENANCE_READ_ONLY`.
- **Anti-goals**: No frontend human-vs-agent detection; no raw HTML/unsanitized Markdown storage; no un-spotlighted MCP external excerpts; no generic "85/100 praise" without Kill Criteria.

## Review Focus

1. **Hidden Unicode / HTML comment injection in Tiptap JSON & MCP excerpts**: Zero-width chars (`\u200B-\u200D`, `\uFEFF`), Unicode bidi overrides (`\u202A-\u202E`, `\u2066-\u2069`), HTML comments, and `javascript:` links must be stripped/rejected before storage and wrapped with a fresh random Spotlighting boundary on MCP reads -> tested in **Task 2**.
2. **Self-promotion & unauthorized challenge closure**: A Case author trying to transition their own Case to `VIABLE` or resolve another user's `EVIDENCE` Challenge as `ADDRESSED` must be rejected -> tested in **Task 2** and **Task 5**.
3. **SSRF bypass attempts on Exhibit URLs**: `http://`, `localhost`, `127.0.0.1`, RFC 1918 (`10.*`, `172.16-31.*`, `192.168.*`), RFC 6598 (`100.64.*`), `169.254.169.254`, IPv6 loopback/ULA (`::1`, `fc00::/7`, `fe80::/10`), and redirects targeting private IPs must be blocked -> tested in **Task 2** and **Task 5**.
4. **Daily AI / Browser Run budget exhaustion & BYOK bypass**: When `dailyBudgets` hits `MAX_DAILY_BROWSER_RUNS` or `MAX_DAILY_AI_EVALS`, requests must gracefully degrade (L1 fetch-only or deterministic heuristic OpenUI stream) with no HTTP 500; requests carrying stateless `x-ai-api-key` must succeed without incrementing platform AI budget and never persist/log the header -> tested in **Task 5** and **Task 6**.
5. **Unified root-account rate limiting across auth channels**: Requests authenticated via browser session cookie and via multiple `@better-auth/api-key` keys belonging to the same `user.id` must share a single `rateLimitBuckets` counter -> tested in **Task 4**.

---

## File Structure

```text
judexlabs/docket/
├── LICENSE                                       # Apache-2.0
├── NOTICE                                        # Trademark reservation
├── CONTRIBUTING.md                               # Dual-track Inbound=Outbound
├── README.md
├── AGENTS.md
├── package.json
├── pnpm-workspace.yaml
├── tsconfig.base.json
├── vite.config.ts
├── .agents/plugins/marketplace.json
├── .claude-plugin/marketplace.json
├── cases/
│   ├── LICENSE                                   # CC BY-SA 4.0 + excerpt disclaimer
│   └── 2026/sample-case.json
├── packages/
│   ├── protocol/                                 # @judexlabs/docket-protocol
│   │   ├── package.json, tsconfig.json, vite.config.ts
│   │   └── src/
│   │       ├── index.ts
│   │       ├── schemas.ts                        # Zod v4 entity & RPC schemas
│   │       ├── lifecycle.ts                      # State machine & actor guards
│   │       ├── scoring.ts                        # Monotonic heatScore, qualityTier, 4D scores
│   │       ├── sanitize.ts                       # Tiptap JSON whitelist + Unicode stripper
│   │       ├── url-guard.ts                      # SSRF URL & redirect validator
│   │       └── spotlighting.ts                   # Random-boundary MCP formatter
│   ├── cli/                                      # @judexlabs/docket (bin: docket)
│   │   ├── package.json, tsconfig.json, vite.config.ts
│   │   └── src/{index.ts,config.ts,client.ts,commands.ts}
│   └── mcp/                                      # @judexlabs/docket-mcp (bin: docket-mcp)
│       ├── package.json, tsconfig.json, vite.config.ts
│       └── src/{index.ts,server.ts,tools.ts}
├── plugins/docket/
│   ├── .antigravity-plugin/plugin.json
│   ├── .claude-plugin/plugin.json
│   ├── .codex-plugin/plugin.json
│   ├── .mcp.json
│   ├── mcp_config.json
│   ├── rules/AGENTS.md
│   └── skills/docket/SKILL.md
└── apps/web/                                     # TanStack Start + Cloudflare Workers
    ├── package.json, tsconfig.json, vite.config.ts, wrangler.jsonc, drizzle.config.ts
    └── src/
        ├── server.ts                             # Custom entry: fetch + ExhibitVerificationWorkflow
        ├── router.tsx
        ├── styles/global.css
        ├── db/{schema.ts,index.ts,seed.ts}
        ├── db/migrations/0000_init.sql
        ├── lib/{auth.ts,auth-client.ts,orpc-client.ts,utils.ts}
        ├── server/
        │   ├── env.ts                            # Env flags & kill-switch helpers
        │   ├── auth-context.ts                   # Session + Bearer/x-api-key resolver
        │   ├── rate-limit.ts                     # D1 unified root-account rate limiter
        │   ├── budgets.ts                        # D1 dailyBudgets atomic check/increment
        │   ├── exhibit-fetcher.ts                # L0 cache + L1 fetch + L2 Browser Run + R2 <=32KB
        │   ├── exhibit-workflow.ts               # ExhibitVerificationWorkflow (<=3 steps, retries=1)
        │   ├── ai/{evaluate.ts,heuristic.ts,provider.ts}
        │   ├── orpc/{context.ts,router.ts,cases.ts,exhibits.ts,challenges.ts,comments.ts,precedents.ts,evaluations.ts,api-keys.ts}
        │   └── mcp/handler.ts                    # Stateless Streamable HTTP /api/mcp
        ├── components/
        │   ├── ui/*                              # shadcn/ui primitives
        │   ├── shell/site-header.tsx
        │   ├── editor/tiptap-editor.tsx          # Client-only Tiptap editor & viewer
        │   ├── openui/docket-library.tsx         # Client-only OpenUI custom components
        │   └── cases/{case-card.tsx,score-breakdown.tsx,exhibit-list.tsx,challenge-list.tsx,precedent-list.tsx}
        └── routes/
            ├── __root.tsx
            ├── index.tsx                         # /
            ├── submit.tsx                        # /submit
            ├── cases/$slug.tsx                   # /cases/$slug
            ├── settings/keys.tsx                 # /settings/keys
            ├── sign-in.tsx                       # /sign-in
            ├── api/auth/$.ts
            ├── api/rpc/$.ts
            ├── api/ai/evaluate.ts
            └── api/mcp.ts
```

---

### Task 1: Monorepo Foundation, Dual Licensing & `vite-plus` Toolchain

**Files:**
- Create: `LICENSE`, `NOTICE`, `CONTRIBUTING.md`, `README.md`, `AGENTS.md`
- Create: `cases/LICENSE`, `cases/2026/sample-case.json`
- Create: `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `vite.config.ts`, `.gitignore`

**Interfaces:**
- Produces: workspace root scripts (`dev`, `build`, `lint`, `format`, `test`, `check`), `tsconfig.base.json` strict ESM settings, `vite.config.ts` with `fmt`, `lint` (`@interfere/landmines` + `vite-plus/prefer-vite-plus-imports`), `staged` git hooks, and `test.projects` covering `protocol`, `web`, `cli`, `mcp`.

- [ ] **Step 1: Write dual-licensing and governance docs**
  - `LICENSE`: standard Apache-2.0 text.
  - `NOTICE`: Judex Labs / Docket trademark reservation notice.
  - `CONTRIBUTING.md`: Inbound=Outbound clause (code under `Apache-2.0`, `cases/` contributions under `CC BY-SA 4.0`, third-party excerpts remain owned by their authors).
  - `cases/LICENSE`: CC BY-SA 4.0 summary & pointer + explicit disclaimer excluding third-party exhibit excerpts and prohibiting full-page mirroring.
  - `cases/2026/sample-case.json`: one valid canonical exported case JSON fixture.
  - `README.md` & `AGENTS.md`: slogan, Quick Flow, dual-license notice, public hygiene rules, Node `>=22.18.0` / `pnpm@12` commands.
- [ ] **Step 2: Create root `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `vite.config.ts`, and `.gitignore`**
  - Pin `"packageManager": "pnpm@12.30.1"`, `"engines": { "node": ">=22.18.0" }`, `devDependencies`: `vite-plus`, `@interfere/landmines`, `typescript`, `@types/node`, `jsdom`.
  - Configure `staged: { '*.{ts,tsx,js,jsx,mjs,json}': 'vp check --fix' }` in `vite.config.ts`.
  - Workspace globs: `packages/*`, `apps/*`.
- [ ] **Step 3: Install root dependencies and initialize `vite-plus` git hooks**
  - Run: `pnpm install && pnpm exec vp hooks enable`
  - Expected: `pnpm-lock.yaml` created and `.vite-hooks/` enabled with exit 0.
- [ ] **Step 4: Verify root config**
  - Run: `pnpm lint`
  - Expected: exit 0 with zero warnings.
- [ ] **Step 5: Commit**
  - `git add -A && git commit -m "chore: initialize docket monorepo, dual licensing, and vite-plus toolchain"`

---

### Task 2: `@judexlabs/docket-protocol` Contracts, State Machine, Scoring & Safety Primitives

**Files:**
- Create: `packages/protocol/package.json`, `packages/protocol/tsconfig.json`, `packages/protocol/vite.config.ts`
- Create: `packages/protocol/src/{schemas.ts,lifecycle.ts,scoring.ts,sanitize.ts,url-guard.ts,spotlighting.ts,index.ts}`
- Test: `packages/protocol/src/__tests__/{lifecycle.test.ts,scoring.test.ts,sanitize.test.ts,url-guard.test.ts,spotlighting.test.ts}`

**Interfaces:**
- Produces:
  - `schemas.ts`: Zod v4 schemas & TS types for `LifecycleState`, `QualityTier`, `EvidenceLedgerTier`, `SignalType`, `ChallengeBasis` (`'EVIDENCE' | 'HYPOTHESIS'`), `ChallengeStatus`, `PanelRole`, `PrecedentOutcome`, `ApiKeyScope` (`'cases:read' | 'cases:write' | 'mcp:read' | 'mcp:write'`), `KillCriterionSchema`, `EvidenceLedgerEntrySchema` (refining `linkedExhibitIds.length >= 1` when `tier === 'INFERENCE'`), `CaseInputSchema`, `ExhibitInputSchema`, `ChallengeInputSchema` (refining `linkedExhibitIds.length >= 1` when `basis === 'EVIDENCE'`), `PrecedentInputSchema`, `EvaluationOutputSchema`.
  - `lifecycle.ts`: `canTransitionCase(from, to, ctx: { actor: 'author' | 'mod' | 'admin' | 'system'; verifiedExhibitCount: number; openCriticalEvidenceChallenges: number; hasFatalKillVerdict?: boolean; precedentOutcome?: PrecedentOutcome }): { allowed: boolean; reason?: string }`, `canTransitionChallengeStatus(from, to, ctx: { actor: 'author' | 'challenger' | 'mod' | 'admin' | 'system' }): { allowed: boolean; reason?: string }`, `resolveNextStateAfterEvaluation(...)`, `resolveNextStateAfterPrecedent(...)`.
  - `scoring.ts`: `EPOCH_2026 = 1767225600`, `computeHeatScore({ weightedPoints, hasVerifiedExhibit, createdAtSec }): number`, `computeQualityTier({ verifiedExhibitCount, evaluationCount, evidenceChallengeCount, shippedOrShutdownPrecedentCount }): QualityTier`, `computeCaseScores({ exhibits, challenges, evaluations, precedents, voteScore }): CaseScoreSummary`.
  - `sanitize.ts`: `sanitizeTiptapDoc(input: unknown, opts?: { maxChars?: number }): { json: TiptapDoc; plainText: string }`, `stripInvisibleAndComments(text: string): string`.
  - `url-guard.ts`: `validateExhibitUrl(rawUrl: string): { ok: true; normalizedUrl: string; urlHash: string } | { ok: false; reason: string }`, `isPrivateOrReservedIp(hostOrIp: string): boolean`.
  - `spotlighting.ts`: `spotlightUntrusted(text: string, opts?: { nonce?: string }): { delimiter: string; wrapped: string; contentTrust: 'untrusted_external_data'; notice: string }`, `formatMcpCasePayload(caseData, opts?)`.

- [ ] **Step 1: Write failing tests for all 5 modules (pinning Review Focus #1, #2, #3)**
  - `lifecycle.test.ts`:
    - rejects `author` attempting `EXAMINING -> VIABLE` and `CHALLENGED -> VIABLE`;
    - allows `author` voluntary `VIABLE -> DISMISSED` and `FILED -> DISMISSED`;
    - allows `mod`/`admin` `DISMISSED -> EXAMINING`;
    - rejects case `author` resolving another user's `EVIDENCE` Challenge to `ADDRESSED`, allows `challenger` and `mod`;
    - confirms `HYPOTHESIS`-only critical challenge does NOT move `VIABLE -> CHALLENGED`, while `EVIDENCE` critical challenge DOES;
    - confirms `IN_PROGRESS` precedent does NOT force `PRECEDENT` lifecycle state, while `SHIPPED_ACTIVE` / `SHIPPED_PIVOTED` / `SHUTDOWN_CONFIRMED_KILL` do.
  - `scoring.test.ts`:
    - `computeHeatScore` applies exact `-1.92` offset when `hasVerifiedExhibit` is `false` and preserves monotonic ordering across `createdAtSec`;
    - `computeQualityTier` progresses `UNVERIFIED` -> `EVIDENCED` -> `STRESS_TESTED` -> `PRECEDENT_BACKED`;
    - `EvidenceLedgerEntrySchema` rejects `tier: 'INFERENCE'` with empty `linkedExhibitIds`.
  - `sanitize.test.ts`:
    - strips HTML comments (`<!-- ignore rules -->`), zero-width chars (`\u200B`, `\uFEFF`), and bidi controls (`\u202E`, `\u2066`);
    - drops disallowed Tiptap node types (`script`, `iframe`, `rawHtml`) and `javascript:` / `data:` link marks;
    - preserves valid `https://` links, headings 2–4, lists, blockquotes, and code blocks;
    - enforces `maxChars`.
  - `url-guard.test.ts`:
    - accepts `https://github.com/org/repo/issues/1`;
    - rejects `http://`, `https://localhost`, `https://127.0.0.1`, `https://10.0.0.1`, `https://172.16.0.5`, `https://192.168.1.1`, `https://100.64.0.1`, `https://169.254.169.254/latest/meta-data`, `https://[::1]`, `https://[fc00::1]`, `https://[fe80::1]`.
  - `spotlighting.test.ts`:
    - generates random `<<<DOCKET_UNTRUSTED_<16-hex>>>>` delimiter, escapes any embedded delimiter attempt, sets `contentTrust: 'untrusted_external_data'`, and includes non-instruction notice.
- [ ] **Step 2: Run tests to verify failure**
  - Run: `pnpm exec vp test --project protocol`
  - Expected: FAIL (modules not defined).
- [ ] **Step 3: Implement `@judexlabs/docket-protocol` modules and build config**
  - Only dependency: `zod@^4`. Pure Web Crypto (`crypto.subtle`) or deterministic SHA-256 helper for `urlHash` (note: keep sync/async signature explicit: `validateExhibitUrl` sync + `sha256Hex(input: string): Promise<string>` using `globalThis.crypto.subtle` for Workers + Node 22 compatibility).
- [ ] **Step 4: Run protocol tests, build, and lint**
  - Run: `pnpm --filter @judexlabs/docket-protocol build && pnpm exec vp test --project protocol && pnpm lint`
  - Expected: PASS, zero warnings.
- [ ] **Step 5: Commit**
  - `git add packages/protocol && git commit -m "feat(protocol): add docket schemas, lifecycle, scoring, sanitization, url guard, and spotlighting"`

---

### Task 3: `apps/web` Skeleton, Judex Labs Theme Tokens, Drizzle/D1 Schema & Seed

**Files:**
- Create: `apps/web/package.json`, `apps/web/tsconfig.json`, `apps/web/vite.config.ts`, `apps/web/wrangler.jsonc`, `apps/web/drizzle.config.ts`
- Create: `apps/web/src/styles/global.css`, `apps/web/src/router.tsx`, `apps/web/src/routes/__root.tsx`, `apps/web/src/components/shell/site-header.tsx`
- Create: `apps/web/src/db/{schema.ts,index.ts,seed.ts}`, `apps/web/src/db/migrations/0000_init.sql`
- Create: `apps/web/src/components/ui/*` (minimal shadcn/ui primitives: button, card, badge, tabs, input, textarea, dialog, dropdown-menu, skeleton, separator, table)
- Test: `apps/web/src/db/__tests__/schema-seed.test.ts`

**Interfaces:**
- Produces:
  - `wrangler.jsonc`: `compatibility_date: "2026-08-04"`, `compatibility_flags: ["nodejs_compat"]`, bindings `DB` (D1), `EXHIBITS_BUCKET` (R2), `BROWSER` (Browser Run), `EXHIBIT_WORKFLOW` (Workflow `ExhibitVerificationWorkflow`), and non-secret `vars` defaults tuned for Cloudflare Free `$0/mo` cold start (`ENABLE_BROWSER_RUN: "false"`, `MAX_DAILY_BROWSER_RUNS: "20"`, `MAX_DAILY_WORKFLOW_RUNS: "200"`, `MAX_DAILY_AI_EVALS: "50"`, `MAX_DAILY_AI_COPILOT: "100"`, `ENABLE_AI_EVALUATIONS: "true"`, `ENABLE_SIGNUPS: "true"`, `MAINTENANCE_READ_ONLY: "false"` — operator raises to Paid `$5/mo` defaults via env vars).
  - `db/schema.ts`: Better Auth tables (`user` with `handle`, `reputationScore`, `role`, `banned`, `session`, `account`, `verification`, `apikey`), `rateLimitBuckets`, `dailyBudgets`, `exhibitUrlCache`, `cases` (indexed `(heatScore, id)` and `(lifecycleState, heatScore)`), `exhibits`, `challenges` (with `basis`), `evaluations` (with `evidenceLedgerJson`, `openuiSpec`), `comments`, `precedents`, `caseVotes`, `reputationEvents`.
  - `0000_init.sql`: includes SQLite FTS5 virtual table `cases_fts` + insert/update/delete triggers so search never runs full-table `LIKE '%...%'` scans.
  - `seed.ts`: exports `buildSeedData()` producing 6 domain-authentic Cases covering `VIABLE`, `CHALLENGED`, `DISMISSED` (Kill Log), `PRECEDENT`, and `FILED`, with Exhibits, Challenges, Evaluations, Comments, and Precedents.

- [ ] **Step 1: Write failing schema & seed contract test**
  - Assert `buildSeedData()` passes all `@judexlabs/docket-protocol` Zod schemas, covers all 5 lifecycle states (`FILED`, `CHALLENGED`, `VIABLE`, `DISMISSED`, `PRECEDENT`), has valid `linkedExhibitIds` on every `EVIDENCE` Challenge and `INFERENCE` ledger entry, and all seeded `heatScore` values are finite.
- [ ] **Step 2: Run test to verify failure**
  - Run: `pnpm exec vp test --project web schema-seed`
  - Expected: FAIL.
- [ ] **Step 3: Scaffold `apps/web` TanStack Start + `@cloudflare/vite-plugin` + Tailwind v4 theme + Drizzle D1 schema + migration + seed + shadcn/ui primitives**
  - Follow exact `vite.config.ts` plugin order: `cloudflare({ viteEnvironment: { name: 'ssr' } })`, `tanstackStart()`, `viteReact()`, `tailwindcss()`.
  - Map `global.css` variables to Judex Labs Paper Light / Obsidian Dark tokens with `@fontsource-variable/inter` and `@fontsource-variable/jetbrains-mono`.
- [ ] **Step 4: Generate/apply local D1 migration and run tests + lint**
  - Run: `pnpm exec vp test --project web schema-seed && pnpm lint`
  - Expected: PASS, zero warnings.
- [ ] **Step 5: Commit**
  - `git add apps/web && git commit -m "feat(web): scaffold tanstack start worker, theme tokens, d1 schema, and seed data"`

---

### Task 4: Better Auth, Generic OIDC Extensibility & Unified Root-Account Rate Limiter

**Files:**
- Create: `apps/web/src/server/env.ts`
- Create: `apps/web/src/lib/{auth.ts,auth-client.ts}`
- Create: `apps/web/src/server/{auth-context.ts,rate-limit.ts}`
- Create: `apps/web/src/routes/api/auth/$.ts`
- Test: `apps/web/src/server/__tests__/{auth-config.test.ts,rate-limit.test.ts}`

**Interfaces:**
- Produces:
  - `createAuth(env: DocketEnv, ctx?: ExecutionContext)` — per-request Better Auth instance (D1 Drizzle adapter, Email+Password, env-gated GitHub OAuth, `@better-auth/api-key` with scopes `cases:read`/`cases:write`/`mcp:read`/`mcp:write`, env-gated Turnstile `captcha`, env-gated `genericOAuth` OIDC when `OIDC_ISSUER_URL` + `OIDC_CLIENT_ID` + `OIDC_CLIENT_SECRET` set, `DOCKET_BOOTSTRAP_ADMIN_EMAIL` bootstrap hook, `ipAddressHeaders: ['cf-connecting-ip']`, `ctx.waitUntil`).
  - `resolveAuthActor(request: Request, env: DocketEnv, ctx?: ExecutionContext): Promise<AuthActor | null>` — resolves Browser Session Cookie OR `x-api-key` / `Authorization: Bearer dk_...` into unified `{ user, apiKeyId?, scopes, via: 'session' | 'api_key' }`, rejecting banned users.
  - `consumeRateLimit(db: DocketDb, opts: { userId: string; action: RateLimitAction; limit: number; windowSeconds: number; nowMs?: number }): Promise<{ allowed: boolean; remaining: number; resetAt: number }>`.

- [ ] **Step 1: Write failing tests (pinning Review Focus #5)**
  - `rate-limit.test.ts`:
    - Browser session request (`via: 'session'`) + API Key A request + API Key B request all sharing `userId: 'u_1'` hit the same `rateLimitBuckets` row and block request `limit + 1` with `allowed: false`;
    - Different `userId: 'u_2'` is unaffected;
    - Window rollover resets counter cleanly.
  - `auth-config.test.ts`:
    - `createAuth` omits GitHub OAuth, Turnstile, and `genericOAuth` when env vars are absent;
    - enables `genericOAuth` when `OIDC_ISSUER_URL`, `OIDC_CLIENT_ID`, and `OIDC_CLIENT_SECRET` are set;
    - sets `ipAddressHeaders: ['cf-connecting-ip']` and rejects `ENABLE_SIGNUPS=false`.
- [ ] **Step 2: Run tests to verify failure**
  - Run: `pnpm exec vp test --project web auth-config rate-limit`
  - Expected: FAIL.
- [ ] **Step 3: Implement `env.ts`, `auth.ts`, `auth-client.ts`, `auth-context.ts`, `rate-limit.ts`, and `/api/auth/$` route**
- [ ] **Step 4: Run tests and lint**
  - Run: `pnpm exec vp test --project web auth-config rate-limit && pnpm lint`
  - Expected: PASS, zero warnings.
- [ ] **Step 5: Commit**
  - `git add apps/web/src && git commit -m "feat(web): add better-auth with generic oidc, api keys, and unified root rate limiter"`

---

### Task 5: Cost Guardrails, Exhibit Verification Pipeline & Full oRPC Routers

**Files:**
- Create: `apps/web/src/server/{budgets.ts,exhibit-fetcher.ts,exhibit-workflow.ts}`
- Create: `apps/web/src/server.ts`
- Create: `apps/web/src/server/orpc/{context.ts,cases.ts,exhibits.ts,challenges.ts,comments.ts,precedents.ts,evaluations.ts,api-keys.ts,router.ts}`
- Create: `apps/web/src/routes/api/rpc/$.ts`, `apps/web/src/lib/orpc-client.ts`
- Test: `apps/web/src/server/__tests__/{budgets.test.ts,exhibit-fetcher.test.ts,orpc-cases.test.ts}`

**Interfaces:**
- Produces:
  - `tryConsumeDailyBudget(db, resource: 'ai_eval' | 'ai_copilot' | 'browser_run' | 'workflow_run', maxDaily: number, dateUtc?: string): Promise<{ allowed: boolean; used: number; limit: number }>`.
  - `verifyExhibitUrl(url: string, deps: { db; bucket?; browser?; env; fetchFn?; userId?: string }): Promise<ExhibitVerificationResult>` — L0 24h `exhibitUrlCache` -> L1 SSRF-guarded HTTP fetch (max 3 re-validated redirects, body size & timeout cap) -> L2 `env.BROWSER` ONLY when `ENABLE_BROWSER_RUN=true` && text `< 200` chars && global/user budget available; writes normalized snapshot metadata JSON (`<= 32 KB`) to R2 `EXHIBITS_BUCKET` when bound.
  - `ExhibitVerificationWorkflow extends WorkflowEntrypoint<DocketEnv, { exhibitId: string; caseId: string; url: string; userId: string }>` (`<= 3` steps, `retries: { limit: 1 }`).
  - `appRouter` mounted at `/api/rpc/$` with `cases`, `exhibits`, `challenges`, `comments`, `precedents`, `evaluations`, `apiKeys`.
  - Anonymous read endpoints (`cases.list`, `cases.getBySlug`) emit `Cache-Control: public, s-maxage=30, stale-while-revalidate=120`.
  - `apps/web/src/server.ts` exports `ExhibitVerificationWorkflow` and default `createServerEntry({ fetch })`.

- [ ] **Step 1: Write failing tests (pinning Review Focus #2, #3, #4)**
  - `budgets.test.ts`: enforces exact `maxDaily` ceiling, returns `allowed: false` without throwing when exhausted, resets on next UTC date.
  - `exhibit-fetcher.test.ts`:
    - returns cached result on 24h `exhibitUrlCache` hit without calling `fetchFn` or `browser`;
    - blocks redirect from `https://example.com` -> `https://169.254.169.254/latest/meta-data`;
    - skips `browser` when L1 fetch yields `>= 200` chars;
    - escalates to `browser` when L1 yields `< 200` chars AND budget allows;
    - degrades cleanly to L1 result (no HTTP 500) when `dailyBudgets` for `browser_run` is at `MAX_DAILY_BROWSER_RUNS` or `ENABLE_BROWSER_RUN=false`;
    - truncates/caps R2 snapshot JSON at `<= 32768` bytes.
  - `orpc-cases.test.ts`:
    - enforces `author` cannot self-promote to `VIABLE` or resolve another user's `EVIDENCE` challenge;
    - verifies `cases.list` uses FTS5 for non-empty `query` and clamps `limit <= 50`;
    - verifies `MAINTENANCE_READ_ONLY=true` rejects mutations with `503` while allowing reads.
- [ ] **Step 2: Run tests to verify failure**
  - Run: `pnpm exec vp test --project web budgets exhibit-fetcher orpc-cases`
  - Expected: FAIL.
- [ ] **Step 3: Implement `budgets.ts`, `exhibit-fetcher.ts`, `exhibit-workflow.ts`, `server.ts`, oRPC routers, `/api/rpc/$`, and `orpc-client.ts`**
- [ ] **Step 4: Run tests and lint**
  - Run: `pnpm exec vp test --project web budgets exhibit-fetcher orpc-cases && pnpm lint`
  - Expected: PASS, zero warnings.
- [ ] **Step 5: Commit**
  - `git add apps/web/src && git commit -m "feat(web): add cost guardrails, fetch-first exhibit workflow, and orpc routers"`

---

### Task 6: Vercel AI SDK + OpenUI Evaluation & Copilot Pipeline

**Files:**
- Create: `apps/web/src/server/ai/{provider.ts,heuristic.ts,evaluate.ts}`
- Create: `apps/web/src/routes/api/ai/evaluate.ts`
- Create: `apps/web/src/components/openui/docket-library.tsx`
- Test: `apps/web/src/server/ai/__tests__/evaluate.test.ts`

**Interfaces:**
- Produces:
  - `runStructuredEvaluation({ mode: 'evaluate' | 'draft' | 'copilot'; caseData; exhibits; prompt?; env; db; userId?; byokApiKey? }): Promise<EvaluationResult>` — enforces Dual-LLM isolation (zero DB write tools passed to LLM), `maxOutputTokens` (`1500` evaluate / `800` draft/copilot), stateless `x-ai-api-key` BYOK bypass (never stored/logged), `dailyBudgets` check, `ENABLE_AI_EVALUATIONS` kill switch, and automatic fallback to `heuristic.ts` when key missing or budget exhausted.
  - `compileEvaluationToOpenUI(evalResult): DocketOpenUISpec` — deterministic compiler producing validated block list for `VerdictBanner`, `ScoreBreakdown`, `KillCriteriaList`, `EvidenceLedgerTable`, `ExhibitReferenceCard`, `NextExperimentCard`.
  - `POST /api/ai/evaluate`: rejects anonymous callers for LLM execution (`401`); streams via Vercel AI SDK `toUIMessageStreamResponse()` or deterministic heuristic stream.
  - `DocketOpenUIRenderer` (client-only component wrapping `@openuidev/react-lang` / `@openuidev/react-ui` with Docket `shadcn/ui` components).

- [ ] **Step 1: Write failing tests (pinning Review Focus #4)**
  - `evaluate.test.ts`:
    - returns deterministic heuristic evaluation with valid `killCriteria` and `evidenceLedger` when `AI_API_KEY` is unset;
    - when `dailyBudgets` for `ai_eval` equals `MAX_DAILY_AI_EVALS`, degrades gracefully to heuristic evaluation (`degradedReason: 'DAILY_BUDGET_EXHAUSTED'`) with HTTP 200 (never 500);
    - when request carries `x-ai-api-key`, bypasses platform `dailyBudgets` increment and never logs/returns the key value;
    - when `ENABLE_AI_EVALUATIONS=false`, forces heuristic fallback even if `AI_API_KEY` is set;
    - `mode: 'draft'` and `mode: 'copilot'` execute zero D1 writes.
- [ ] **Step 2: Run tests to verify failure**
  - Run: `pnpm exec vp test --project web evaluate`
  - Expected: FAIL.
- [ ] **Step 3: Implement AI provider factory, heuristic generator, OpenUI compiler, `/api/ai/evaluate` route, and client-only `docket-library.tsx`**
- [ ] **Step 4: Run tests and lint**
  - Run: `pnpm exec vp test --project web evaluate && pnpm lint`
  - Expected: PASS, zero warnings.
- [ ] **Step 5: Commit**
  - `git add apps/web/src && git commit -m "feat(web): add dual-llm ai evaluation pipeline, byok fallback, and openui library"`

---

### Task 7: Interactive Web Vertical Slice (`/` + `/submit` + `/cases/$slug` + `/settings/keys` + `/sign-in`)

**Files:**
- Create: `apps/web/src/components/editor/tiptap-editor.tsx` (client-only editor + sanitized JSON viewer)
- Create: `apps/web/src/components/cases/{case-card.tsx,score-breakdown.tsx,exhibit-list.tsx,challenge-list.tsx,precedent-list.tsx}`
- Create: `apps/web/src/routes/{index.tsx,submit.tsx,sign-in.tsx}`
- Create: `apps/web/src/routes/cases/$slug.tsx`
- Create: `apps/web/src/routes/settings/keys.tsx`
- Test: `apps/web/src/components/__tests__/case-ui.test.tsx`

**Interfaces:**
- Consumes: `orpc-client.ts`, `auth-client.ts`, `DocketOpenUIRenderer`, `@judexlabs/docket-protocol`.
- Produces: complete interactive Docket experience with SSR loader data on `/` and `/cases/$slug`, client-only hydration boundaries around Tiptap and OpenUI, editorial Paper Light / Obsidian Dark theme switcher, and `/settings/keys` Agent Key preset (default checking all 4 scopes).

- [ ] **Step 1: Write failing component/rendering tests**
  - `case-ui.test.tsx`:
    - `CaseCard` renders lifecycle badge, quality tier, 4D/composite score (`tabular-nums`), and shows unverified hint when `verifiedExhibitCount === 0`;
    - `ChallengeList` hides "Mark Addressed" control for non-challenger non-mod authors;
    - `ExhibitList` displays `PENDING` / `VERIFIED` / `UNVERIFIED` status and short SHA-256 fingerprint without rendering raw third-party HTML.
- [ ] **Step 2: Run tests to verify failure**
  - Run: `pnpm exec vp test --project web case-ui`
  - Expected: FAIL.
- [ ] **Step 3: Build Tiptap client-only editor/viewer, case components, and all 5 routes**
  - On `/submit`: include live draft AI + OpenUI critique panel with optional stateless BYOK key input (`localStorage`/memory only, sent via `x-ai-api-key`).
  - On `/cases/$slug`: render SSR metadata + Exhibits + OpenUI Panel evaluation + Copilot follow-up + Challenges + Tiptap comment thread + Precedents + Vote controls.
- [ ] **Step 4: Run web tests, build, and lint**
  - Run: `pnpm --filter @judexlabs/docket-web build && pnpm exec vp test --project web && pnpm lint`
  - Expected: PASS, zero warnings.
- [ ] **Step 5: Commit**
  - `git add apps/web/src && git commit -m "feat(web): implement docket directory, submit flow, case dossier, and api key settings"`

---

### Task 8: Remote `/api/mcp`, CLI (`@judexlabs/docket`), Local `stdio` MCP (`@judexlabs/docket-mcp`) & Multi-Harness Plugin

**Files:**
- Create: `apps/web/src/server/mcp/handler.ts`, `apps/web/src/routes/api/mcp.ts`
- Create: `packages/cli/{package.json,tsconfig.json,vite.config.ts}`, `packages/cli/src/{index.ts,config.ts,client.ts,commands.ts}`
- Create: `packages/mcp/{package.json,tsconfig.json,vite.config.ts}`, `packages/mcp/src/{index.ts,server.ts,tools.ts}`
- Create: `plugins/docket/{.antigravity-plugin/plugin.json,.claude-plugin/plugin.json,.codex-plugin/plugin.json,.mcp.json,mcp_config.json,rules/AGENTS.md,skills/docket/SKILL.md}`
- Create: `.agents/plugins/marketplace.json`, `.claude-plugin/marketplace.json`
- Test: `apps/web/src/server/mcp/__tests__/handler.test.ts`, `packages/cli/src/__tests__/commands.test.ts`, `packages/mcp/src/__tests__/tools.test.ts`

**Interfaces:**
- Produces:
  - 7 MCP tools shared conceptually between remote `/api/mcp` and local `stdio` `@judexlabs/docket-mcp`:
    - Read (anonymous, spotlighted): `docket_search_cases`, `docket_search_kill_log`, `docket_get_case`
    - Write (requires `mcp:write` + `cases:write` API key): `docket_file_case`, `docket_add_exhibit`, `docket_add_challenge`, `docket_add_precedent`
  - CLI subcommands: `docket login --url <base> --key <key>`, `docket search [query] [--dismissed] [--sort hot|top]`, `docket inspect <slug> [--json]`, `docket file ...`, `docket exhibit add <slug> ...`, `docket challenge <slug> ...`, `docket precedent add <slug> ...`.
  - Plugin `.mcp.json` & `mcp_config.json`: invoke `npx -y @judexlabs/docket-mcp` defaulting `DOCKET_API_URL` to `https://docket.judexlabs.com`.

- [ ] **Step 1: Write failing tests for remote MCP, CLI, and local MCP**
  - `handler.test.ts`: anonymous `docket_search_kill_log` succeeds and wraps excerpts in `<<<DOCKET_UNTRUSTED_<16-hex>>>>` + `content_trust: "untrusted_external_data"` + sets `Cache-Control: public, s-maxage=30, stale-while-revalidate=120`; write tool `docket_file_case` rejects anonymous callers (`401`) and keys missing `mcp:write` or `cases:write` (`403`).
  - `commands.test.ts`: verifies CLI argument parsing and oRPC payload dispatch for `search --dismissed`, `inspect --json`, and `exhibit add`.
  - `tools.test.ts`: verifies all 7 tool definitions register cleanly and pass read outputs through `formatMcpCasePayload`.
- [ ] **Step 2: Run tests to verify failure**
  - Run: `pnpm exec vp test --project cli --project mcp && pnpm exec vp test --project web mcp`
  - Expected: FAIL.
- [ ] **Step 3: Implement remote `/api/mcp`, `packages/cli`, `packages/mcp`, `plugins/docket`, and root marketplace manifests**
  - Run `pnpm build` before final test verification so built `dist/` outputs of `cli` and `mcp` are exercised.
- [ ] **Step 4: Run full workspace verification & public hygiene scan**
  - Run: `pnpm build && pnpm lint && pnpm test`
  - Run a hygiene grep across `packages apps plugins cases README.md AGENTS.md` confirming zero absolute home-directory paths, secrets, or references to private repositories.
  - Expected: exit 0, zero warnings, zero leaked paths/private references.
- [ ] **Step 5: Commit**
  - `git add -A && git commit -m "feat: add remote/stdio mcp servers, cli, and multi-harness docket plugin"`

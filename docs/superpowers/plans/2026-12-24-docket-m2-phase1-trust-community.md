# Docket M2 Phase 1 — Trust, Evidence Grounding, Moderation & Community Loop Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the unified M2 D1 migration (`0002_m2_trust_and_evals.sql`), protocol v1.1 contracts, exhibit excerpt-grounding verification with real `@cloudflare/puppeteer` Browser Rendering, an anti-farming idempotent reputation engine + `/u/$handle` profile, contributor `@handle` attribution, vote withdrawal, anti-bait-and-switch `cases.update`, precedent verification, and the `/mod` moderation console.

**Architecture:** One hand-authored D1 migration (`0002_m2_trust_and_evals.sql`) evolves `cases`, `exhibits`, `exhibit_url_cache`, `precedents`, `evaluations`, adds `panel_runs`, and creates composite/lookup indexes used across all three M2 phases. Pure matching, lifecycle, scoring, and export-formatting primitives live in `@judexlabs/docket-protocol`; `apps/web` wires them into `ExhibitVerificationWorkflow`, oRPC routers (`cases`, `exhibits`, `challenges`, `precedents`, `comments`, `users`, `moderation`), and SSR routes (`/cases/$slug`, `/u/$handle`, `/mod`).

**Tech Stack:** TypeScript 7, Zod v4, TanStack Start + React 19, oRPC, Drizzle ORM + Cloudflare D1 (SQLite + FTS5), Cloudflare Workflows, `@cloudflare/puppeteer`, `vite-plus` (`vp check --deny-warnings`, `vp test`, `vp build`).

**Spec:** `docs/superpowers/specs/2026-12-24-docket-m2-design.md`

## Global Constraints

- Public `Apache-2.0` repository (`cases/` `CC BY-SA 4.0`); zero `file:../`, zero private repo/service references, zero secrets or local absolute paths.
- Cloudflare Workers runtime: `compatibility_date >= "2026-08-04"`, `nodejs_compat`; construct `createAuth(env, ctx)` and `createDb(env.DB)` per request; never use KV for session revocation or strict rate limits.
- Hand-authored D1 migrations only (`0002_m2_trust_and_evals.sql`); keep `apps/web/src/db/schema.ts` in exact sync and never overwrite FTS5 triggers with `drizzle-kit generate`.
- `@interfere/landmines`: `<= 500` lines/file, `<= 6` exports/module (except explicit `vite.config.ts` allowlist for `packages/protocol/src/index.ts`, `packages/protocol/src/schemas.ts`, `apps/web/src/db/schema.ts`), `"landmines/no-scripts-directory": "error"`, zero `vi.fn`/`vi.spyOn`/`vi.mock`, test helpers imported from `'vite-plus/test'`, zero `vp check --deny-warnings` warnings.
- Never mark an exhibit `VERIFIED` automatically without `httpStatus` 2xx, non-empty fetched text, AND `excerptMatchStatus` in `['EXACT', 'PARTIAL']`.
- Never let non-moderators lock `PRECEDENT` lifecycle state or inflate `PRECEDENT_BACKED` tier with `PENDING`/`REJECTED` precedents.

## Review Focus

1. **Fabricated quote on valid 200 URL is rejected**: submitting a real `https://` URL with an invented excerpt must result in `excerptMatchStatus = 'MISMATCH'`, `verificationStatus = 'UNVERIFIED'`, `verificationNote = 'EXCERPT_MISMATCH'`, and populated `fetchedPreview` (pinned in Task 3).
2. **L1 cached `MISMATCH` upgrades once to L2 Browser Rendering**: a JS-rendered page whose L1 fetch returned `>= 200` chars of chrome triggers L2 on `MISMATCH` (updating cache `fetch_source = 'browser'`), while a cache entry already at `fetch_source = 'browser'` never re-spends browser quota (pinned in Task 3).
3. **Reversible reputation & anti-farming**: flipping exhibit `VERIFIED -> UNVERIFIED -> VERIFIED` nets `+5`, toggling votes `+1 -> 0 -> +1 -> -1` stays exact within `[-10, +50]` per case with user floor `0`, empty self-dismiss awards `0`, and self-challenge or unverified-exhibit challenge resolution awards `0` (pinned in Task 4).
4. **Bait-and-switch `cases.update` demotion**: editing `title`, `oneLiner`, `targetPersona`, or `bodyJson` on a `VIABLE` case demotes it to `EXAMINING`, sets `editedAt`, updates FTS5, and marks prior evaluations outdated; editing `DISMISSED`/`PRECEDENT` fails `403` (pinned in Task 5).
5. **Precedent moderation boundary**: regular user precedents land `PENDING` (visible with badge, excluded from `precedentCount`, `heatScore`, `PRECEDENT_BACKED`, and `PRECEDENT` state); `REJECTED` precedents disappear from public `getBySlug`/`listByCase`/MCP/exports while remaining visible in `/mod` and to their author (pinned in Task 6).

## File Structure

- Create: `apps/web/src/db/migrations/0002_m2_trust_and_evals.sql` — unified M2 DDL, backfills, `panel_runs`, and composite/lookup indexes.
- Modify: `apps/web/src/db/schema.ts`, `apps/web/src/db/seed-types.ts`, `apps/web/src/db/seed.ts`, `apps/web/src/db/seed-sql.ts`, `apps/web/src/db/schema-seed.test.ts` — Drizzle parity and seed updates.
- Create: `packages/protocol/src/excerpt-match.ts` & `excerpt-match.test.ts` — `matchExhibitExcerpt`.
- Create: `packages/protocol/src/export-markdown.ts` & `export-markdown.test.ts` — `formatCaseExportMarkdown`.
- Modify: `packages/protocol/src/schemas.ts`, `lifecycle.ts`, `scoring.ts`, `index.ts`, `lifecycle.test.ts`, `scoring.test.ts`, `vite.config.ts` — `ExcerptMatchStatus`, `PrecedentVerificationStatus`, `CaseExportSchema` v1.0/v1.1 union, `substantive_edit` transition, verified-precedent scoring.
- Create: `apps/web/src/server/browser-adapter.ts` & `browser-adapter.test.ts` — `@cloudflare/puppeteer` adapter with SSRF request interception.
- Modify: `apps/web/package.json`, `apps/web/wrangler.jsonc`, `apps/web/src/server/env.ts`, `apps/web/src/server/exhibit-fetcher.ts`, `apps/web/src/server/exhibit-workflow.ts`, `apps/web/src/server/persist-exhibit.ts`, `apps/web/src/server/exhibit-fetcher.test.ts` — grounding verification + L1 `MISMATCH` escalation + Paid defaults.
- Create: `apps/web/src/server/reputation.ts` & `reputation.test.ts` — idempotent append-only reputation ledger.
- Create: `apps/web/src/server/orpc/users.ts`, `apps/web/src/routes/u/$handle.tsx` — user profile API and SSR page.
- Create: `apps/web/src/server/orpc/moderation.ts`, `apps/web/src/routes/mod.tsx`, `apps/web/src/server/moderation-and-reputation.test.ts` — `/mod` queues, unhide, precedent verification tests.
- Modify: `apps/web/src/server/case-aggregates.ts`, `apps/web/src/server/orpc/router.ts`, `cases-read.ts`, `cases.ts`, `exhibits.ts`, `challenges.ts`, `precedents.ts`, `comments.ts`, `apps/web/src/server/mcp/hydrate.ts`, `apps/web/src/server/web-loaders.ts` — contributor `@handle` joins, `viewerVote`, vote `0` withdrawal, `cases.update`, `dismissReason`, `precedents.verify`, reputation hooks.
- Modify: `apps/web/src/lib/case/types.ts`, `apps/web/src/routes/cases/$slug.tsx`, `apps/web/src/components/cases/{case-card,exhibit-list,challenge-list,precedent-list,comment-thread}.tsx`, `apps/web/src/components/shell/site-header.tsx`, `apps/web/src/components/case-ui.test.tsx` — Phase 1 UI wiring.

---

### Task 1: Unified M2 D1 Migration (`0002_m2_trust_and_evals.sql`), Drizzle Schema & Seed Parity

**Files:**
- Create: `apps/web/src/db/migrations/0002_m2_trust_and_evals.sql`
- Modify: `apps/web/src/db/schema.ts`
- Modify: `apps/web/src/db/seed-types.ts`, `apps/web/src/db/seed.ts`, `apps/web/src/db/seed-sql.ts`
- Modify: `vite.config.ts`
- Test: `apps/web/src/db/schema-seed.test.ts`

**Interfaces:**
- Consumes: `apps/web/src/db/migrations/0000_init.sql`, `0001_auth_parity.sql`
- Produces:
  - `schema.panelRuns` table in `apps/web/src/db/schema.ts`
  - New columns on `schema.cases` (`dismissReason`, `editedAt`), `schema.exhibits` (`excerptMatchStatus`, `excerptMatchScore`, `fetchedPreview`, `verificationNote`), `schema.exhibitUrlCache` (`fetchSource`), `schema.precedents` (`verificationStatus`, `verifiedBy`, `verifiedAt`), `schema.evaluations` (`panelRunId`)
  - All 12 composite/lookup indexes from Spec Section 4.3

- [ ] **Step 1: Add failing migration & schema assertions in `apps/web/src/db/schema-seed.test.ts`**

Add tests asserting:
- `schema.panelRuns` is exported and `panel_runs` table enforces status & consensus_verdict CHECK constraints.
- Applying `0000` + `0001` + inserting legacy rows (`VERIFIED` exhibit, `UNVERIFIED` exhibit, `PENDING` exhibit, M1 precedent) + applying `0002_m2_trust_and_evals.sql` backfills `exhibits.excerpt_match_status` (`EXACT` / `UNCHECKED` / `PENDING`) and `precedents.verification_status` (`VERIFIED`).
- Running `buildSeedSql()` on a freshly migrated DB inserts seeded `VERIFIED` exhibits with `excerpt_match_status = 'EXACT'` and seeded precedents with `verification_status = 'VERIFIED'`.
- All 12 new indexes exist in `sqlite_master`.

- [ ] **Step 2: Run test to verify failure**

Run: `pnpm exec vp test --project web apps/web/src/db/schema-seed.test.ts`
Expected: FAIL (`panelRuns` undefined, missing `0002_m2_trust_and_evals.sql`).

- [ ] **Step 3: Write `0002_m2_trust_and_evals.sql`, update `schema.ts`, seed files, and `vite.config.ts`**

- Author `0002_m2_trust_and_evals.sql` with exact DDL, CHECK constraints, backfill `UPDATE`s, `panel_runs` table, and all 12 indexes per Spec Section 4.
- Mirror all columns, `panelRuns` table, and indexes in `apps/web/src/db/schema.ts`; bump `vite.config.ts` `landmines/max-exports-per-module` allowlist for `apps/web/src/db/schema.ts` from `18` to `19`.
- Update `seed-types.ts`, `seed.ts`, and `seed-sql.ts` to populate `excerpt_match_status` (`'EXACT'` for verified seeded exhibits), `verification_status: 'VERIFIED'` for seeded precedents, and `dismiss_reason` on seeded dismissed cases.

- [ ] **Step 4: Run test to verify pass**

Run: `pnpm exec vp test --project web apps/web/src/db/schema-seed.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/db/migrations/0002_m2_trust_and_evals.sql apps/web/src/db/schema.ts apps/web/src/db/seed-types.ts apps/web/src/db/seed.ts apps/web/src/db/seed-sql.ts apps/web/src/db/schema-seed.test.ts vite.config.ts
git commit -m "feat(db): add unified M2 migration 0002, panel_runs table, and composite indexes"
```

---

### Task 2: Protocol v1.1 Foundation (`excerpt-match`, Edit Demotion, Precedent Status & Export v1.1)

**Files:**
- Create: `packages/protocol/src/excerpt-match.ts`
- Create: `packages/protocol/src/export-markdown.ts`
- Modify: `packages/protocol/src/schemas.ts`, `lifecycle.ts`, `scoring.ts`, `index.ts`
- Modify: `vite.config.ts`
- Test: `packages/protocol/src/excerpt-match.test.ts`, `export-markdown.test.ts`, `lifecycle.test.ts`, `scoring.test.ts`

**Interfaces:**
- Consumes: `stripInvisibleAndComments` from `packages/protocol/src/sanitize.ts`
- Produces (exported from `@judexlabs/docket-protocol`):
  - `ExcerptMatchStatusSchema` (`'PENDING' | 'EXACT' | 'PARTIAL' | 'MISMATCH' | 'UNCHECKED'`), `PrecedentVerificationStatusSchema` (`'PENDING' | 'VERIFIED' | 'REJECTED'`)
  - `matchExhibitExcerpt(submittedExcerpt: string, fetchedText: string): { status: 'EXACT' | 'PARTIAL' | 'MISMATCH'; score: number; matchedPreview: string }`
  - `canTransitionCase` extended with optional `editReason?: 'substantive_edit'` allowing `VIABLE -> EXAMINING` for `'author' | 'mod' | 'admin' | 'system'`
  - `computeCaseScores` accepting optional `verificationStatus?: PrecedentVerificationStatus` on `precedents` (defaults to `'VERIFIED'` for backwards compatibility; excludes `'PENDING'` and `'REJECTED'` from `shippedOrShutdownPrecedentCount`, `heatScore`, and `PRECEDENT_BACKED`)
  - `CaseExportSchema` accepting `schemaVersion: z.enum(['1.0.0', '1.1.0'])` with optional `dismissReason`, `editedAt`, exhibit `excerptMatchStatus`, precedent `verificationStatus`
  - `formatCaseExportMarkdown(exported: CaseExport): string`

- [ ] **Step 1: Write failing protocol tests**

- `packages/protocol/src/excerpt-match.test.ts`: test exact substring (`EXACT`, `1.0`), NFKC/curly-quote/whitespace normalization, CJK substring & token overlap, minor ellipsis sliding window (`PARTIAL`, `>= 0.72` with `>= 4` tokens), short excerpt `< 4` tokens requiring exact match, fabricated excerpt returning `MISMATCH`, and `matchedPreview <= 600` chars.
- `packages/protocol/src/export-markdown.test.ts`: test `formatCaseExportMarkdown` includes title, lifecycle state, `dismissReason` when present, scores table, exhibits with match status, challenges, evaluations, precedents, and CC BY-SA 4.0 attribution footer.
- `packages/protocol/src/lifecycle.test.ts`: test `VIABLE -> EXAMINING` allowed with `{ actor: 'author', editReason: 'substantive_edit' }`, rejected on `DISMISSED`/`PRECEDENT`, and still rejected without `editReason` when `verifiedExhibitCount > 0`.
- `packages/protocol/src/scoring.test.ts`: test `PENDING` and `REJECTED` terminal precedents do NOT grant `PRECEDENT_BACKED` or `+12` weightedPoints, while `VERIFIED` terminal precedents do; test `CaseExportSchema` parses both `'1.0.0'` (`cases/2026/sample-case.json`) and `'1.1.0'`.

- [ ] **Step 2: Run protocol tests to verify failure**

Run: `pnpm exec vp test --project protocol`
Expected: FAIL on missing exports/behaviors.

- [ ] **Step 3: Implement protocol modules and build `@judexlabs/docket-protocol`**

- Implement `excerpt-match.ts`, `export-markdown.ts`, update `schemas.ts`, `lifecycle.ts`, `scoring.ts`, `index.ts`.
- Adjust `vite.config.ts` `landmines/max-exports-per-module` allowlist minimally for `packages/protocol/src/index.ts` and `schemas.ts`.
- Rebuild protocol dist (`pnpm --filter @judexlabs/docket-protocol build`).

- [ ] **Step 4: Run protocol tests & lint**

Run: `pnpm --filter @judexlabs/docket-protocol build && pnpm exec vp test --project protocol`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/protocol vite.config.ts
git commit -m "feat(protocol): add excerpt grounding matcher, edit demotion, precedent verification, and export v1.1"
```

---

### Task 3: Exhibit Excerpt Grounding, L1 `MISMATCH` Escalation & `@cloudflare/puppeteer` Adapter

**Files:**
- Create: `apps/web/src/server/browser-adapter.ts`
- Modify: `apps/web/package.json`, `apps/web/wrangler.jsonc`, `apps/web/src/server/env.ts`
- Modify: `apps/web/src/server/exhibit-fetcher.ts`, `exhibit-workflow.ts`, `persist-exhibit.ts`
- Test: `apps/web/src/server/browser-adapter.test.ts`, `apps/web/src/server/exhibit-fetcher.test.ts`

**Interfaces:**
- Consumes: `matchExhibitExcerpt`, `validateExhibitUrl` from `@judexlabs/docket-protocol`
- Produces:
  - `createCloudflareBrowserAdapter(binding: Fetcher, opts?: { launchImpl?: typeof puppeteer.launch }): ExhibitBrowserAdapter`
  - `ExhibitVerificationResult` extended with `excerptMatchStatus`, `excerptMatchScore`, `fetchedPreview`, `verificationNote`, `fetchSource: 'fetch' | 'browser'`
  - `verifyExhibitUrl(url, deps)` accepting optional `submittedExcerpt?: string`
  - `wrangler.jsonc` Paid defaults (`ENABLE_BROWSER_RUN: "true"`, `MAX_DAILY_BROWSER_RUNS: "60"`, `MAX_DAILY_WORKFLOW_RUNS: "500"`, `MAX_DAILY_AI_EVALS: "100"`, `MAX_DAILY_AI_COPILOT: "200"`)

- [ ] **Step 1: Write failing tests for browser adapter & exhibit grounding**

- `apps/web/src/server/browser-adapter.test.ts`: inject a fake `launchImpl` to verify resource interception aborts `image`/`media`/`font`/`stylesheet`, aborts SSRF-disallowed private-IP subrequests/redirects via `validateExhibitUrl`, extracts `document.body.innerText`, and always closes page & browser in `finally` even on error.
- `apps/web/src/server/exhibit-fetcher.test.ts`: add tests pinning:
  1. HTTP 200 with fabricated excerpt → `excerptMatchStatus: 'MISMATCH'`, `verificationStatus: 'UNVERIFIED'`, `verificationNote: 'EXCERPT_MISMATCH'`, `fetchedPreview` populated.
  2. HTTP 200 with matching excerpt → `EXACT` / `PARTIAL` and `verificationStatus: 'VERIFIED'`.
  3. HTTP 200 with `>= 200` chars of shell HTML + `MISMATCH` escalates to L2 browser adapter, updates `exhibit_url_cache` with `fetch_source = 'browser'` and up to `16_000` chars; subsequent `MISMATCH` against a `fetch_source = 'browser'` cache row does NOT re-invoke browser.
  4. `persistExhibitVerificationResult` persists `excerptMatchStatus`, `excerptMatchScore`, `fetchedPreview`, `verificationNote`.

- [ ] **Step 2: Run tests to verify failure**

Run: `pnpm exec vp test --project web apps/web/src/server/browser-adapter.test.ts apps/web/src/server/exhibit-fetcher.test.ts`
Expected: FAIL.

- [ ] **Step 3: Install `@cloudflare/puppeteer` and implement grounding + browser adapter**

- Run `pnpm --filter @judexlabs/docket-web add @cloudflare/puppeteer`.
- Implement `apps/web/src/server/browser-adapter.ts`.
- Update `exhibit-fetcher.ts` (16,000-char cache preview, `fetchSource`, `matchExhibitExcerpt` grounding, L1 `MISMATCH` → L2 escalation, `resolveBrowserAdapter` recognizing Fetcher bindings).
- Update `exhibit-workflow.ts` (`verify-url` reads `exhibits.excerptText` from D1 by `exhibitId` and passes `submittedExcerpt`), `persist-exhibit.ts` (persists match fields), and `wrangler.jsonc` Paid defaults.

- [ ] **Step 4: Run tests to verify pass**

Run: `pnpm exec vp test --project web apps/web/src/server/browser-adapter.test.ts apps/web/src/server/exhibit-fetcher.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add pnpm-lock.yaml apps/web/package.json apps/web/wrangler.jsonc apps/web/src/server/env.ts apps/web/src/server/browser-adapter.ts apps/web/src/server/browser-adapter.test.ts apps/web/src/server/exhibit-fetcher.ts apps/web/src/server/exhibit-workflow.ts apps/web/src/server/persist-exhibit.ts apps/web/src/server/exhibit-fetcher.test.ts
git commit -m "feat(web): add excerpt grounding verification and Cloudflare Puppeteer adapter"
```

---

### Task 4: Idempotent Anti-Farming Reputation Engine & `/u/$handle` Profile

**Files:**
- Create: `apps/web/src/server/reputation.ts`
- Create: `apps/web/src/server/orpc/users.ts`
- Create: `apps/web/src/routes/u/$handle.tsx`
- Modify: `apps/web/src/server/orpc/router.ts`, `apps/web/src/server/web-loaders.ts`
- Modify: `apps/web/src/server/persist-exhibit.ts`, `apps/web/src/server/orpc/exhibits.ts`, `challenges.ts`, `cases.ts`, `precedents.ts`
- Test: `apps/web/src/server/reputation.test.ts`

**Interfaces:**
- Consumes: `schema.reputationEvents`, `schema.user`
- Produces:
  - `syncExhibitVerificationReputation(db, { exhibitId, authorId, verified, nowMs }): Promise<number>`
  - `awardChallengeReputation(db, { challengeId, challengerId, caseAuthorId, kind: 'ADDRESSED' | 'CONFIRMED_FATAL', hasVerifiedLinkedExhibit, basis, nowMs }): Promise<number>`
  - `awardHonestSelfDismissReputation(db, { caseId, authorId, dismissReason, hasSubstantiveActivity, nowMs }): Promise<number>`
  - `awardPrecedentVerifiedReputation(db, { precedentId, authorId, outcome, nowMs }): Promise<number>`
  - `syncCaseVoteReputation(db, { caseId, caseAuthorId, voterId, prevVote, nextVote, nowMs }): Promise<number>`
  - `usersRouter.getByHandle` (`{ handle }`) and `loadUserProfile` server fn

- [ ] **Step 1: Write failing reputation & profile tests (`apps/web/src/server/reputation.test.ts`)**

Test:
- Exhibit `VERIFIED` grants `+5`; repeated `VERIFIED` grants `0`; mod flip to `UNVERIFIED` grants `-5`; flip back to `VERIFIED` grants `+5` (net `+5`).
- `CHALLENGE_ADDRESSED` grants `+4` only when `basis === 'EVIDENCE'`, `challengerId !== caseAuthorId`, and `hasVerifiedLinkedExhibit === true`; grants `0` for self-challenge, `HYPOTHESIS`, or unverified linked exhibit.
- `CHALLENGE_CONFIRMED_FATAL` grants `+20` once and excludes self-challenges.
- `HONEST_SELF_DISMISS` grants `+10` only when `dismissReason.trim().length >= 20` AND `hasSubstantiveActivity === true`; grants `0` on empty case self-dismiss.
- `CASE_VOTE_DELTA` ignores author self-vote, tracks `+1 -> 0 -> +1 -> -1` accurately, clamps per-case net vote rep to `[-10, +50]`, and floors `user.reputationScore` at `0`.
- `users.getByHandle` returns public stats, non-hidden cases, and recent reputation events (404 for unknown handle).

- [ ] **Step 2: Run test to verify failure**

Run: `pnpm exec vp test --project web apps/web/src/server/reputation.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `reputation.ts`, `users.ts`, `/u/$handle.tsx`, and wire triggers**

- Implement `reputation.ts` (append-only `reputation_events` + `MAX(0, reputation_score + delta)` update).
- Wire hooks into `persist-exhibit.ts` and `exhibits.verify`, `challenges.resolve` and `challenges.confirmFatal`, `cases.dismiss` and `cases.vote`, and `precedents.verify` (Task 6).
- Register `users: usersRouter` in `apps/web/src/server/orpc/router.ts`, add `loadUserProfile` in `web-loaders.ts`, and create SSR page `apps/web/src/routes/u/$handle.tsx`.

- [ ] **Step 4: Run test to verify pass**

Run: `pnpm exec vp test --project web apps/web/src/server/reputation.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/server/reputation.ts apps/web/src/server/reputation.test.ts apps/web/src/server/orpc/users.ts apps/web/src/server/orpc/router.ts apps/web/src/server/web-loaders.ts apps/web/src/routes/u/\$handle.tsx apps/web/src/server/persist-exhibit.ts apps/web/src/server/orpc/exhibits.ts apps/web/src/server/orpc/challenges.ts apps/web/src/server/orpc/cases.ts
git commit -m "feat(web): add idempotent anti-farming reputation engine and /u/\$handle profile"
```

---

### Task 5: Contributor `@handle` Attribution, Vote Withdrawal, `cases.update` & `dismissReason`

**Files:**
- Modify: `apps/web/src/server/orpc/cases-read.ts`, `cases.ts`, `exhibits.ts`, `comments.ts`, `precedents.ts`
- Modify: `apps/web/src/server/mcp/hydrate.ts`
- Test: `apps/web/src/server/orpc-cases.test.ts`, `apps/web/src/server/orpc-guards.test.ts`

**Interfaces:**
- Consumes: `canTransitionCase` (`editReason: 'substantive_edit'`), `syncCaseVoteReputation`, `awardHonestSelfDismissReputation`
- Produces:
  - `cases.getBySlug` returning `dismissReason`, `editedAt`, `viewerVote: -1 | 0 | 1`, plus `authorHandle` & `authorName` on every child exhibit, challenge, precedent, and comment
  - `cases.vote` accepting `value: z.union([z.literal(-1), z.literal(0), z.literal(1)])` (`0` deletes row)
  - `cases.update` (`{ caseId, title?, oneLiner?, targetPersona?, category?, bodyJson? }`) demoting `VIABLE -> EXAMINING` and setting `editedAt` when substantive fields change
  - `cases.dismiss` accepting optional `reason: z.string().max(500).optional()`

- [ ] **Step 1: Add failing tests in `orpc-cases.test.ts` and `orpc-guards.test.ts`**

Test:
- `cases.getBySlug` returns `authorHandle` on exhibits/challenges/precedents/comments and returns `viewerVote: 1` for authenticated voter and `0` for anonymous requests.
- `cases.vote({ caseId, value: 0 })` deletes the vote row and updates `voteScore` & author reputation.
- `cases.update` on a `VIABLE` case updates title/body/FTS5, sets `editedAt`, and demotes `lifecycleState` to `EXAMINING`; non-author non-mod gets `403`; editing `DISMISSED`/`PRECEDENT` gets `403`.
- `cases.dismiss({ caseId, reason })` persists `dismissReason` and awards `+10` rep only when substantive precondition holds.

- [ ] **Step 2: Run tests to verify failure**

Run: `pnpm exec vp test --project web apps/web/src/server/orpc-cases.test.ts apps/web/src/server/orpc-guards.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement oRPC router & hydrator updates**

- Join `user` for `authorHandle`/`authorName` across `cases-read.ts`, `exhibits.ts`, `comments.ts`, `precedents.ts`, and `hydrate.ts`.
- Add `viewerVote` query in `cases.getBySlug` gated strictly on `context.actor !== null`.
- Update `cases.vote` to read previous vote, delete on `0`, upsert on `-1 | 1`, and invoke `syncCaseVoteReputation`.
- Add `cases.update` with `canTransitionCase(..., { editReason: 'substantive_edit' })` demotion and update `cases.dismiss` to store `dismissReason` and call `awardHonestSelfDismissReputation`.

- [ ] **Step 4: Run tests to verify pass**

Run: `pnpm exec vp test --project web apps/web/src/server/orpc-cases.test.ts apps/web/src/server/orpc-guards.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/server/orpc/cases-read.ts apps/web/src/server/orpc/cases.ts apps/web/src/server/orpc/exhibits.ts apps/web/src/server/orpc/comments.ts apps/web/src/server/orpc/precedents.ts apps/web/src/server/mcp/hydrate.ts apps/web/src/server/orpc-cases.test.ts apps/web/src/server/orpc-guards.test.ts
git commit -m "feat(web): add contributor handles, vote withdrawal, cases.update demotion, and dismiss reasons"
```

---

### Task 6: Precedent Verification Flow, `moderationRouter` & `/mod` Console

**Files:**
- Create: `apps/web/src/server/orpc/moderation.ts`
- Create: `apps/web/src/routes/mod.tsx`
- Modify: `apps/web/src/server/orpc/precedents.ts`, `cases-read.ts`, `exhibits.ts`, `router.ts`
- Modify: `apps/web/src/server/case-aggregates.ts`, `apps/web/src/server/mcp/hydrate.ts`
- Test: `apps/web/src/server/moderation-and-reputation.test.ts`

**Interfaces:**
- Consumes: `requireModOrAdmin`, `awardPrecedentVerifiedReputation`, `recomputeCaseAggregates`
- Produces:
  - `precedents.verify({ precedentId, status: 'VERIFIED' | 'REJECTED' })`
  - `moderationRouter`: `listPendingPrecedents`, `listUnverifiedExhibits`, `listHiddenContent`, `unhideCase`, `unhideComment`
  - `/mod` SSR route (mod/admin only)

- [ ] **Step 1: Write failing moderation & precedent-verification tests (`apps/web/src/server/moderation-and-reputation.test.ts`)**

Test:
- Regular user `precedents.add` creates `verificationStatus: 'PENDING'`; `cases.precedentCount`, `qualityTier`, and `lifecycleState` remain unchanged.
- `mod` calling `precedents.verify({ precedentId, status: 'VERIFIED' })` transitions terminal outcome to `PRECEDENT`, increments `precedentCount`, updates `qualityTier` to `PRECEDENT_BACKED`, and awards `+15` rep to precedent author.
- `mod` calling `precedents.verify({ precedentId, status: 'REJECTED' })` hides precedent from anonymous/other-user `cases.getBySlug`, `precedents.listByCase`, and `hydratePublicCasesBatch`, while keeping it visible to `/mod` and the precedent author.
- `moderation.*` endpoints return `403` for regular users; `unhideCase` and `unhideComment` restore visibility and recompute `commentCount`.
- `exhibits.verify` records `verificationNote = 'MOD_OVERRIDE'` while preserving `excerptMatchStatus`.

- [ ] **Step 2: Run test to verify failure**

Run: `pnpm exec vp test --project web apps/web/src/server/moderation-and-reputation.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement precedent verification, `moderationRouter`, and `/mod` UI**

- Update `precedents.ts` (mod/admin inserts `VERIFIED`, regular user inserts `PENDING`; add `verify` mutation; filter out `REJECTED` unless viewer is mod/admin or precedent author).
- Update `cases-read.ts`, `hydrate.ts`, and `case-aggregates.ts` so only `VERIFIED` precedents count toward `precedentCount` and `computeCaseScores`, and `REJECTED` precedents are hidden from public queries.
- Update `exhibits.verify` to preserve `excerptMatchStatus` and set `verificationNote = 'MOD_OVERRIDE'`.
- Create `apps/web/src/server/orpc/moderation.ts`, register in `router.ts`, and build `apps/web/src/routes/mod.tsx` (3 tabs: Pending Precedents, Unverified/Mismatched Exhibits with side-by-side quote vs `fetchedPreview`, Hidden Cases & Comments with Unhide).

- [ ] **Step 4: Run test to verify pass**

Run: `pnpm exec vp test --project web apps/web/src/server/moderation-and-reputation.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/server/orpc/moderation.ts apps/web/src/routes/mod.tsx apps/web/src/server/orpc/precedents.ts apps/web/src/server/orpc/cases-read.ts apps/web/src/server/orpc/exhibits.ts apps/web/src/server/orpc/router.ts apps/web/src/server/case-aggregates.ts apps/web/src/server/mcp/hydrate.ts apps/web/src/server/moderation-and-reputation.test.ts
git commit -m "feat(web): add precedent verification flow, moderation router, and /mod console"
```

---

### Task 7: Phase 1 UI Integration & Full Phase 1 Verification

**Files:**
- Modify: `apps/web/src/lib/case/types.ts`
- Modify: `apps/web/src/routes/cases/$slug.tsx`
- Modify: `apps/web/src/components/cases/case-card.tsx`, `exhibit-list.tsx`, `challenge-list.tsx`, `precedent-list.tsx`, `comment-thread.tsx`, `ai-panel-section.tsx`
- Modify: `apps/web/src/components/shell/site-header.tsx`
- Test: `apps/web/src/components/case-ui.test.tsx`

**Interfaces:**
- Consumes: Phase 1 oRPC endpoints (`cases.update`, `cases.vote` with `0`, `cases.dismiss` with `reason`, `cases.hide`, `comments.hide`, `precedents.verify`) and `/u/$handle`, `/mod` routes
- Produces: Complete Phase 1 browser UX

- [ ] **Step 1: Add failing UI component tests in `apps/web/src/components/case-ui.test.tsx`**

Test:
- `CommentThread` renders `@authorHandle` link (not `Note cmt_...`) and renders `Hide` button only when `canModerate` is true.
- `ExhibitList` renders `excerptMatchStatus` badge (`EXACT` / `PARTIAL` / `MISMATCH`) and collapsible `fetchedPreview` comparison on `MISMATCH`.
- `PrecedentList` renders `PENDING VERIFICATION` badge on pending precedents and states moderator verification is required for non-mod precedent promotion.
- `AiPanelSection` renders `Outdated (edited)` badge when `caseEditedAt && evaluation.createdAt < caseEditedAt`.

- [ ] **Step 2: Run UI tests to verify failure**

Run: `pnpm exec vp test --project web apps/web/src/components/case-ui.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Wire Phase 1 UI updates**

- Update `types.ts` with new fields (`dismissReason`, `editedAt`, `viewerVote`, `excerptMatchStatus`, `fetchedPreview`, `verificationNote`, `verificationStatus` on precedents, `authorHandle` on children).
- Update `cases/$slug.tsx`: highlight active `viewerVote` + toggle-to-withdraw (`0`), add Dismiss reason textarea in Dismiss dialog, add Edit Case dialog (`cases.update`) for author/mod on editable states, add `Hide Case` dialog and `Hide Comment` handler for mod/admin, display `dismissReason` banner on `DISMISSED` cases.
- Update `case-card.tsx`, `exhibit-list.tsx`, `challenge-list.tsx`, `precedent-list.tsx`, `comment-thread.tsx`, `ai-panel-section.tsx`, and add `/mod` link for mods + `/u/$handle` profile link in `site-header.tsx`.

- [ ] **Step 4: Run full workspace verification**

Run: `pnpm check && pnpm build`
Expected: PASS with zero lint warnings, all unit tests passing, and clean build of `protocol`, `cli`, `mcp`, and `web`.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/case/types.ts apps/web/src/routes/cases/\$slug.tsx apps/web/src/components apps/web/src/routeTree.gen.ts
git commit -m "feat(web): wire Phase 1 trust, attribution, voting, edit, and moderation UI"
```

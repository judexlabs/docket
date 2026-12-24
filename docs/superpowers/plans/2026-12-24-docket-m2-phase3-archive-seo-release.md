# Docket M2 Phase 3 — Archive Export, Discovery/SEO/OG, Cron Maintenance & CI/Release Pipeline Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver public JSON/Markdown dossier export routes and automated weekly `cases/` community archive sync, SEO discovery endpoints (`/sitemap.xml`, `/robots.txt`, `/llms.txt`, `/feed.xml`), CJK-capable dynamic OG PNG generation (`/api/og/$slug.png` via `@resvg/resvg-wasm` + R2 font cache), Worker-side anonymous `caches.default` SSR caching, daily Workers Cron maintenance, per-package changelogs, and GitHub Actions CI + npm OIDC Trusted Publishing workflows.

**Architecture:** Public export, discovery, and OG HTTP endpoints are TanStack Start server routes reading D1/R2 directly with bounded edge cache headers. Anonymous SSR caching runs in `apps/web/src/server.ts` via `caches.default` bypassing strictly on Better Auth session cookies, alongside a `scheduled` Cron handler cleaning expired operational rows. All repository automation scripts live strictly in `tools/` (`tools/sync-archive.mjs`, `tools/seed-og-fonts.mjs`, `tools/verify-release-tag.mjs`) to comply with `landmines/no-scripts-directory`.

**Tech Stack:** TanStack Start + Cloudflare Workers (`caches.default`, `scheduled` Cron, R2), `@resvg/resvg-wasm`, Node.js `>=22.18.0`, GitHub Actions + npm Trusted Publishing (OIDC), `vite-plus`.

**Spec:** `docs/superpowers/specs/2026-12-24-docket-m2-design.md` (requires Phase 1 & Phase 2)

## Global Constraints

- Strictly preserve `"landmines/no-scripts-directory": "error"`: place ALL repo scripts in `tools/` (never `scripts/`).
- Public hygiene: zero local absolute paths, zero secrets, zero `file:../`, zero `NPM_TOKEN` (use OIDC `id-token: write` only).
- R2 fonts (`assets/fonts/`) use OFL-1.1 open fonts (`Inter`, `JetBrains Mono`, `Noto Sans SC`) attributed in root `NOTICE`; local/CI environments without seeded R2 fonts must degrade gracefully without throwing `500`.
- Anonymous SSR caching MUST inspect parsed cookie names strictly for `better-auth.session_token` or `__Secure-better-auth.session_token` (ignoring `__cf_bm` and other third-party cookies), and NEVER cache authenticated responses.
- Archive sync excludes empty self-dismissals, skips volatile score/vote churn diffs, and removes files whose slugs return `404` for takedown parity.

## Review Focus

1. **Authenticated user never receives anonymous cached SSR HTML (and `__cf_bm` never busts anonymous cache)**: GET `/cases/$slug` with only `Cookie: __cf_bm=abc` hits `caches.default`; GET with `Cookie: better-auth.session_token=...` bypasses cache and returns `Cache-Control: private, no-store` (pinned in Task 4).
2. **OG PNG works gracefully with or without R2 fonts**: renders `1200x630` PNG when R2 `assets/fonts/*.ttf` buffers exist (including CJK titles), and degrades cleanly without `500` when R2 is unbound/empty locally or in CI (pinned in Task 3).
3. **Export routes hide hidden/deleted cases and `REJECTED` precedents**: `GET /cases/$slug/export.json` and `.md` return `404` for hidden/deleted cases and omit `REJECTED` precedents (pinned in Task 1).
4. **Archive sync prevents noisy churn PRs and honors takedowns**: unchanged structural content with modified `voteScore`/`heatScore`/`updatedAt` produces zero file write; `404` on previously archived slug deletes the file (pinned in Task 2).
5. **Release tag verifier catches every manifest/changelog mismatch**: rejects mismatched `package.json` version, missing `CHANGELOG.md` heading, or out-of-sync plugin/marketplace manifests on `@judexlabs/docket-mcp@*` tags (pinned in Task 5).

## File Structure

- Create: `apps/web/src/routes/cases_/$slug/export[.]json.ts`, `apps/web/src/routes/cases_/$slug/export[.]md.ts`, `apps/web/src/server/export-handlers.ts`, `apps/web/src/server/export-handlers.test.ts` — public export endpoints (using TanStack Router `cases_` pathless escape so `cases/$slug.tsx` remains a leaf route).
- Modify: `apps/web/src/routes/cases/$slug.tsx` — add Export JSON / Export Markdown dropdown menu.
- Create: `tools/sync-archive.mjs`, `tools/sync-archive.test.ts`, `.github/workflows/archive-sync.yml` — weekly CC BY-SA 4.0 community archive sync.
- Create: `apps/web/src/server/discovery.ts`, `apps/web/src/server/discovery.test.ts`, `apps/web/src/routes/{sitemap[.]xml,robots[.]txt,llms[.]txt,feed[.]xml}.ts` — SEO discovery routes.
- Create: `apps/web/src/server/og-image.ts`, `apps/web/src/server/og-image.test.ts`, `apps/web/src/routes/api/og/$.ts`, `tools/seed-og-fonts.mjs` — dynamic OG SVG template + `@resvg/resvg-wasm` PNG rasterizer with R2 font cache.
- Modify: `apps/web/package.json`, `NOTICE`, `apps/web/src/routes/__root.tsx`, `apps/web/src/routes/cases/$slug.tsx` — `@resvg/resvg-wasm`, OFL-1.1 attribution, OG/Twitter meta tags.
- Create: `apps/web/src/server/ssr-cache.ts`, `apps/web/src/server/cron-maintenance.ts`, `apps/web/src/server/ssr-cache-and-cron.test.ts` — Worker `caches.default` wrapper & daily Cron cleanup.
- Modify: `apps/web/src/server.ts`, `apps/web/wrangler.jsonc` — wire SSR cache, `scheduled` handler, and `"triggers": { "crons": ["17 3 * * *"] }`.
- Create: `packages/protocol/CHANGELOG.md`, `packages/cli/CHANGELOG.md`, `packages/mcp/CHANGELOG.md`, `tools/verify-release-tag.mjs`, `tools/verify-release-tag.test.ts`, `.github/workflows/ci.yml`, `.github/workflows/release.yml` — CI & npm OIDC Trusted Publishing.
- Modify: `vite.config.ts` — include `tools/**/*.test.ts` in test runner (or run under existing `protocol` / dedicated `tools` test project).

---

### Task 1: Public Dossier Export Routes (`export.json` / `export.md`) & UI Dropdown

**Files:**
- Create: `apps/web/src/server/export-handlers.ts`
- Create: `apps/web/src/routes/cases_/$slug/export[.]json.ts`
- Create: `apps/web/src/routes/cases_/$slug/export[.]md.ts`
- Modify: `apps/web/src/routes/cases/$slug.tsx`
- Test: `apps/web/src/server/export-handlers.test.ts`

**Interfaces:**
- Consumes: `cases.export` oRPC logic, `CaseExportSchema`, `formatCaseExportMarkdown` from `@judexlabs/docket-protocol`
- Produces:
  - `handleCaseExportJson(slug: string, env: DocketEnv): Promise<Response>`
  - `handleCaseExportMarkdown(slug: string, env: DocketEnv): Promise<Response>`
  - Public routes `GET /cases/$slug/export.json` and `GET /cases/$slug/export.md` (`Cache-Control: public, s-maxage=60, stale-while-revalidate=300`)

- [ ] **Step 1: Write failing tests in `apps/web/src/server/export-handlers.test.ts`**

Test:
- `GET /cases/<slug>/export.json` returns `200`, `application/json`, `Cache-Control: public, s-maxage=60, stale-while-revalidate=300`, payload passes `CaseExportSchema.parse(...)` with `schemaVersion: '1.1.0'`, and omits `REJECTED` precedents.
- `GET /cases/<slug>/export.md` returns `200`, `text/markdown; charset=utf-8`, containing title, `dismissReason` (if dismissed), exhibits, challenges, and CC BY-SA 4.0 attribution.
- Hidden, deleted, or missing slug returns `404` on both endpoints.

- [ ] **Step 2: Run test to verify failure**

Run: `pnpm exec vp test --project web apps/web/src/server/export-handlers.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement export handlers, TanStack Start routes, and UI Export menu**

- Implement `export-handlers.ts` and wire `cases_/$slug/export[.]json.ts` and `cases_/$slug/export[.]md.ts`.
- Add an `Export` dropdown button (links to `/cases/${dossier.slug}/export.json` and `/cases/${dossier.slug}/export.md` with `download`) in `routes/cases/$slug.tsx`.

- [ ] **Step 4: Run test to verify pass**

Run: `pnpm exec vp test --project web apps/web/src/server/export-handlers.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/server/export-handlers.ts apps/web/src/server/export-handlers.test.ts apps/web/src/routes/cases_ apps/web/src/routes/cases/\$slug.tsx apps/web/src/routeTree.gen.ts
git commit -m "feat(web): add public JSON and Markdown case export routes and UI menu"
```

---

### Task 2: Weekly `cases/` Community Archive Sync (`tools/sync-archive.mjs` & Workflow)

**Files:**
- Create: `tools/sync-archive.mjs`
- Create: `tools/sync-archive.test.ts`
- Create: `.github/workflows/archive-sync.yml`
- Modify: `vite.config.ts` (add `tools` vitest project matching `tools/**/*.test.ts`)

**Interfaces:**
- Consumes: `cases/list` oRPC, `GET /cases/$slug/export.json`, `CaseExportSchema`
- Produces:
  - `syncArchive({ apiUrl, archiveDir, fetchImpl, dryRun }): Promise<{ added: string[]; updated: string[]; removed: string[]; unchanged: string[] }>`
  - `isSubstantiveExportDiff(prev: CaseExport, next: CaseExport): boolean` (ignores `voteScore`, `scores.heatScore`, `updatedAt`)

- [ ] **Step 1: Write failing tests in `tools/sync-archive.test.ts`**

Test:
- Eligible cases (`PRECEDENT` with verified precedent, `VIABLE` with verified exhibit, `DISMISSED` with verified exhibit OR evaluation OR challenge) are written to `cases/<year>/<slug>.json` validated by `CaseExportSchema`.
- Empty self-dismissed `DISMISSED` case (0 exhibits, 0 evaluations, 0 challenges) is skipped.
- Re-sync when only `voteScore`/`heatScore`/`updatedAt` changed reports `unchanged` and does NOT overwrite the file.
- Re-sync when an existing archived slug returns `404` removes the file (`removed` includes path).

- [ ] **Step 2: Run test to verify failure**

Run: `pnpm exec vp test --project tools tools/sync-archive.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `tools/sync-archive.mjs`, add `tools` test project in `vite.config.ts`, and create `.github/workflows/archive-sync.yml`**

- Write zero-runtime-dep `tools/sync-archive.mjs` (importing built `packages/protocol/dist/index.js` for `CaseExportSchema`) with `--api-url`, `--dir`, `--dry-run` flags.
- Add `.github/workflows/archive-sync.yml` (weekly schedule + `workflow_dispatch`, runs `pnpm --filter @judexlabs/docket-protocol build && node tools/sync-archive.mjs`, opens PR via `gh pr create` only if `git status --porcelain cases/` is non-empty).

- [ ] **Step 4: Run test to verify pass**

Run: `pnpm exec vp test --project tools tools/sync-archive.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add tools/sync-archive.mjs tools/sync-archive.test.ts .github/workflows/archive-sync.yml vite.config.ts
git commit -m "feat(archive): add weekly CC BY-SA 4.0 community case archive sync tool and workflow"
```

---

### Task 3: Discovery Endpoints (`/sitemap.xml`, `/robots.txt`, `/llms.txt`, `/feed.xml`) & Dynamic CJK OG PNG (`/api/og/$slug.png`)

**Files:**
- Create: `apps/web/src/server/discovery.ts`, `apps/web/src/server/og-image.ts`, `tools/seed-og-fonts.mjs`
- Create: `apps/web/src/routes/sitemap[.]xml.ts`, `robots[.]txt.ts`, `llms[.]txt.ts`, `feed[.]xml.ts`, `apps/web/src/routes/api/og/$.ts`
- Modify: `apps/web/package.json`, `NOTICE`, `apps/web/src/routes/__root.tsx`, `apps/web/src/routes/cases/$slug.tsx`
- Test: `apps/web/src/server/discovery.test.ts`, `apps/web/src/server/og-image.test.ts`

**Interfaces:**
- Consumes: D1 `cases`, R2 `EXHIBITS_BUCKET` (`assets/fonts/*.ttf`), `@resvg/resvg-wasm`
- Produces:
  - `handleSitemapRequest`, `handleRobotsRequest`, `handleLlmsTxtRequest`, `handleFeedRequest` in `discovery.ts`
  - `renderCaseOgSvg(dossier): string` & `handleOgImageRequest(slugPng, env, opts?): Promise<Response>` in `og-image.ts` (lazy R2 font load + isolate memory cache; graceful fallback when R2 fonts absent)
  - `tools/seed-og-fonts.mjs` (one-time wrangler/R2 upload helper for `Inter`, `JetBrains Mono`, `Noto Sans SC` `.ttf` files)

- [ ] **Step 1: Write failing tests in `discovery.test.ts` and `og-image.test.ts`**

- `discovery.test.ts`: verify `/sitemap.xml` includes public non-hidden cases up to 1,000 and excludes hidden/deleted; `/robots.txt` disallows `/api/`, `/settings/`, `/mod` and links sitemap; `/llms.txt` lists Kill Log, `/api/mcp`, and export routes; `/feed.xml` outputs valid escaped Atom XML filtered by `view` and `category`.
- `og-image.test.ts`: verify `renderCaseOgSvg` escapes XML entities (`<`, `>`, `&`), contains lifecycle stamp, composite/risk scores, verified exhibit count, and CJK title text; verify `handleOgImageRequest` returns `404` for non-`.png` or hidden slugs, loads R2 `assets/fonts/*.ttf` once into isolate cache and returns `image/png` with `Cache-Control: public, s-maxage=3600` when rasterizer/fonts are present, and degrades gracefully without `500` when R2 is empty.

- [ ] **Step 2: Run tests to verify failure**

Run: `pnpm exec vp test --project web apps/web/src/server/discovery.test.ts apps/web/src/server/og-image.test.ts`
Expected: FAIL.

- [ ] **Step 3: Install `@resvg/resvg-wasm`, implement discovery/OG handlers, meta tags, and `NOTICE` font attribution**

- Run `pnpm --filter @judexlabs/docket-web add @resvg/resvg-wasm`.
- Implement `discovery.ts`, `og-image.ts`, the 5 TanStack Start routes, and `tools/seed-og-fonts.mjs`.
- Add OFL-1.1 attribution for Inter, JetBrains Mono, and Noto Sans SC in root `NOTICE`.
- Add `og:title`, `og:description`, `og:image` (`https://docket.judexlabs.com/api/og/${slug}.png`), `og:type`, and `twitter:card` meta entries in `__root.tsx` and `cases/$slug.tsx`.

- [ ] **Step 4: Run tests to verify pass**

Run: `pnpm exec vp test --project web apps/web/src/server/discovery.test.ts apps/web/src/server/og-image.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add pnpm-lock.yaml NOTICE apps/web/package.json apps/web/src/server/discovery.ts apps/web/src/server/discovery.test.ts apps/web/src/server/og-image.ts apps/web/src/server/og-image.test.ts apps/web/src/routes tools/seed-og-fonts.mjs
git commit -m "feat(web): add SEO discovery endpoints, R2-font CJK OG PNG cards, and OpenGraph meta"
```

---

### Task 4: Anonymous `caches.default` SSR Caching & Daily Workers Cron Maintenance

**Files:**
- Create: `apps/web/src/server/ssr-cache.ts`
- Create: `apps/web/src/server/cron-maintenance.ts`
- Modify: `apps/web/src/server.ts`, `apps/web/wrangler.jsonc`
- Test: `apps/web/src/server/ssr-cache-and-cron.test.ts`

**Interfaces:**
- Consumes: Better Auth session cookie names (`better-auth.session_token`, `__Secure-better-auth.session_token`), D1 tables (`exhibit_url_cache`, `rate_limit_buckets`, `daily_budgets`, `panel_runs`)
- Produces:
  - `hasBetterAuthSessionCookie(cookieHeader: string | null): boolean`
  - `withAnonymousSsrCache(request: Request, ctx: ExecutionContext, handler: () => Promise<Response>, cacheImpl?: Cache): Promise<Response>`
  - `runDailyMaintenance(db: DocketDb, nowMs?: number): Promise<{ expiredUrlCacheDeleted: number; staleRateLimitsDeleted: number; staleBudgetsDeleted: number; stuckPanelRunsClosed: number }>`
  - `worker.scheduled` export in `apps/web/src/server.ts` & `"triggers": { "crons": ["17 3 * * *"] }` in `wrangler.jsonc`

- [ ] **Step 1: Write failing tests in `apps/web/src/server/ssr-cache-and-cron.test.ts`**

Test:
- `hasBetterAuthSessionCookie`: returns `false` for `null`, `''`, `'__cf_bm=xyz; theme=dark'`; returns `true` for `'__cf_bm=xyz; better-auth.session_token=abc'` and `'__Secure-better-auth.session_token=abc'`.
- `withAnonymousSsrCache`: caches `GET /` and `GET /cases/demo` with `Cookie: __cf_bm=1` (`Cache-Control: public, s-maxage=30, stale-while-revalidate=120`), serves second hit without invoking upstream handler; bypasses cache on session cookie and sets `Cache-Control: private, no-store`; never caches `/submit`, `/settings/keys`, `/mod`, `/api/*`, or non-200 responses.
- `runDailyMaintenance`: deletes expired `exhibit_url_cache`, deletes `rate_limit_buckets` older than 7 days, deletes `daily_budgets` older than 90 days, closes `panel_runs` stuck `> 1h` in `QUEUED`/`RUNNING` to `PARTIAL` (when `seats_completed > 0`) or `FAILED` (when `0`), and preserves fresh/completed rows.

- [ ] **Step 2: Run test to verify failure**

Run: `pnpm exec vp test --project web apps/web/src/server/ssr-cache-and-cron.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `ssr-cache.ts`, `cron-maintenance.ts`, and wire `server.ts` + `wrangler.jsonc`**

- Implement `ssr-cache.ts` and `cron-maintenance.ts`.
- Wire `withAnonymousSsrCache` in `apps/web/src/server.ts` `fetch` and export `scheduled` calling `ctx.waitUntil(runDailyMaintenance(createDb(env.DB)))`.
- Add `"triggers": { "crons": ["17 3 * * *"] }` to `apps/web/wrangler.jsonc`.

- [ ] **Step 4: Run test to verify pass**

Run: `pnpm exec vp test --project web apps/web/src/server/ssr-cache-and-cron.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/server/ssr-cache.ts apps/web/src/server/cron-maintenance.ts apps/web/src/server/ssr-cache-and-cron.test.ts apps/web/src/server.ts apps/web/wrangler.jsonc
git commit -m "feat(web): add anonymous caches.default SSR caching and daily Cron maintenance"
```

---

### Task 5: Per-Package Changelogs, Release Tag Verifier (`tools/verify-release-tag.mjs`) & CI / npm OIDC Workflows

**Files:**
- Create: `packages/protocol/CHANGELOG.md`, `packages/cli/CHANGELOG.md`, `packages/mcp/CHANGELOG.md`
- Create: `tools/verify-release-tag.mjs`, `tools/verify-release-tag.test.ts`
- Create: `.github/workflows/ci.yml`, `.github/workflows/release.yml`

**Interfaces:**
- Consumes: `packages/{protocol,cli,mcp}/package.json`, `CHANGELOG.md`, and the 5 plugin/marketplace JSON manifests (`.agents/plugins/marketplace.json`, `.claude-plugin/marketplace.json`, `plugins/docket/.{antigravity,claude,codex}-plugin/plugin.json`)
- Produces:
  - `verifyReleaseTag({ tag, rootDir }): { packageName: string; version: string; isPrerelease: boolean; distTag: string; isLatestRelease: boolean; releaseNotes: string }`
  - `ci.yml` (push/PR to `release`: build, lint, test, public-hygiene check, 3-package `pack --dry-run`)
  - `release.yml` (tags `@judexlabs/docket-protocol@*`, `@judexlabs/docket@*`, `@judexlabs/docket-mcp@*`: verify, build/lint/test, idempotent npm Trusted Publishing via OIDC, GitHub Release creation)

- [ ] **Step 1: Write failing tests in `tools/verify-release-tag.test.ts`**

Test:
- Valid stable and prerelease tags for all 3 packages extract `packageName`, `version`, `distTag` (`latest` vs `next`), and matching changelog section.
- Rejects mismatched `package.json` version, missing `## [<version>]` section in package `CHANGELOG.md`, unknown package tag, or mismatched version in any of the 5 plugin/marketplace manifests when tagging `@judexlabs/docket-mcp@*`.
- Verifies current repo passes for all 3 packages at `0.1.0`.

- [ ] **Step 2: Run test to verify failure**

Run: `pnpm exec vp test --project tools tools/verify-release-tag.test.ts`
Expected: FAIL.

- [ ] **Step 3: Create per-package `CHANGELOG.md` files, `tools/verify-release-tag.mjs`, `ci.yml`, and `release.yml`**

- Seed `packages/{protocol,cli,mcp}/CHANGELOG.md` with Keep-a-Changelog `0.1.0` baseline entries.
- Implement zero-dependency `tools/verify-release-tag.mjs` supporting `--tag`, `--github-output`, and `--notes-out`.
- Author `.github/workflows/ci.yml` and `.github/workflows/release.yml` using Node 24, `pnpm`, OIDC `id-token: write` (`NODE_AUTH_TOKEN: ''`), and idempotent `npm view` pre-check (zero `NPM_TOKEN`).

- [ ] **Step 4: Run test to verify pass**

Run: `pnpm exec vp test --project tools tools/verify-release-tag.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/protocol/CHANGELOG.md packages/cli/CHANGELOG.md packages/mcp/CHANGELOG.md tools/verify-release-tag.mjs tools/verify-release-tag.test.ts .github/workflows/ci.yml .github/workflows/release.yml
git commit -m "chore(ci): add CI workflow, per-package changelogs, and OIDC npm release pipeline"
```

---

### Task 6: Cross-Phase Integration, Public Hygiene & Packaging Final Verification

**Files:**
- Modify: `README.md` (document M2 env vars `AI_MODEL_FAST`/`AI_MODEL_PANEL`/multi-provider, new CLI/MCP commands, export routes, and R2 OG font seeding)

**Interfaces:**
- Consumes: All Phase 1, Phase 2, and Phase 3 deliverables
- Produces: Verified, release-ready M2 branch

- [ ] **Step 1: Update `README.md` with M2 capabilities and setup notes**

Document dual-tier AI env vars, Browser Rendering Paid defaults, R2 OG font seeding (`tools/seed-og-fonts.mjs`), export routes, new CLI/MCP commands, and OIDC release bootstrap.

- [ ] **Step 2: Run full workspace verification, tarball dry-runs, and public hygiene audit**

Run:
```bash
pnpm build && pnpm check && pnpm --filter @judexlabs/docket-protocol pack --dry-run && pnpm --filter @judexlabs/docket pack --dry-run && pnpm --filter @judexlabs/docket-mcp pack --dry-run
```
Expected: All builds, `vp check --deny-warnings`, all 5 test projects (`protocol`, `web`, `cli`, `mcp`, `tools`), and 3 tarball dry-runs succeed with zero warnings and zero leaked secrets/local paths.

- [ ] **Step 3: Commit**

```bash
git add README.md
git commit -m "docs: update README for Docket Milestone 2 features and operations"
```

# Docket M2 Phase 2 — Pre-Build Falsification, Streaming Multi-Provider AI & Agent Parity Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver real-time FTS5 Kill Log / similar-case matching on `/submit`, multi-provider dual-tier AI (`@ai-sdk/openai`, `@ai-sdk/anthropic`, `@ai-sdk/google`, safe whitelisted BYOK), end-to-end `streamText` streaming with decoupled `draft`/`copilot`/`evaluate` modes, differentiated 4-seat red-team rubrics, one-click 4-seat blind review (`PanelReviewWorkflow` + BYOK `POST /api/ai/panel` + `synthesizePanelRun`), interactive OpenUI actions, N+1-free batch hydration, and symmetric CLI/MCP tools, resources, and prompts.

**Architecture:** `@judexlabs/docket-protocol` hosts deterministic `synthesizePanelRun` and `CaseExport` helpers; `apps/web/src/server/ai/` adds `rubrics.ts`, upgrades `provider.ts` to multi-provider dual-tier routing, upgrades `evaluate.ts` and `http-handler.ts` to AI SDK v7 `streamText`, and introduces `panel-workflow.ts` (`PanelReviewWorkflow`) plus in-memory BYOK `panel-http-handler.ts` (`POST /api/ai/panel`). `cases.listHydrated`, `cases.findSimilar`, and `cases.export` unify Web, Remote MCP, Local stdio MCP, and CLI.

**Tech Stack:** Vercel AI SDK v7 (`ai@^7.1.15`, `@ai-sdk/openai`, `@ai-sdk/anthropic`, `@ai-sdk/google`), `@openuidev/react-lang`, Cloudflare Workflows, TanStack Start + React 19, oRPC, `@modelcontextprotocol/sdk`, Zod v4, `vite-plus`.

**Spec:** `docs/superpowers/specs/2026-12-24-docket-m2-design.md` (requires Phase 1 migration `0002_m2_trust_and_evals.sql` & protocol updates)

## Global Constraints

- Dual-LLM isolation: models NEVER have tool-calling or DB write capabilities; every untrusted field passed to models is wrapped in random `<<<DOCKET_UNTRUSTED_*>>>` Spotlighting delimiters; `groundEvidenceLedger` deterministically validates and downgrades ungrounded claims after generation.
- BYOK security boundary: `x-ai-api-key` is strictly stateless (never stored in D1/R2/logs and NEVER passed into Cloudflare Workflows params); `x-ai-provider` is locked to `'openai' | 'anthropic' | 'google' | 'openrouter'`; `x-ai-model` matches `/^[a-zA-Z0-9._:/-]{2,100}$/`; custom `x-ai-base-url` is strictly forbidden.
- Consensus dismissal threshold: `synthesizePanelRun` sets `consensusVerdict = 'FATAL_KILL'` ONLY on full 4/4 `COMPLETED` runs with `>= 2` `FATAL_KILL` seats; 1 `FATAL_KILL` seat sets `CHALLENGED` with `fatalDissent: true`; `PARTIAL` runs never auto-dismiss and never promote to `VIABLE`.
- All MCP read tools, resources, and prompts MUST wrap external user/exhibit text in Spotlighting with `content_trust: "untrusted_external_data"`.
- `@interfere/landmines`: `<= 500` lines/file, `<= 6` exports/module, zero `vi.fn`/`vi.spyOn`/`vi.mock`, `vp check --deny-warnings` clean.

## Review Focus

1. **BYOK key never enters Workflow state or arbitrary SSRF baseURL**: calling `POST /api/ai/panel` with `x-ai-api-key` executes in-memory without invoking `PANEL_WORKFLOW`, rejects unknown `x-ai-provider`, ignores any `x-ai-base-url`, and redacts keys from error streams (pinned in Task 2 and Task 5).
2. **Single `FATAL_KILL` seat cannot auto-dismiss a 4-seat panel**: 1 `FATAL_KILL` + 3 `VIABLE` produces `CHALLENGED` + `fatalDissent: true`; 2 `FATAL_KILL` + 2 `VIABLE` on an evidenced 4/4 run produces `FATAL_KILL` → `DISMISSED`; 2 `FATAL_KILL` on a `PARTIAL` (2/4) run stays `CHALLENGED` (pinned in Task 4).
3. **`draft` and `copilot` modes never emit fake heuristic `ScoreBreakdown` cards**: live LLM `draft` returns `DraftReadinessCard` (no hardcoded scores); live LLM `copilot` streams prose without static scorecards (pinned in Task 3).
4. **OpenUI interactive actions respect server auth & `EVIDENCE` rules**: clicking "File as Challenge" only prefills the `ChallengeList` composer—anonymous users cannot submit, and switching to `EVIDENCE` still enforces linked exhibit selection (pinned in Task 5).
5. **Local stdio MCP `docket_search_kill_log` makes exactly 1 HTTP request**: eliminates 1+N `cases/getBySlug` fan-out via `cases/listHydrated` and spotlights all returned fields (pinned in Task 6).

## File Structure

- Modify: `apps/web/src/server/orpc/cases-read.ts`, `apps/web/src/routes/submit.tsx`, `apps/web/src/components/cases/similar-cases-card.tsx` (create) — `cases.findSimilar` + debounced `/submit` Kill Log warning.
- Create: `apps/web/src/server/ai/rubrics.ts` — 4 differentiated red-team system rubrics & checklists.
- Modify: `apps/web/package.json`, `apps/web/src/server/env.ts`, `apps/web/src/server/ai/provider.ts`, `apps/web/src/server/ai/quotas-and-redaction.test.ts` — multi-provider dual-tier routing + safe BYOK.
- Modify: `apps/web/src/server/ai/evaluate.ts`, `heuristic.ts`, `http-handler.ts`, `apps/web/src/lib/openui-spec.ts`, `apps/web/src/lib/ai-stream.ts`, `apps/web/src/components/openui/docket-library.tsx`, `apps/web/src/components/cases/draft-critique-panel.tsx`, `apps/web/src/server/ai/evaluate.test.ts`, `http-handler.test.ts` — `streamText` streaming, `DraftReadinessCard`, mode decoupling.
- Create: `packages/protocol/src/panel-synthesis.ts` & `panel-synthesis.test.ts` — `synthesizePanelRun`, `PanelSynthesisSchema`.
- Modify: `packages/protocol/src/index.ts`, `apps/web/src/server/budgets.ts`, `budgets.test.ts`, `apps/web/src/server/rate-limit.ts` — atomic multi-unit budget consumption (`amount`) and `'panel:trigger'` rate limit action.
- Create: `apps/web/src/server/panel-workflow.ts`, `apps/web/src/server/ai/panel-http-handler.ts`, `apps/web/src/routes/api/ai/panel.ts`, `apps/web/src/components/cases/panel-synthesis-card.tsx`, `apps/web/src/server/ai/panel.test.ts` — 4-seat blind panel Workflow, BYOK SSE endpoint, interactive OpenUI provider.
- Modify: `apps/web/wrangler.jsonc`, `apps/web/src/server.ts`, `apps/web/src/server/orpc/evaluations.ts`, `apps/web/src/components/cases/ai-panel-section.tsx`, `challenge-list.tsx`, `exhibit-list.tsx`, `apps/web/src/routes/cases/$slug.tsx`.
- Modify: `apps/web/src/server/mcp/{handler,tool-defs,handler.test,handler-guards.test}.ts`, `packages/mcp/src/{schemas,tool-defs,tools,server,tools.test}.ts` — `cases.listHydrated`, `cases.export`, symmetric MCP tools, Resources, and Prompts.
- Modify: `packages/cli/src/{args,client,commands,commands.test}.ts`, `plugins/docket/skills/docket/SKILL.md` — CLI symmetry, rich `inspect`, updated skill docs.

---

### Task 1: Pre-Filing Real-Time FTS5 Similar Cases & Kill Log Check (`/submit`)

**Files:**
- Create: `apps/web/src/components/cases/similar-cases-card.tsx`
- Modify: `apps/web/src/server/orpc/cases-read.ts`
- Modify: `apps/web/src/routes/submit.tsx`
- Test: `apps/web/src/server/orpc-cases.test.ts`, `apps/web/src/components/editor-and-draft.test.tsx`

**Interfaces:**
- Consumes: D1 `cases_fts` virtual table
- Produces:
  - `cases.findSimilar({ title: string; oneLiner?: string; limit?: number })` returning `Array<{ id, slug, title, oneLiner, lifecycleState, qualityTier, scoreComposite, dismissReason }>` (max 5 items, prioritized `DISMISSED` → `PRECEDENT` → `CHALLENGED` → `VIABLE` → others, `s-maxage=15`)

- [ ] **Step 1: Write failing tests for `cases.findSimilar` and `SimilarCasesCard`**

- In `orpc-cases.test.ts`: verify `cases.findSimilar` extracts deduplicated keywords into an FTS5 `OR` query, excludes hidden/deleted cases, caps results at 5, and ranks `DISMISSED` Kill Log matches above `FILED`/`VIABLE` matches.
- In `editor-and-draft.test.tsx`: verify `SimilarCasesCard` renders Kill Log `dismissReason` preview and target-blank links to matching dossiers.

- [ ] **Step 2: Run tests to verify failure**

Run: `pnpm exec vp test --project web apps/web/src/server/orpc-cases.test.ts apps/web/src/components/editor-and-draft.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `cases.findSimilar`, `SimilarCasesCard`, and `/submit` debounced hook**

- Add `findSimilar` in `cases-read.ts` using FTS5 token `OR` matching with SQL `CASE lifecycle_state` priority ordering.
- Build `similar-cases-card.tsx` and wire a 500ms debounced `rpc.cases.findSimilar` lookup in `routes/submit.tsx` whenever `title.trim().length >= 6 || oneLiner.trim().length >= 15`.

- [ ] **Step 4: Run tests to verify pass**

Run: `pnpm exec vp test --project web apps/web/src/server/orpc-cases.test.ts apps/web/src/components/editor-and-draft.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/server/orpc/cases-read.ts apps/web/src/components/cases/similar-cases-card.tsx apps/web/src/routes/submit.tsx apps/web/src/server/orpc-cases.test.ts apps/web/src/components/editor-and-draft.test.tsx
git commit -m "feat(web): add real-time FTS5 similar cases and Kill Log check on /submit"
```

---

### Task 2: Multi-Provider Dual-Tier AI Router, Safe BYOK & 4-Seat Red-Team Rubrics

**Files:**
- Create: `apps/web/src/server/ai/rubrics.ts`
- Modify: `apps/web/package.json`, `apps/web/src/server/env.ts`, `apps/web/src/server/ai/provider.ts`
- Test: `apps/web/src/server/ai/quotas-and-redaction.test.ts`

**Interfaces:**
- Consumes: `DocketEnv`, `PanelRole`
- Produces:
  - `AiTier = 'fast' | 'panel'`, `ByokOptions = { apiKey?: string | null; provider?: string | null; model?: string | null }`
  - `resolveAiTier(mode: 'evaluate' | 'draft' | 'copilot', panelRole: PanelRole): AiTier` (`'fast'` for `draft`, `copilot`, `INTAKE_TRIAGE`; `'panel'` for the 3 red-team seats)
  - `resolveAiProviderConfig(env: DocketEnv, byok?: ByokOptions | string | null, tier?: AiTier)`
  - `createAiLanguageModel(env: DocketEnv, byok?: ByokOptions | string | null, tier?: AiTier): ResolvedAiModel | null`
  - `buildPanelRoleInstructions(panelRole: PanelRole): string` in `rubrics.ts`

- [ ] **Step 1: Add failing tests in `apps/web/src/server/ai/quotas-and-redaction.test.ts`**

Test:
- Dual-tier routing selects `AI_MODEL_FAST` (and optional `AI_FAST_PROVIDER`/`AI_FAST_API_KEY`) for `draft`/`copilot`/`INTAKE_TRIAGE` and `AI_MODEL_PANEL` (and `AI_PANEL_*`) for `DISTRIBUTION_RED_TEAM`/`MONETIZATION_RED_TEAM`/`MOAT_RED_TEAM`, falling back cleanly to M1 `AI_PROVIDER`/`AI_MODEL`/`AI_API_KEY`.
- Native providers `'openai'`, `'anthropic'`, `'google'`, and `'openai-compatible'` instantiate without error.
- BYOK accepts whitelisted `provider` (`openai | anthropic | google | openrouter`) and safe `model` regex; rejects arbitrary/invalid provider or model string; `openrouter` resolves strictly to `https://openrouter.ai/api/v1` (never accepts user-supplied base URL).
- `buildPanelRoleInstructions` produces distinct domain-specific checklists for all 4 `PanelRole` values.

- [ ] **Step 2: Run test to verify failure**

Run: `pnpm exec vp test --project web apps/web/src/server/ai/quotas-and-redaction.test.ts`
Expected: FAIL.

- [ ] **Step 3: Install `@ai-sdk/anthropic` & `@ai-sdk/google`, implement `provider.ts` and `rubrics.ts`**

- Run `pnpm --filter @judexlabs/docket-web add @ai-sdk/anthropic @ai-sdk/google`.
- Add `AI_MODEL_FAST`, `AI_MODEL_PANEL`, `AI_FAST_*`, `AI_PANEL_*` fields to `DocketEnv`.
- Update `provider.ts` to support OpenAI, Anthropic, Google, and OpenAI-compatible/OpenRouter endpoints with safe BYOK parsing.
- Create `apps/web/src/server/ai/rubrics.ts` with adversarial checklists and scoring anchors for all 4 panel roles.

- [ ] **Step 4: Run test to verify pass**

Run: `pnpm exec vp test --project web apps/web/src/server/ai/quotas-and-redaction.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add pnpm-lock.yaml apps/web/package.json apps/web/src/server/env.ts apps/web/src/server/ai/provider.ts apps/web/src/server/ai/rubrics.ts apps/web/src/server/ai/quotas-and-redaction.test.ts
git commit -m "feat(ai): add multi-provider dual-tier routing, safe BYOK headers, and red-team rubrics"
```

---

### Task 3: End-to-End `streamText` Streaming & Mode Decoupling (`draft` / `copilot` / `evaluate`)

**Files:**
- Modify: `apps/web/src/server/ai/evaluate.ts`, `heuristic.ts`, `http-handler.ts`
- Modify: `apps/web/src/lib/openui-spec.ts`, `apps/web/src/lib/ai-stream.ts`
- Modify: `apps/web/src/components/openui/docket-library.tsx`, `apps/web/src/components/cases/draft-critique-panel.tsx`, `apps/web/src/components/cases/ai-panel-section.tsx`
- Test: `apps/web/src/server/ai/evaluate.test.ts`, `apps/web/src/server/ai/http-handler.test.ts`, `apps/web/src/components/openui/docket-library.test.tsx`

**Interfaces:**
- Consumes: `streamText`, `Output.object` from `ai`; `createAiLanguageModel`, `resolveAiTier`, `buildPanelRoleInstructions`
- Produces:
  - `DraftCritiqueOutputSchema` (`readiness`, `missingSignals`, `weakAssumptions`, `suggestedSearchQueries`, `summary`, `nextExperiment`) & `compileDraftCritiqueToOpenUI` (`DraftReadinessCard` + `NextExperimentCard`)
  - `streamStructuredEvaluation(input, callbacks: { onTextDelta?, onPartial? }): Promise<EvaluationResult>` (uses `streamText` + `partialOutputStream` / `textStream`)
  - `consumeAiStreamResponse(response, callbacks: { onTextDelta?, onPartial?, onEvaluation? })` in `apps/web/src/lib/ai-stream.ts` (using `response.body.getReader()`)
  - BYOK provider/model selector inputs in `DraftCritiquePanel` & `AiPanelSection` sending `x-ai-api-key`, `x-ai-provider`, `x-ai-model`

- [ ] **Step 1: Write failing streaming & mode-decoupling tests**

- `evaluate.test.ts`: verify `mode: 'draft'` with a mock streaming model outputs `DraftReadinessCard` (zero `ScoreBreakdown` block); `mode: 'copilot'` streams text deltas and emits zero `ScoreBreakdown` block; `mode: 'evaluate'` streams `partialOutputStream` updates and grounds final `evidenceLedger`.
- `http-handler.test.ts`: verify `/api/ai/evaluate` forwards `x-ai-provider` & `x-ai-model` headers, emits incremental SSE frames (`data-docket-partial`, `text-delta`, `data-docket-evaluation`), and redacts BYOK keys on provider errors.
- `docket-library.test.tsx`: verify `DraftReadinessCard` renders readiness badge, missing signals, weak assumptions, and suggested search queries cleanly.

- [ ] **Step 2: Run tests to verify failure**

Run: `pnpm exec vp test --project web apps/web/src/server/ai/evaluate.test.ts apps/web/src/server/ai/http-handler.test.ts apps/web/src/components/openui/docket-library.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `streamText` streaming, `DraftReadinessCard`, and incremental client reader**

- Add `DraftReadinessCard` block schema & compiler to `openui-spec.ts` and component to `docket-library.tsx`.
- Update `heuristic.ts` with `buildHeuristicDraftCritique` producing honest `DraftCritiqueOutput` (no fake scores).
- Refactor `evaluate.ts` & `http-handler.ts` to stream via AI SDK v7 `streamText` (`partialOutputStream` for `evaluate`/`draft`, `textStream` for `copilot`) while preserving synchronous `runStructuredEvaluation` wrapper for oRPC persistence.
- Upgrade `ai-stream.ts` to read SSE incrementally with `ReadableStreamDefaultReader` + `TextDecoder({ stream: true })`, and wire streaming callbacks + BYOK provider/model selectors in `draft-critique-panel.tsx` and `ai-panel-section.tsx`.

- [ ] **Step 4: Run tests to verify pass**

Run: `pnpm exec vp test --project web apps/web/src/server/ai/evaluate.test.ts apps/web/src/server/ai/http-handler.test.ts apps/web/src/components/openui/docket-library.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/server/ai apps/web/src/lib/openui-spec.ts apps/web/src/lib/ai-stream.ts apps/web/src/components/openui apps/web/src/components/cases/draft-critique-panel.tsx apps/web/src/components/cases/ai-panel-section.tsx
git commit -m "feat(ai): upgrade to streamText true streaming and decouple draft, copilot, and evaluate modes"
```

---

### Task 4: Deterministic `synthesizePanelRun` Protocol & Atomic Multi-Unit Budget Reservation

**Files:**
- Create: `packages/protocol/src/panel-synthesis.ts`
- Modify: `packages/protocol/src/index.ts`, `vite.config.ts`
- Modify: `apps/web/src/server/budgets.ts`, `apps/web/src/server/rate-limit.ts`
- Test: `packages/protocol/src/panel-synthesis.test.ts`, `apps/web/src/server/budgets.test.ts`

**Interfaces:**
- Consumes: `EvaluationOutput`, `LifecycleState`, `resolveNextStateAfterEvaluation`
- Produces:
  - `PanelSynthesisSchema`, `PanelSynthesis`, `synthesizePanelRun(input: { seats: ReadonlyArray<EvaluationOutput>; seatsTotal?: number; verifiedExhibitCount: number; openCriticalEvidenceChallenges: number }): { status: 'COMPLETED' | 'PARTIAL' | 'FAILED'; consensusVerdict: EvaluationVerdict | null; synthesis: PanelSynthesis; nextLifecycleState: (current: LifecycleState) => LifecycleState }`
  - `tryConsumeDailyBudget(db, resource, maxDaily, dateUtc?, amount = 1)` supporting atomic multi-unit reservation (`used_count + amount <= maxDaily`)
  - `'panel:trigger'` added to `RateLimitAction`

- [ ] **Step 1: Write failing tests for `synthesizePanelRun` and multi-unit budget reservation**

- `packages/protocol/src/panel-synthesis.test.ts`: test all branches:
  1. 4/4 `COMPLETED` with 2 `FATAL_KILL` + 2 `VIABLE` and `verifiedExhibitCount >= 1` → `consensusVerdict: 'FATAL_KILL'`, `nextLifecycleState('EXAMINING') === 'DISMISSED'`.
  2. 4/4 `COMPLETED` with 1 `FATAL_KILL` + 3 `VIABLE` → `consensusVerdict: 'CHALLENGED'`, `dissentPoints` contains `fatalDissent: true`, `nextLifecycleState('VIABLE') === 'CHALLENGED'` (NOT `DISMISSED`).
  3. 2/4 `PARTIAL` with 2 `FATAL_KILL` → `status: 'PARTIAL'`, `nextLifecycleState('EXAMINING') === 'CHALLENGED'` (NEVER `DISMISSED`).
  4. 3/4 `PARTIAL` with 3 `VIABLE` → never promotes to `VIABLE`.
  5. 4/4 `COMPLETED` with 3 `VIABLE` + 1 `NEEDS_EVIDENCE`, `verifiedExhibitCount >= 1`, 0 open critical blockers → `consensusVerdict: 'VIABLE'`.
  6. Score spread `>= 20` generates a dissent point with min/max/stdDev.
- `apps/web/src/server/budgets.test.ts`: test `tryConsumeDailyBudget(..., 4)` succeeds atomically when `used + 4 <= maxDaily` and rejects without partial increment when only 3 remain.

- [ ] **Step 2: Run tests to verify failure**

Run: `pnpm exec vp test --project protocol packages/protocol/src/panel-synthesis.test.ts && pnpm exec vp test --project web apps/web/src/server/budgets.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `panel-synthesis.ts`, rebuild protocol, and extend `budgets.ts`/`rate-limit.ts`**

- Implement `synthesizePanelRun` and export from `packages/protocol/src/index.ts`; rebuild `@judexlabs/docket-protocol`.
- Extend `tryConsumeDailyBudget` with `amount = 1` (validating positive safe integer and checking `used_count + amount <= maxDaily` in SQL `setWhere`) and add `'panel:trigger'` to `RateLimitAction`.

- [ ] **Step 4: Run tests to verify pass**

Run: `pnpm --filter @judexlabs/docket-protocol build && pnpm exec vp test --project protocol && pnpm exec vp test --project web apps/web/src/server/budgets.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/protocol vite.config.ts apps/web/src/server/budgets.ts apps/web/src/server/budgets.test.ts apps/web/src/server/rate-limit.ts
git commit -m "feat(protocol,web): add synthesizePanelRun consensus rules and multi-unit budget reservation"
```

---

### Task 5: One-Click 4-Seat Blind Panel (`PanelReviewWorkflow` + BYOK `/api/ai/panel`) & Interactive OpenUI

**Files:**
- Create: `apps/web/src/server/panel-workflow.ts`
- Create: `apps/web/src/server/ai/panel-http-handler.ts`
- Create: `apps/web/src/routes/api/ai/panel.ts`
- Create: `apps/web/src/components/cases/panel-synthesis-card.tsx`
- Modify: `apps/web/wrangler.jsonc`, `apps/web/src/server.ts`, `apps/web/src/server/env.ts`
- Modify: `apps/web/src/server/orpc/evaluations.ts`, `apps/web/src/components/openui/docket-library.tsx`, `apps/web/src/components/cases/{ai-panel-section,challenge-list,exhibit-list}.tsx`, `apps/web/src/routes/cases/$slug.tsx`
- Test: `apps/web/src/server/ai/panel.test.ts`, `apps/web/src/components/openui/docket-library.test.tsx`

**Interfaces:**
- Consumes: `synthesizePanelRun`, `runStructuredEvaluation`, `tryConsumeDailyBudget(..., 4)`
- Produces:
  - `PanelReviewWorkflow` exported from `apps/web/src/server.ts` and bound as `PANEL_WORKFLOW` in `wrangler.jsonc`
  - `evaluations.triggerPanel({ caseId })` & `evaluations.getPanelRun({ runId })` & `evaluations.listPanelRunsByCase({ caseId })`
  - `POST /api/ai/panel` SSE handler for stateless BYOK full 4-seat blind review
  - `DocketOpenUIActionsProvider` (`onPromoteKillCriterion`, `onFocusExhibit`) in `docket-library.tsx`

- [ ] **Step 1: Write failing tests for panel Workflow, BYOK `/api/ai/panel`, and interactive OpenUI**

- `apps/web/src/server/ai/panel.test.ts`: test:
  1. `evaluations.triggerPanel` with bound `PANEL_WORKFLOW` reserves 4 `ai_eval` + 1 `workflow_run`, creates `panel_runs` (`QUEUED`), and enqueues Workflow without any BYOK secret.
  2. `evaluations.triggerPanel` when `PANEL_WORKFLOW` is unbound or budget `< 4` executes synchronous 4-seat heuristic fallback (`modelId: 'docket-heuristic-v1'`) and returns `COMPLETED`.
  3. Workflow execution persists 4 `evaluations` rows with `panelRunId`, runs `synthesizePanelRun` once, and handles 1 seat LLM failure as `PARTIAL` (never mixing heuristic scores).
  4. `POST /api/ai/panel` with BYOK key executes all 4 seats in request memory via `Promise.allSettled`, streams `seat-started` / `seat-completed` / `panel-synthesized` SSE events, persists `panel_runs` + evaluations atomically, never calls `PANEL_WORKFLOW`, and applies single consensus lifecycle transition.
- `docket-library.test.tsx`: verify clicking "File as Challenge" invokes `onPromoteKillCriterion(item)` and clicking an exhibit ID invokes `onFocusExhibit(id)`.

- [ ] **Step 2: Run tests to verify failure**

Run: `pnpm exec vp test --project web apps/web/src/server/ai/panel.test.ts apps/web/src/components/openui/docket-library.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `PanelReviewWorkflow`, `POST /api/ai/panel`, `PanelSynthesisCard`, and interactive OpenUI**

- Create `panel-workflow.ts` (6 steps: load snapshot, 4 independent blind seats with `retries: { limit: 1 }`, final synthesis & single case aggregate/lifecycle update) and export `PanelReviewWorkflow` in `server.ts` + register `PANEL_WORKFLOW` in `wrangler.jsonc` and `env.ts`.
- Create `panel-http-handler.ts` and route `apps/web/src/routes/api/ai/panel.ts`.
- Add `triggerPanel`, `getPanelRun`, `listPanelRunsByCase` to `evaluations.ts`.
- Add `DocketOpenUIActionsProvider` to `docket-library.tsx`; wire `PanelSynthesisCard`, polling, "Run Full 4-Seat Panel", "File as Challenge" prefill in `challenge-list.tsx`, and `#exhibit-<id>` anchor highlight in `exhibit-list.tsx` / `cases/$slug.tsx`.

- [ ] **Step 4: Run tests to verify pass**

Run: `pnpm exec vp test --project web apps/web/src/server/ai/panel.test.ts apps/web/src/components/openui/docket-library.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/wrangler.jsonc apps/web/src/server.ts apps/web/src/server/env.ts apps/web/src/server/panel-workflow.ts apps/web/src/server/ai/panel-http-handler.ts apps/web/src/server/ai/panel.test.ts apps/web/src/routes/api/ai/panel.ts apps/web/src/server/orpc/evaluations.ts apps/web/src/components/openui apps/web/src/components/cases apps/web/src/routes/cases/\$slug.tsx apps/web/src/routeTree.gen.ts
git commit -m "feat(ai): add 4-seat PanelReviewWorkflow, BYOK /api/ai/panel, and interactive OpenUI"
```

---

### Task 6: Batch Hydration (`cases.listHydrated`), `cases.export` & Symmetric Remote/Local MCP (Tools, Resources, Prompts)

**Files:**
- Modify: `apps/web/src/server/orpc/cases-read.ts`
- Modify: `apps/web/src/server/mcp/tool-defs.ts`, `apps/web/src/server/mcp/handler.ts`
- Modify: `packages/mcp/src/schemas.ts`, `tool-defs.ts`, `tools.ts`, `server.ts`
- Test: `apps/web/src/server/mcp/handler.test.ts`, `handler-guards.test.ts`, `packages/mcp/src/tools.test.ts`

**Interfaces:**
- Consumes: `CaseExportSchema`, `formatCaseExportMarkdown`, `hydratePublicCasesBatch`, `spotlightUntrusted`
- Produces:
  - `cases.listHydrated({ sort, category, query, cursor, limit })` (`limit <= 20`, returns `{ items, nextCursor }` with child arrays attached in batch)
  - `cases.export({ slug })` returning canonical `CaseExport` (`schemaVersion: '1.1.0'`, excluding `REJECTED` precedents)
  - Symmetric MCP tools (Remote + Local): `docket_find_similar`, `docket_export_case`, `docket_trigger_evaluation`, `docket_add_comment`, `docket_dismiss_case`, `docket_resolve_challenge`
  - Symmetric MCP Resources (`resources/list`, `resources/read`: `docket://kill-log/recent`, `docket://case/{slug}`) and Prompts (`prompts/list`, `prompts/get`: `pre-build-falsification`, `red-team-case`)

- [ ] **Step 1: Write failing tests for batch hydration, new MCP tools, Resources, and Prompts**

- `apps/web/src/server/mcp/handler.test.ts` & `handler-guards.test.ts`: test all 6 new tools (auth/scope guards on write tools, Spotlighting on read tools), `resources/list` + `resources/read`, and `prompts/list` + `prompts/get` (asserting `capabilities: { tools: {}, resources: {}, prompts: {} }` in `initialize`).
- `packages/mcp/src/tools.test.ts`: assert `docket_search_kill_log` makes **exactly 1** HTTP call to `/api/rpc/cases/listHydrated` (not 1+N), plus tests for all 6 new tools, Resources, and Prompts.

- [ ] **Step 2: Run tests to verify failure**

Run: `pnpm exec vp test --project web apps/web/src/server/mcp/ && pnpm exec vp test --project mcp`
Expected: FAIL.

- [ ] **Step 3: Implement `cases.listHydrated`, `cases.export`, and symmetric Remote/Local MCP extensions**

- Add `listHydrated` and `export` in `apps/web/src/server/orpc/cases-read.ts` (reusing `hydratePublicCasesBatch` raw rows helper).
- Extend Remote `/api/mcp` (`handler.ts`, `tool-defs.ts`) and Local `packages/mcp` (`schemas.ts`, `tool-defs.ts`, `tools.ts`, `server.ts`) with the 6 tools, 2 resources, and 2 prompts; wrap all external strings in Spotlighting.
- Rebuild `@judexlabs/docket-mcp`.

- [ ] **Step 4: Run tests to verify pass**

Run: `pnpm --filter @judexlabs/docket-mcp build && pnpm exec vp test --project web apps/web/src/server/mcp/ && pnpm exec vp test --project mcp`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/server/orpc/cases-read.ts apps/web/src/server/mcp packages/mcp
git commit -m "feat(mcp): add batch listHydrated, symmetric tools, resources, and prompts"
```

---

### Task 7: CLI Parity (`similar`, `evaluate`, `comment`, `dismiss`, `resolve`, `export`), Rich `inspect` & Phase 2 Verification

**Files:**
- Modify: `packages/cli/src/args.ts`, `packages/cli/src/client.ts`, `packages/cli/src/commands.ts`
- Modify: `plugins/docket/skills/docket/SKILL.md`
- Test: `packages/cli/src/commands.test.ts`

**Interfaces:**
- Consumes: `cases/findSimilar`, `cases/export`, `cases/dismiss`, `challenges/resolve`, `comments/add`, `evaluations/trigger`, `evaluations/triggerPanel`, `formatCaseExportMarkdown`
- Produces:
  - CLI commands: `docket similar <query>`, `docket evaluate <slug> [--role <role> | --panel]`, `docket comment <slug> --body <text|-> [--parent <id>]`, `docket dismiss <slug> [--reason <text>]`, `docket resolve <challengeId>`, `docket export <slug> [--format json|md] [--out <path>]`
  - Rich human-readable `docket inspect <slug>` formatting (scores, exhibits + match status, challenges, evaluations/kill criteria, precedents)

- [ ] **Step 1: Write failing CLI tests in `packages/cli/src/commands.test.ts`**

Test every new command (`similar`, `evaluate --role`, `evaluate --panel`, `comment`, `dismiss --reason`, `resolve`, `export --format json`, `export --format md`), verify `--out` writes UTF-8 safely without leaking API keys in errors, and assert `docket inspect <slug>` prints composite/risk scores, exhibits with match status, open challenges, and kill criteria.

- [ ] **Step 2: Run CLI tests to verify failure**

Run: `pnpm exec vp test --project cli`
Expected: FAIL.

- [ ] **Step 3: Implement CLI commands, rich `inspect`, and update `plugins/docket/skills/docket/SKILL.md`**

- Extend `client.ts`, `args.ts`, and `commands.ts` (keeping each module `<= 500` lines by extracting a small `format.ts` formatter if `commands.ts` approaches the cap).
- Update `plugins/docket/skills/docket/SKILL.md` to document the new MCP tools, resources, prompts, and CLI subcommands.

- [ ] **Step 4: Run full workspace verification**

Run: `pnpm build && pnpm check`
Expected: PASS across all 4 projects (`protocol`, `web`, `cli`, `mcp`) with zero warnings.

- [ ] **Step 5: Commit**

```bash
git add packages/cli plugins/docket/skills/docket/SKILL.md
git commit -m "feat(cli,plugin): achieve CLI/MCP symmetry, rich inspect output, and updated docket skill"
```

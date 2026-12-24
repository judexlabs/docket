# Docket Milestone 2 统一设计文档 (`judexlabs/docket`)

> **补齐证物真实性防线、声望与审核社区闭环、多模型真流式红队评议与 Agent 全链路对称能力，并建立开源归档与自动化发布基建。**

- **仓库**：`github.com/judexlabs/docket`（**公开仓库**，代码 `Apache-2.0`，`cases/` 归档数据 `CC BY-SA 4.0`）
- **运行基线**：Cloudflare Workers Paid（`\$5/月`，已启用 Browser Rendering、Workflows、Cron Triggers、D1、R2），同时保留 `daily_budgets` 硬封顶与本地/CI 无绑定确定性回退
- **日期**：2026-12-24
- **状态**：已确认（Approved）
- **实施形态**：一份统一设计 + 一次 D1 迁移（`0002_m2_trust_and_evals.sql`）+ 一轮协议升级（`@judexlabs/docket-protocol`），按 3 个独立可验收的 Phase 落地

---

## 1. 动机与目标 (Intent & Why)

Milestone 1 与纯社交/OIDC 认证重构已交付 Docket 的核心垂直切片，但在实际运行与源码审视中暴露出四类影响核心价值与可运维性的真实缺口：

1. **核心信任闭环缺口**：证物自动核验仅验证目标 URL 返回 HTTP 2xx 且网页非空，未校验用户粘贴的引文是否真的存在于抓取网页中；`env.BROWSER` 绑定未接入真实 Cloudflare Browser Rendering；非版主提交的判例既与 UI 文案冲突又能绕过审核直接升格 `PRECEDENT_BACKED`。
2. **社区协作闭环缺口**：`reputation_events` 表有结构无写入（所有真实用户声望恒为 `0`）；评论/证物/质证/判例列表未关联贡献者 `@handle`（评论显示原始 `Note cmt_xxxx`）；投票状态不可见不可撤回；缺少案卷修订机制与 `/mod` 审核台。
3. **前置证伪与 AI/Agent 体验缺口**：`/submit` 缺少实时 Kill Log 查重提醒；AI 评议实为阻塞 `generateText` + 前端 `response.text()` 假流式、仅支持 OpenAI 协议、`draft`/`copilot` 混用静态启发式分数卡、四席位缺乏差异化红队规则与一键盲审聚合、OpenUI 不可交互；本地 stdio MCP 的 `docket_search_kill_log` 存在 1+N 次 RPC 放大且与 Web 能力不对称。
4. **公域传播与工程基建缺口**：`CaseExportSchema` 暂无导出入口与 `cases/` 归档流水线；缺少动态 OG 卡片、SEO 发现端点、D1 排序复合索引、过期缓存 Cron 清理以及 `.github/workflows/` 的 CI 与 npm OIDC 自动发布。

### 1.1 目标（Goals）

- **Phase 1 — 信任、证物接地、审核与社区闭环**：
  - 引文真实性接地比对（`EXACT` / `PARTIAL` / `MISMATCH`）+ 真实 `@cloudflare/puppeteer` Browser Rendering 适配。
  - 幂等、抗刷分的声望引擎 + 公开用户主页 `/u/$handle`。
  - 全模块贡献者 `@handle` 展示、投票高亮与撤回、防偷换概念的 `cases.update`（编辑 `VIABLE` 案卷自动回落 `EXAMINING`）、撤入 Kill Log 理由记录（`dismiss_reason`）。
  - 判例核验流（`PENDING` / `VERIFIED` / `REJECTED`）与受保护版主审核台 `/mod`（含案卷/评论隐藏与恢复）。
- **Phase 2 — 前置证伪、多 Provider 真流式 AI 与 Agent 对称**：
  - `/submit` 实时 FTS5 相似案卷与 Kill Log 提醒（`cases.findSimilar`）。
  - 多原生 Provider（`@ai-sdk/openai`、`@ai-sdk/anthropic`、`@ai-sdk/google` + OpenAI 兼容网关/Cloudflare AI Gateway）+ 双档模型路由（`AI_MODEL_FAST` / `AI_MODEL_PANEL`）+ 安全白名单无状态 BYOK。
  - 端到端真流式（AI SDK v7 `streamText` + 前端增量 `ReadableStream` SSE 解析），解耦 `draft` / `copilot` / `evaluate` 三种模式。
  - 四席位独立对抗红队规则 + `PanelReviewWorkflow` 一键四席位盲审与共识/分歧汇总（`>= 2` 席 `FATAL_KILL` 方自动驳回）+ BYOK 内存直跑端点 `POST /api/ai/panel`。
  - 可交互 OpenUI（Kill Criterion 一键预填 Challenge、证物 ID 锚点定位高亮）。
  - CLI、Remote MCP 与 Local MCP 能力对齐，新增批量查询消除本地 MCP N+1，并暴露 MCP Resources 与 Prompts。
- **Phase 3 — 归档导出、SEO/OG、Cron 维护与 CI/发布**：
  - `CaseExportSchema` 升级至 `1.1.0`（向后兼容 `1.0.0`），提供 `/cases/$slug/export.json`、`/cases/$slug/export.md` 与 `tools/sync-archive.mjs` 每周归档 PR 流水线。
  - `sitemap.xml`、`robots.txt`、`llms.txt`、`feed.xml`、基于 `@resvg/resvg-wasm` + R2 字体缓存的中英文动态 OG PNG（`/api/og/$slug.png`），以及基于 Worker `caches.default` 的匿名 SSR 缓存。
  - Workers Cron 每日清理过期缓存/限流桶/超期卡死任务 + D1 复合索引补齐。
  - `.github/workflows/ci.yml` 与 `.github/workflows/release.yml`（三包独立 tag + npm Trusted Publishing OIDC + `tools/verify-release-tag.mjs` + 每包独立 `CHANGELOG.md`）。

### 1.2 非目标（延后至 M3）

- Cloudflare Vectorize + Workers AI 语义去重（M2 使用现有 FTS5 零额外成本完成 `/submit` 查重）。
- Cloudflare Sandbox SDK（`@cloudflare/sandbox@next`）运行计算脚本产出 `COMPUTED` 级证据账本。
- 面向模型与评议者的 Brier Score 事后校准排行榜（需上线后积累真实判例数据）。
- `judexlabs/website` 与 `judexlabs/docs` 跨仓文档与产品页更新（独立仓库维护）。
- 任何付费墙、订阅或商业计费代码。

### 1.3 红线（Anti-Goals）

- **严禁**仅凭目标 URL 返回 HTTP 2xx 而不做引文接地比对即自动授予证物 `VERIFIED`。
- **严禁**允许非版主用户通过未核验判例锁死 `PRECEDENT` 状态或提升 `PRECEDENT_BACKED` 质量层级。
- **严禁**将用户 BYOK 密钥（`x-ai-api-key`）落盘、写入日志或传入持久化 Cloudflare Workflows 参数；**严禁**接受用户传入任意 `x-ai-base-url`（防止 SSRF 与凭据外泄中继）。
- **严禁**让 OpenUI 快捷交互绕过服务端鉴权、作用域或 `EVIDENCE` 质证的证物关联校验。
- **严禁**把登录用户的个性化 HTML 写入匿名共享缓存；**严禁**对未鉴权 SSR 依赖 Cloudflare CDN 忽略的 `Vary: Cookie` 规则。
- **严禁**在 R2、数据库或公开归档中整页镜像第三方受版权保护网页（R2 单快照严格 `<= 32 KB`）。
- **严禁**在公开仓库中引入私有仓库引用、秘密、本机绝对路径或违反 `landmines/no-scripts-directory` 的根目录 `scripts/` 脚本。

---

## 2. 约束条件 (Constraints)

- **Workers 运行时规范**：维持 `compatibility_date >= "2026-08-04"` 与 `compatibility_flags: ["nodejs_compat"]`；每次请求独立构造 `createAuth(env, ctx)` 与 `createDb(env.DB)`，禁止模块级请求状态单例（只允许纯只读静态资源如 R2 拉取的不可变 `.ttf` 字体字节做 isolate 级内存缓存）。
- **代码规范（`@interfere/landmines`）**：所有新增 `.ts`/`.tsx`/`.mjs` 模块保持 `<= 500` 行、`<= 6` 导出；所有仓库自动化脚本放置在 `tools/` 目录（保持 `"landmines/no-scripts-directory": "error"` 不降级）；`vite.config.ts` 仅对 `packages/protocol/src/index.ts`、`packages/protocol/src/schemas.ts`、`apps/web/src/db/schema.ts` 维持最小白名单调整。
- **手写 D1 迁移**：所有 D1 变更同步维护 `apps/web/src/db/schema.ts` 与手写 `apps/web/src/db/migrations/0002_m2_trust_and_evals.sql`，不得用 `drizzle-kit generate` 覆盖 FTS5 触发器。
- **成本护栏**：即使已开通 Workers Paid，仍强制保留 `daily_budgets` 全球日上限、单用户 `rate_limit_buckets` 与单次输出 `maxOutputTokens` 封顶，确保突发爆帖绝不引发账单失控。

---

## 3. 架构方案对比 (Approaches Considered)

1. **方案 A — Cloudflare 原生满血 + 多原生 Provider 双档模型（已选定）**
   - 复用现有 `env.BROWSER` 绑定接入 `@cloudflare/puppeteer`（无需维护额外 Cloudflare API Token）；原生集成 `@ai-sdk/openai`、`@ai-sdk/anthropic`、`@ai-sdk/google`（并兼容 Cloudflare AI Gateway / OpenRouter）；平台一键四席位盲审运行于独立 `PanelReviewWorkflow`，BYOK 一键四席位走内存流式 `POST /api/ai/panel`；匿名 SSR 缓存采用 Worker 侧 `caches.default` 精准按 Better Auth Session Cookie 旁路；OG PNG 采用 `@resvg/resvg-wasm` + R2 字体缓存。
   - *取舍*：比极简方案多引入 `@cloudflare/puppeteer`、2 个 AI SDK provider 包、1 个 Workflow 类与 `@resvg/resvg-wasm`，但全部落在 Workers Paid 包含额度内，支持原生多厂商 BYOK、不中断的后台四席位盲审与中英文 OG 渲染。
2. **方案 B — 单一 OpenAI 兼容网关 + 无新增 Workflow（未选）**
   - 仅保留 `@ai-sdk/openai`，全部经 OpenRouter/AI Gateway 转发；Browser Rendering 改走 REST API（需额外配置 `CF_ACCOUNT_ID` + `CF_API_TOKEN`）；一键四席位由前端触发 4 个并发请求。
   - *取舍*：包体积略小，但持有原生 Anthropic / Gemini Key 的 BYOK 用户无法直连，四席位盲审受页面生命周期限制且存在运维 Token 轮换负担。

---

## 4. 统一数据模型与迁移 (`0002_m2_trust_and_evals.sql`)

一次性完成三阶段所需的全部 D1 结构演进（同时同步更新 `apps/web/src/db/schema.ts` 与 `schema-seed.test.ts`）：

### 4.1 既有表增量字段与回填

1. **`cases` 表**：
   - `dismiss_reason TEXT`（可空，最多 500 字符，记录撤入 Kill Log 的证伪摘要）
   - `edited_at INTEGER`（可空，时间戳毫秒，仅在实质内容被 `cases.update` 修改时写入）
2. **`exhibits` 表**：
   - `excerpt_match_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (excerpt_match_status IN ('PENDING', 'EXACT', 'PARTIAL', 'MISMATCH', 'UNCHECKED'))`
   - `excerpt_match_score REAL`（可空，`0.0`–`1.0`）
   - `fetched_preview TEXT`（可空，最多 600 字符，经清洗的服务端抓取对照片段）
   - `verification_note TEXT`（可空，最多 240 字符，如 `EXCERPT_MISMATCH`、`MOD_OVERRIDE`、`HTTP_403`、`BROWSER_BUDGET_EXHAUSTED`）
   - 存量回填：`UPDATE exhibits SET excerpt_match_status = CASE verification_status WHEN 'VERIFIED' THEN 'EXACT' WHEN 'UNVERIFIED' THEN 'UNCHECKED' ELSE 'PENDING' END;`
3. **`exhibit_url_cache` 表**：
   - 新增 `fetch_source TEXT NOT NULL DEFAULT 'fetch' CHECK (fetch_source IN ('fetch', 'browser'))`（*工程决策*：用于区分缓存条目来自 L1 还是 L2，支持 L1 缓存命中但 `MISMATCH` 时升级一次 L2 Browser Rendering）。
   - `excerpt_preview` 写入截断上限由 `1_000` 字符提升至 `16_000` 字符（仍保持 24h TTL + Cron 清理），保证缓存命中时能对网页任意位置的引文执行接地比对。
4. **`precedents` 表**：
   - `verification_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (verification_status IN ('PENDING', 'VERIFIED', 'REJECTED'))`
   - `verified_by TEXT REFERENCES user(id) ON DELETE SET NULL`
   - `verified_at INTEGER`
   - 存量回填：`UPDATE precedents SET verification_status = 'VERIFIED' WHERE verification_status = 'PENDING';`
5. **`evaluations` 表**：
   - 新增 `panel_run_id TEXT REFERENCES panel_runs(id) ON DELETE SET NULL`

### 4.2 新增 `panel_runs` 表

```sql
CREATE TABLE `panel_runs` (
  `id` text PRIMARY KEY NOT NULL,
  `case_id` text NOT NULL REFERENCES `cases`(`id`) ON DELETE CASCADE,
  `triggered_by` text NOT NULL REFERENCES `user`(`id`) ON DELETE CASCADE,
  `status` text DEFAULT 'QUEUED' NOT NULL,
  `seats_completed` integer DEFAULT 0 NOT NULL,
  `seats_total` integer DEFAULT 4 NOT NULL,
  `evaluation_ids_json` text DEFAULT '[]' NOT NULL,
  `consensus_verdict` text,
  `synthesis_json` text,
  `error_message` text,
  `created_at` integer NOT NULL,
  `completed_at` integer,
  CONSTRAINT `panel_runs_status_check` CHECK (`status` IN ('QUEUED', 'RUNNING', 'COMPLETED', 'PARTIAL', 'FAILED')),
  CONSTRAINT `panel_runs_verdict_check` CHECK (`consensus_verdict` IS NULL OR `consensus_verdict` IN ('VIABLE', 'CHALLENGED', 'FATAL_KILL', 'NEEDS_EVIDENCE'))
);
```

### 4.3 复合与运维索引

- `cases_lifecycle_score_id_idx` ON `cases (lifecycle_state, score_composite, id)`（加速 `top` 游标分页）
- `cases_lifecycle_updated_id_idx` ON `cases (lifecycle_state, updated_at, id)`（加速 `kill_log` 与 `precedents` 游标分页）
- `cases_author_created_idx` ON `cases (author_id, created_at)`（加速 `/u/$handle`）
- `exhibits_status_created_idx` ON `exhibits (verification_status, created_at)`（加速 `/mod`）
- `exhibits_author_created_idx` ON `exhibits (author_id, created_at)`
- `challenges_author_created_idx` ON `challenges (author_id, created_at)`
- `precedents_status_created_idx` ON `precedents (verification_status, created_at)`（加速 `/mod`）
- `precedents_author_created_idx` ON `precedents (author_id, created_at)`
- `panel_runs_case_created_idx` ON `panel_runs (case_id, created_at)`
- `evaluations_panel_run_idx` ON `evaluations (panel_run_id)`
- `rate_limit_buckets_window_idx` ON `rate_limit_buckets (window_start)`（加速 Cron 清理）
- `reputation_events_lookup_idx` ON `reputation_events (user_id, reason, ref_id)`（*工程决策*：**非唯一**查找索引，保留 append-only 账本并支持可逆事件状态核算）

---

## 5. Phase 1 详细设计 — 信任、证物接地、审核与社区闭环

### 5.1 引文真实性接地比对 (`packages/protocol/src/excerpt-match.ts`)

新增纯函数 `matchExhibitExcerpt(submittedExcerpt: string, fetchedText: string)`：

1. **双侧规范化**：执行 `stripInvisibleAndComments`、Unicode `NFKC`、弯引号/破折号归一化为 ASCII、小写化、折叠连续空白。
2. **精确匹配（`EXACT`）**：规范化后的 `submittedExcerpt` 非空且为规范化 `fetchedText` 的直接子串（长度 `< 12` 字符时同样只接受精确子串）→ `{ status: 'EXACT', score: 1.0, matchedPreview }`。
3. **滑动窗口词元匹配（`PARTIAL`）**：对 Unicode 词元（`[\p{L}\p{N}]+`）在宽度为 `ceil(excerptTokens.length * 1.5)` 的滑动窗口内计算最佳有序词元覆盖率与词袋召回率加权分；当 `excerptTokens.length >= 4` 且最高分 `>= 0.72` 且至少命中 `4` 个词元 → `{ status: 'PARTIAL', score, matchedPreview }`。
4. **未命中（`MISMATCH`）**：其余情况返回 `{ status: 'MISMATCH', score, matchedPreview }`，其中 `matchedPreview` 为命中窗口附近或抓回正文开头的最多 `600` 字符清洗片段。

**自动核验与升级判定（`exhibit-fetcher.ts` / `exhibit-workflow.ts` / `persist-exhibit.ts`）**：
- `ExhibitVerificationWorkflow` 的 `verify-url` 步骤直接从 D1 按 `exhibitId` 读取已清洗的 `excerptText`（避免将长文本塞入 Workflow params）。
- *（工程决策）* **L1 `MISMATCH` 触发 L2 Browser Rendering 升级**：当 L1 HTTP `fetch` 返回 `2xx` 且（`extractedText.length < 200` **或** `matchExhibitExcerpt` 返回 `MISMATCH`），且目标 URL 在 `exhibit_url_cache` 中尚未以 `fetch_source = 'browser'` 缓存过时，在既有预算门控（单用户 `2/天`、全局 `60/天`、并发 `<= 2`）下升级执行 L2 Browser Rendering 并以 `fetch_source = 'browser'` 更新缓存，避免 GitHub Discussions、Reddit 与 SPA 定价页因壳文本 `>= 200` 字符而误判 `MISMATCH`。
- **自动 `VERIFIED` 硬门槛**：仅当 `httpStatus` 为 `2xx`、`fetchedText.length > 0` 且 `excerptMatchStatus` 为 `'EXACT' | 'PARTIAL'` 时，自动写入 `verificationStatus = 'VERIFIED'`；HTTP `2xx` 但 `MISMATCH` 写入 `verificationStatus = 'UNVERIFIED'`、`verificationNote = 'EXCERPT_MISMATCH'` 与 `fetchedPreview`。
- 版主覆写 `exhibits.verify` 保留 `excerptMatchStatus` 与 `fetchedPreview` 不变，仅更新 `verificationStatus` 并记录 `verificationNote = 'MOD_OVERRIDE'`。

### 5.2 Cloudflare Browser Rendering 真实适配 (`apps/web/src/server/browser-adapter.ts`)

- `apps/web` 安装 `@cloudflare/puppeteer`。
- `createCloudflareBrowserAdapter(binding)` 调用 `puppeteer.launch(binding)`：
  - 启用 `page.setRequestInterception(true)`，拦截并 `abort()` `image`、`media`、`font`、`stylesheet` 资源以压缩延迟与内存占用；
  - 对所有导航与子请求 URL 强制调用 `validateExhibitUrl` 复检，阻断重定向或脚本跳转至私网/环回/云元数据地址；
  - 使用 `waitUntil: 'domcontentloaded'` + 最长 `2500ms` 稳定等待（总超时 `8000ms`），提取 `document.body?.innerText ?? ''`，并在 `finally` 中严格关闭页面与浏览器会话。
- `resolveBrowserAdapter` 优先识别测试注入的 `{ renderText }` 桩，其次在存在 Cloudflare Fetcher 绑定（`typeof binding.fetch === 'function'`）时返回上述适配器。
- 更新 `apps/web/wrangler.jsonc` 默认 Paid 护栏：`ENABLE_BROWSER_RUN: "true"`、`MAX_DAILY_BROWSER_RUNS: "60"`、`MAX_DAILY_WORKFLOW_RUNS: "500"`、`MAX_DAILY_AI_EVALS: "100"`、`MAX_DAILY_AI_COPILOT: "200"`。

### 5.3 幂等声望引擎与 `/u/$handle` 主页 (`apps/web/src/server/reputation.ts`)

*（工程决策）* `reputation_events` 采用 append-only 账本 + 按 `(user_id, reason, ref_id)` 汇总当前净值计算差额，彻底支持可逆操作且不重复发分；`user.reputation_score` 维持下限 `0`（`MAX(0, reputation_score + delta)`）：

| 事件 `reason` | 分值 | 受益人 | 抗刷分前置守卫 |
| :--- | :--- | :--- | :--- |
| `EXHIBIT_VERIFIED` / `EXHIBIT_UNVERIFIED` | `+5` / `-5` | 证物提交者 | 按该 `exhibitId` 净已发放额校验（`0 -> +5`、`5 -> -5`），版主来回修正完全幂等 |
| `CHALLENGE_ADDRESSED` | `+4` | 质证人 | 要求 `basis === 'EVIDENCE'`、**非作者自质证**（`challenge.authorId !== case.authorId`）且至少 1 条关联证物为 `VERIFIED` |
| `CHALLENGE_CONFIRMED_FATAL` | `+20` | 质证人 | 要求**非作者自质证**，同一 `challengeId` 最多发一次 |
| `HONEST_SELF_DISMISS` | `+10` | 案卷作者 | 要求 `dismissReason.trim().length >= 20` **且**满足（`verifiedExhibitCount >= 1` 或 `evaluationCount >= 1` 或非作者质证 `>= 1`），杜绝建空案卷刷分 |
| `PRECEDENT_VERIFIED` | `+15` | 判例提交者 | 仅当终端判例（`SHIPPED_*` / `SHUTDOWN_CONFIRMED_KILL`）经核验为 `VERIFIED` 时发一次 |
| `CASE_VOTE_DELTA` | `+1` / `-1` | 案卷作者 | 非作者本人投票生效，按旧值到新值（`-1 | 0 | 1`）差额调整，单案卷投票声望净值钳位在 `[-10, +50]` |

- 新增公开只读 oRPC `users.getByHandle({ handle })` 与 SSR 路由 `/u/$handle`：展示用户名称、`@handle`、角色、总声望、统计指标（立案数、主动/被动 Kill Log 数、已核验证物数、命中致命质证数、已核验判例数）、近期案卷与声望流水。

### 5.4 贡献者归属、投票撤回、防偷换概念编辑与 `/mod` 审核台

- **全模块贡献者归属**：`cases.getBySlug`、各 `listByCase` 及 `hydratePublicCasesBatch` 统一关联 `user` 表返回 `authorHandle`、`authorName`；前端将 `Note cmt_xxx` 等原始 ID 替换为 `@handle` 链接至 `/u/$handle`。
- **投票状态与撤回**：`cases.getBySlug` 在登录态返回 `viewerVote: -1 | 0 | 1`（匿名固定 `0`）；`cases.vote` 扩展接受 `-1 | 0 | 1`（`0` 删除 `case_votes` 行）；前端高亮当前投票方向，再次点击同一方向即撤回。
- **防偷换概念编辑（`cases.update`，已确认）**：
  - 允许作者或 `mod`/`admin` 编辑处于 `FILED | EXAMINING | VIABLE | CHALLENGED` 状态的案卷（`DISMISSED` 与 `PRECEDENT` 不可编辑），可更新 `title`、`oneLiner`、`targetPersona`、`category`、`bodyJson`（经 Tiptap 清洗并触发 FTS5 `cases_au`）。
  - 当实质字段（`title`、`oneLiner`、`targetPersona`、`bodyJson`）发生变化时写入 `cases.edited_at = nowMs`；若当前状态为 `VIABLE`，**自动将案卷回落为 `EXAMINING`**（在 `packages/protocol/src/lifecycle.ts` 新增受守卫的 `VIABLE -> EXAMINING` 编辑转换原因 `reason: 'substantive_edit'`）。
  - 详情页中所有 `evaluation.createdAt < case.editedAt` 的旧评议醒目标注 `Outdated (edited)` 徽章。
- **撤入 Kill Log 理由**：`cases.dismiss` 支持可选 `reason`（最多 500 字符），写入 `cases.dismiss_reason`，在 Kill Log 卡片与详情页横幅展示。
- **判例核验流与可见性规则（*工程决策*）**：
  - `mod`/`admin` 提交判例直接落为 `verificationStatus = 'VERIFIED'`；普通用户提交落为 `PENDING`。
  - 新增 `precedents.verify({ precedentId, status: 'VERIFIED' | 'REJECTED' })`（限 `mod`/`admin`）；仅当终端判例变为 `VERIFIED` 时触发 `cases.lifecycleState -> PRECEDENT`、计入 `cases.precedentCount`、`heatScore` 与 `PRECEDENT_BACKED` 质量层级。
  - `PENDING` 判例在案卷详情页公开展示并带 `PENDING VERIFICATION` 徽章（修正 `PrecedentList` 文案说明需版主核验后方升格案卷状态）；`REJECTED` 判例从公开详情、列表、导出与 MCP 中隐藏，仅在 `/mod` 与提交者本人视图中可见。
- **审核台 `/mod` 与内联版主控制**：
  - 新增 `moderationRouter`（`listPendingPrecedents`、`listUnverifiedExhibits`、`listHiddenContent`、`unhideCase`、`unhideComment`）及受保护路由 `/mod`（非 `mod`/`admin` 返回 403/提示）。
  - 在 `/cases/$slug` 为 `mod`/`admin` 补齐 `Hide Case`（含理由弹窗）与单条评论 `Hide Comment` 按钮。

---

## 6. Phase 2 详细设计 — 前置证伪、多 Provider 真流式 AI 与 Agent 对称

### 6.1 `/submit` 实时 Kill Log 与相似案卷查重

- 新增公开只读 oRPC `cases.findSimilar({ title, oneLiner, limit })`（`limit <= 5`，边缘缓存 `s-maxage=15`）：提取去重关键词构建 FTS5 `OR` 查询，结果按 `DISMISSED`（Kill Log）→ `PRECEDENT` → `CHALLENGED`/`VIABLE` 优先级排序。
- `/submit` 在 `title.length >= 6` 或 `oneLiner.length >= 15` 时防抖 `500ms` 查询，在右侧/顶部展示「Prior Art & Kill Log Matches」卡片（含 `dismissReason` 摘要与新标签查看链接）。

### 6.2 多原生 Provider、双档路由与安全无状态 BYOK (`apps/web/src/server/ai/provider.ts`)

- `apps/web` 新增 `@ai-sdk/anthropic`、`@ai-sdk/google`（搭配既有 `@ai-sdk/openai` 与 `ai@7.x`）。
- **平台双档环境变量配置**（完全向后兼容 M1 `AI_PROVIDER`/`AI_MODEL`/`AI_API_KEY`/`AI_BASE_URL`）：
  - 通用配置：`AI_PROVIDER`（`openai | anthropic | google | openai-compatible`）、`AI_API_KEY`、`AI_MODEL`、`AI_BASE_URL`（支持 Cloudflare AI Gateway 或 OpenRouter）。
  - 分档路由：`AI_MODEL_FAST`（服务 `draft`、`copilot`、`INTAKE_TRIAGE`，推荐 `claude-haiku-5.5` 或 `gemini-3.5-flash-lite`）与 `AI_MODEL_PANEL`（服务 `DISTRIBUTION_RED_TEAM`、`MONETIZATION_RED_TEAM`、`MOAT_RED_TEAM`，推荐 `gemini-3.8-flash` 或 `gpt-5.4-mini`）；并支持可选分档凭据覆写 `AI_FAST_PROVIDER` / `AI_FAST_API_KEY` / `AI_FAST_BASE_URL`、`AI_PANEL_PROVIDER` / `AI_PANEL_API_KEY` / `AI_PANEL_BASE_URL`。
- **安全无状态 BYOK**：
  - 请求头：`x-ai-api-key`（必填触发 BYOK）、可选 `x-ai-provider`（严格白名单 `'openai' | 'anthropic' | 'google' | 'openrouter'`，默认 `'openai'`）、可选 `x-ai-model`（严格正则 `/^[a-zA-Z0-9._:/-]{2,100}$/`，缺省按 provider 取当前推荐默认模型）。
  - **严格禁止自定义 `x-ai-base-url`**：`openrouter` 仅使用硬编码官方基址 `https://openrouter.ai/api/v1`。密钥永不落库、永不写日志，所有输出与错误消息经过 `redactSecret`。

### 6.3 真流式与三种 AI 模式解耦 (`evaluate.ts` / `http-handler.ts` / `ai-stream.ts`)

- **服务端升级 `streamText`（AI SDK v7）**：
  - `mode: 'evaluate'`：使用 `streamText({ model, instructions, prompt, output: Output.object({ schema: FullEvalPayloadSchema }) })` 迭代 `partialOutputStream` 实时推送部分进度事件（`data-docket-partial`），流结束后执行 `groundEvidenceLedger` 接地校验并发送最终 `data-docket-evaluation` 与 `openuiSpec`。
  - `mode: 'draft'`：启用独立 `DraftCritiqueSchema`（`readiness: 'READY' | 'NEEDS_EVIDENCE' | 'UNCLEAR_SCOPE'`、`missingSignals: string[]`、`weakAssumptions: string[]`、`suggestedSearchQueries: string[]`、`summary`、`nextExperiment`），彻底移除混用静态启发式分数卡的问题；前端新增 `DraftReadinessCard` OpenUI 组件（启发式回退同样产出 `DraftCritiqueSchema` 并显式标 `Fallback`）。
  - `mode: 'copilot'`：使用 `streamText` 实时流式推送纯文本/结构化追问回答，上下文注入案卷、已核验证物、开放质证与最新评议摘要，不再重复渲染静态 `ScoreBreakdown` 卡片。
- **客户端真流式消费（`apps/web/src/lib/ai-stream.ts`）**：
  - 用 `response.body.getReader()` + `TextDecoder({ stream: true })` 替代 `await response.text()`，逐帧回调 `onTextDelta`、`onPartial`、`onEvaluation`，前端实时渲染文字并向 `DocketOpenUIRenderer` 传入 `isStreaming`。

### 6.4 四席位差异化红队规则与一键盲审 (`PanelReviewWorkflow` + `/api/ai/panel`)

- **差异化红队检查表（`apps/web/src/server/ai/rubrics.ts`）**：为 `INTAKE_TRIAGE`（可证伪性与痛点频率）、`DISTRIBUTION_RED_TEAM`（自然获客楔子与渠道守门人风险）、`MONETIZATION_RED_TEAM`（付费决策人与免费替代品）、`MOAT_RED_TEAM`（巨头吞并周期与切换成本）编写独立对抗性提示词与评分锚点。
- **确定性共识与分歧聚合（`packages/protocol/src/panel-synthesis.ts`，已确认裁决规则）**：
  - `synthesizePanelRun(seatEvaluations, context)` 为纯函数：
    - **自动驳回门槛**：仅在 4/4 全席完成的 `COMPLETED` 运行中，当 **`>= 2` 个席位**判定 `FATAL_KILL` 时，`consensusVerdict = 'FATAL_KILL'`（有已核验证物时自动转 `DISMISSED`）；
    - **单席致命分歧**：若仅有 **1 个席位**判定 `FATAL_KILL`（或任意席位判定 `CHALLENGED` 且 `< 2` 个 `FATAL_KILL`），`consensusVerdict = 'CHALLENGED'`，并在 `dissentPoints` 中置顶标记 `fatalDissent: true` 交由社区/版主审视；
    - **部分完成（`PARTIAL`，1–3 席成功）**：**绝不**自动转 `DISMISSED`，**绝不**晋升 `VIABLE`；仅更新聚合分数，且仅当已完成席位含 `CHALLENGED` / `FATAL_KILL` 时可将 `FILED | EXAMINING | VIABLE` 转入 `CHALLENGED`；
    - **全票/高共识可行**：当 4/4 完成且无 `FATAL_KILL`/无 `CHALLENGED`、`>= 3` 席 `VIABLE`、已核验证物 `>= 1` 且无未解决严重质证/Kill Criteria 时，`consensusVerdict = 'VIABLE'`；其余无证物或 `>= 2` 席 `NEEDS_EVIDENCE` 落为 `NEEDS_EVIDENCE`；
    - 汇总 `scoreSpread`（`minComposite`、`maxComposite`、`stdDev`）、`consensusPoints`、`dissentPoints`（不同结论或综合分极差 `>= 20`）与去重 `topKillCriteria`。
- **双路径执行与安全隔离（*工程决策*）**：
  1. **平台 Key 路径 — `evaluations.triggerPanel({ caseId })` + `PanelReviewWorkflow`**：
     - 绑定 `PANEL_WORKFLOW` 于 `wrangler.jsonc`；先校验根账号每日全席位限流（`2/天`）并原子预留 `4` 个 `ai_eval` 日预算 + `1` 个 `workflow_run` 预算（扩展 `tryConsumeDailyBudget` 支持原子 `amount` 参数）。
     - 若 `PANEL_WORKFLOW` 未绑定（本地/CI）、`ENABLE_AI_EVALUATIONS=false`、平台 Key 缺失或预算不足 `4`，则同步回退运行 4 席位确定性启发式盲审（全席显式标 `modelId: 'docket-heuristic-v1'`）并落盘 `COMPLETED`。
     - Workflow 内：Step 1 读取案卷快照 → Steps 2–5 四个席位相互盲审、各自 `retries: { limit: 1 }` 并落盘 `evaluations`（带 `panel_run_id`）→ Step 6 调用 `synthesizePanelRun` 落盘 `panel_runs` 并**一次性**更新 `cases` 聚合分数与生命周期状态。单席位 LLM 失败后不静默混入启发式假分，而是按成功数标记 `PARTIAL`（1–3 席）或 `FAILED`（0 席）。
     - 前端轮询 `evaluations.getPanelRun({ runId })` 渲染实时进度与 `PanelSynthesisCard`。
  2. **BYOK 路径 — `POST /api/ai/panel` 内存并行流式端点（无 `synthesizePanel` 外部拼装风险）**：
     - 因 Cloudflare Workflows 持久化 params，BYOK 全席位绝不进入 Workflow；前端带 `x-ai-api-key` 请求 `POST /api/ai/panel`，Worker 在单次请求内存中并行执行 4 席位（`Promise.allSettled`），通过 SSE 逐席位推送 `seat-started` / `seat-completed` / `panel-synthesized`，最后一次性原子写入 `panel_runs` + 成功席位的 `evaluations` 并执行单次生命周期流转，杜绝历史 `evaluationIds` 伪造拼接与单席位提前锁死 `DISMISSED` 竞态。

### 6.5 OpenUI 交互联动 (`apps/web/src/components/openui/docket-library.tsx`)

- 新增 `DocketOpenUIActionsProvider` Context 向组件注入可选前端回调：
  - `KillCriteriaList` 每条提供「File as Challenge」按钮，点击后滚动并展开 `ChallengeList` 表单且预填 `riskCode`、`severity`、`rationale`（提交仍由用户确认并走常规服务端鉴权与 `EVIDENCE` 证物绑定校验）；
  - `EvidenceLedgerTable` 中的证物 ID 渲染为锚点按钮，点击平滑滚动到 `#exhibit-<id>` 并短时高亮。

### 6.6 CLI / MCP 对称能力与消除 N+1

- **批量水合接口**：新增公开只读 oRPC `cases.listHydrated({ sort, category, query, cursor, limit })`（`limit <= 20`），复用服务端 `hydratePublicCasesBatch`；本地 `packages/mcp` 的 `docket_search_kill_log` 改为单次 RPC 调用，彻底消除 1+N 往返。
- **MCP 能力同步扩展（Remote `/api/mcp` 与 Local `packages/mcp` 共用协议）**：
  - 新增只读工具：`docket_find_similar`、`docket_export_case`（`format: 'json' | 'markdown'`）；
  - 新增写入工具（需 `mcp:write` + `cases:write`）：`docket_trigger_evaluation`（支持单席位 `panelRole` 或全席位 `fullPanel: true`）、`docket_add_comment`、`docket_dismiss_case`（支持 `reason`）、`docket_resolve_challenge`；
  - 新增 MCP Resources（`docket://kill-log/recent`、`docket://case/{slug}`）与 MCP Prompts（`pre-build-falsification`、`red-team-case`），所有外部文本统一经过 Spotlighting 边界包装。
- **CLI（`packages/cli`）**：新增 `similar`、`evaluate`（`--role` / `--panel`）、`comment`、`dismiss`（`--reason`）、`resolve`、`export`（`--format json|md`、`--out`）子命令，并升级 `docket inspect <slug>` 终端格式化输出（四维评分、证物匹配状态、开放质证、最新 Kill Criteria 与判例）。

---

## 7. Phase 3 详细设计 — 归档导出、SEO/OG、Cron 维护与 CI/发布

### 7.1 规范化导出与 `cases/` 社区归档

- `CaseExportSchema`（`packages/protocol/src/schemas.ts`）升级至 `schemaVersion: '1.1.0'`（同步保留 `1.0.0` 兼容解析），可选补充 `dismissReason`、证物 `excerptMatchStatus` 与判例 `verificationStatus`（仅导出非 `REJECTED` 判例）；新增纯函数 `formatCaseExportMarkdown(exported)`。
- 新增公开只读路由 `GET /cases/$slug/export.json` 与 `GET /cases/$slug/export.md`（`Cache-Control: public, s-maxage=60, stale-while-revalidate=300`），在 `/cases/$slug` 顶部提供导出下拉菜单。
- 新增零外部依赖归档同步脚本 `tools/sync-archive.mjs` 与 `.github/workflows/archive-sync.yml`（每周定时 + `workflow_dispatch`）：
  - *（工程决策）* **入库门槛**：仅归档 `PRECEDENT`（含 `>= 1` 条 `VERIFIED` 判例）、`VIABLE`（含 `>= 1` 条 `VERIFIED` 证物）及 `DISMISSED`（满足 `verifiedExhibitCount >= 1` 或 `evaluationCount >= 1` 或 `challengeCount >= 1`，剔除空案卷刷屏）；
  - **降噪与下架一致性**：比对结构化正文与证据字段（忽略 `voteScore`、`scores.heatScore`、`updatedAt` 抖动）仅在实质变化时更新 `cases/<year>/<slug>.json`；若既有归档 slug 在线上返回 `404`（已被隐藏/删除），同步 PR 自动移除对应文件。

### 7.2 发现端点、动态中英文 OG PNG 与匿名 SSR 缓存

- **发现端点**：
  - `GET /sitemap.xml`（最新 1,000 条公开非隐藏案卷，`s-maxage=3600`）；
  - `GET /robots.txt`（允许抓取公开案卷与 Kill Log，禁止 `/api/`、`/settings/`、`/mod`，指向 `sitemap.xml`）；
  - `GET /llms.txt`（面向 AI Agent 的 Docket 概览、Kill Log、`/api/mcp` 与导出接口说明）；
  - `GET /feed.xml`（Atom/RSS，支持 `?view=hot|kill_log|precedents` 与 `?category=...`，`s-maxage=300`）。
- **动态 OG PNG（`GET /api/og/$slug.png`，已确认 R2 字体方案）**：
  - 确定性纯矢量编辑风 SVG 模板（Paper Light 卡片、状态印章、案卷标题、四维得分与已核验证物数），通过 `@resvg/resvg-wasm` 光栅化为 `1200x630` PNG（`Cache-Control: public, s-maxage=3600`，零无头浏览器消耗）；
  - Inter、JetBrains Mono 与 Noto Sans SC `.ttf` 字体由 `tools/seed-og-fonts.mjs` 一次性上传至既有 `EXHIBITS_BUCKET` R2 的 `assets/fonts/` 前缀，Worker 冷启动按需加载并驻留 isolate 内存；本地/CI 中 R2 字体缺省时优雅降级为轻量拉丁回退或测试 SVG 校验；第三方字体 OFL-1.1 归属声明写入根目录 `NOTICE`；
  - 在 `routes/cases/$slug.tsx` 与 `routes/__root.tsx` 补齐 `og:title`、`og:description`、`og:image` 与 `twitter:card=summary_large_image`。
- **匿名 SSR 缓存（*工程决策*）**：
  - 在 `apps/web/src/server.ts` 使用 Worker 侧 `caches.default` 缓存 `GET /` 与 `GET /cases/$slug` 的匿名响应：仅当请求 Cookie 中**不存在** Better Auth 会话 Cookie（`better-auth.session_token` 或 `__Secure-better-auth.session_token`）时读/写缓存（忽略 `__cf_bm` 等 Cloudflare 辅助 Cookie 以保证高命中率），返回 `Cache-Control: public, s-maxage=30, stale-while-revalidate=120`；携带会话 Cookie 的请求一律跳过缓存并返回 `Cache-Control: private, no-store`，彻底消除 CDN 忽略 `Vary: Cookie` 导致串页的风险。

### 7.3 Workers Cron 定期维护

- `apps/web/wrangler.jsonc` 增加 `"triggers": { "crons": ["17 3 * * *"] }`；`apps/web/src/server.ts` 导出 `scheduled` handler：
  - 删除已过期的 `exhibit_url_cache` 行（`expires_at < nowMs`）；
  - 删除超过 7 天的 `rate_limit_buckets` 行；
  - 删除超过 90 天的 `daily_budgets` 行；
  - 将滞留在 `QUEUED`/`RUNNING` 超过 1 小时的 `panel_runs` 收口为 `PARTIAL`（若 `seats_completed > 0`）或 `FAILED`（若 `0`）。

### 7.4 CI 与 npm OIDC 自动发布流水线

- **仓库脚本目录**：全部放置于 `tools/`（`tools/verify-release-tag.mjs`、`tools/sync-archive.mjs`、`tools/seed-og-fonts.mjs`），保持 `landmines/no-scripts-directory` 严格通过。
- **每包独立 `CHANGELOG.md`**：在 Phase 3 初始化 `packages/protocol/CHANGELOG.md`、`packages/cli/CHANGELOG.md`、`packages/mcp/CHANGELOG.md`（含 `0.1.0` 基线记录）。
- **`.github/workflows/ci.yml`**：监听 `release` 分支 `push` 与 `pull_request`，执行 `pnpm install --frozen-lockfile`、`pnpm build`、`pnpm lint`、`pnpm test`、公开仓卫生检查（零本机路径/秘密）与三包 `pnpm pack --dry-run`。
- **`.github/workflows/release.yml`**：监听 `@judexlabs/docket-protocol@*`、`@judexlabs/docket@*`、`@judexlabs/docket-mcp@*` tag：
  - 运行 `node tools/verify-release-tag.mjs` 校验 tag、目标 `package.json`、`CHANGELOG.md` 一致性，并在 `@judexlabs/docket-mcp@*` 发布时额外校验 5 份插件/市场清单（`.agents/plugins/marketplace.json`、`.claude-plugin/marketplace.json`、`plugins/docket/.{antigravity,claude,codex}-plugin/plugin.json`）版本完全一致；
  - 执行 `pnpm build` / `pnpm lint` / `pnpm test`；
  - 通过 **npm Trusted Publishing（OIDC，`id-token: write`，零 `NPM_TOKEN`）** 幂等发布并创建/更新对应 GitHub Release。

---

## 8. 验证策略 (Verification)

每个 Phase 完成后均须通过根级 `pnpm check`（`vp check --deny-warnings && vp test`）与 `pnpm build`：

- **Phase 1**：`matchExhibitExcerpt` 单测（精确/滑窗/中英文/伪造引文 `MISMATCH`）；L1 `MISMATCH` 升级 L2 Browser Rendering 缓存更新与 SSRF 拦截单测；声望幂等、可逆翻牌与防自刷分回归测试；`cases.update` 降级 `VIABLE -> EXAMINING` 状态机单测；判例 `PENDING`/`VERIFIED`/`REJECTED` 权限与聚合测试；`/u/$handle` 与 `/mod` 渲染测试。
- **Phase 2**：`cases.findSimilar` FTS5 排序测试；多 Provider 配置与 BYOK 白名单/禁自定义 URL/密钥脱敏测试；`streamText` 真流式增量解析与 `draft`/`copilot` 解耦测试；`synthesizePanelRun` 全分支单测（`>= 2` `FATAL_KILL`、单席分歧、`PARTIAL` 不自动驳回）；`PanelReviewWorkflow` 与 `POST /api/ai/panel` 集成测试；`cases.listHydrated` 消除本地 MCP N+1 与新增 CLI/MCP 工具合约测试。
- **Phase 3**：`0002_m2_trust_and_evals.sql` 迁移幂等与存量回填测试；`CaseExportSchema` 1.0/1.1 校验与 Markdown 导出测试；`sitemap.xml`/`robots.txt`/`llms.txt`/`feed.xml`/OG 卡片端点测试；`caches.default` 匿名缓存与 Session Cookie 旁路测试；Cron 清理单测；`tools/verify-release-tag.mjs` 与 `tools/sync-archive.mjs` 单元测试。

---

## 9. 留给实现者决定的细节 (Left to the Builder)

- `/u/$handle`、`/mod`、`PanelSynthesisCard` 与 `DraftReadinessCard` 的具体 Tailwind v4 栅格与视觉微调（须沿用 Paper Light / Obsidian Dark 色彩令牌与 WCAG AA）。
- `tools/verify-release-tag.mjs`、`tools/sync-archive.mjs`、`tools/seed-og-fonts.mjs` 的 CLI 参数细节与日志格式。
- `vite.config.ts` 中针对 `packages/protocol/src/index.ts`、`schemas.ts`、`apps/web/src/db/schema.ts` 新增导出所需的最小 `landmines/max-exports-per-module` 白名单数值更新。

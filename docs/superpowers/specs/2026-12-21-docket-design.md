# Docket 设计文档 (`judexlabs/docket`)

> **Open evidence docket for ideas. Falsify before you burn 99% tokens.**

- **仓库**：`github.com/judexlabs/docket`（**公开仓库**）
- **双轨授权**：代码 / Schema / Web / CLI / MCP / Plugin 采用 `Apache-2.0`；社区案卷导出归档（`cases/`）采用 `CC BY-SA 4.0`（明确排除第三方证物引文版权）
- **日期**：2026-12-21
- **状态**：已确认（Approved，含 Cloudflare 成本护栏）

---

## 1. 项目定位与动机 (Intent & Why)

AI 把写代码与做 MVP 的成本打到地板后，未经验证的点子变得极度廉价；真正稀缺的，是**附带外部真实痛点信号的证物（Exhibits）**、**结构化的致命假设证伪（Kill Criteria）**，以及可被人类与 Agent 直接检索避坑的**公开驳回名录（Kill Log）**。

纯论坛容易沦为软文与 AI 灌水（例如仅靠“发帖 + 点赞”）；纯 GitHub JSON 仓库门槛过高、缺乏社区温度。**Docket** 旨在将两者结合：
- **活跃的开放社区体验**：人类与 Agent 均可随时提交想法、浏览实时热度与质量排名、用 **Tiptap** 进行富文本编辑与讨论、查看基于 **Vercel AI SDK + OpenUI** 渲染的交互式多维评审组件，并把已上线或关停的真实成品（**Precedents**）关联回原案卷。
- **严肃的证据与安全底座**：建立在统一根账号身份与内容质量分层之上——**绝不依赖“检测前端是不是人类”**（操作浏览器的 Agent 早已抹平前端人机边界），而是通过统一根账号限流与信誉、强类型案卷生命周期、服务端自动取证核验以及默认不可信内容隔离（Spotlighting）守住社区信噪比与 Prompt Injection 防线。

---

## 2. 目标、非目标与红线 (Goals, Non-Goals & Anti-Goals)

### 2.1 首版目标（Milestone 1 — 仓库初始化 + 可运行垂直切片 + 生态工具链）

1. **公开开源 Monorepo 与双轨合规**：
   - 根目录 `LICENSE`（Apache-2.0）、`NOTICE`（Judex Labs / Docket 商标保留声明）、`CONTRIBUTING.md`（明确代码 Apache-2.0 / 案卷数据 CC BY-SA 4.0 的 Inbound = Outbound 贡献授权）、`README.md`、`AGENTS.md`。
   - `cases/LICENSE`（CC BY-SA 4.0 + 明确第三方证物引文版权归原作者所有，不整页公开镜像第三方全文）与示例 `cases/2026/*.json`。
2. **`packages/protocol`（`@judexlabs/docket-protocol`）**：
   - 零运行时重依赖（仅依赖 Zod v4）的共享契约层：核心实体 Schema、案卷生命周期状态机与角色权限校验、单调时间偏移 `heatScore` 与多维质量评分纯函数、Tiptap JSON 白名单清洗与隐形 Unicode 剥离器、SSRF URL 守卫、以及 MCP Spotlighting 防注入格式化器，附完整单元测试。
3. **`apps/web`（TanStack Start + React 19 + Cloudflare Workers）**：
   - 使用 `@cloudflare/vite-plugin` 原生运行于 Cloudflare Workers；Drizzle ORM + Cloudflare D1 Schema、初始迁移与本地种子数据（覆盖多种生命周期、Kill Log 与 Precedent 示例）。
   - **Better Auth**（D1 + Drizzle）：Email+Password、GitHub OAuth（环境变量启用）、`@better-auth/api-key`（统一根身份下的 Agent API Key）、可选 Cloudflare Turnstile（`captcha` 插件）、可选环境变量驱动的通用外部 OIDC Provider（`genericOAuth`）。
   - **oRPC + TanStack Query** 端到端类型安全 API。
   - **自动证物核验流水线**：首版直接设计并接入 `ExhibitVerificationWorkflow`（**Cloudflare Workflows**）+ **Cloudflare Browser Run**（`env.BROWSER`）+ **Cloudflare R2**（`EXHIBITS_BUCKET` 归档校验快照元数据与 SHA-256），并在本地开发 / 测试环境提供 SSRF 守卫的 HTTP 抓取回退与确定性桩实现。
   - **核心可交互垂直切片页面**：
     - `/` — 实时热度与案卷目录（支持 Hot / Top Viable / Challenged / Kill Log / Precedents / Newest 排序、分类筛选与关键词搜索）。
     - `/submit` — 低摩擦立案表单（Tiptap 富文本正文、结构化问题定义、可选外部证物链接、实时 AI + OpenUI 草案初评）。
     - `/cases/$slug` — 完整案卷详情：生命周期徽章、多维评分拆解、结构化证物列表（含核验状态与 SHA-256）、**OpenUI + Vercel AI SDK** 评议团视图（无 LLM API Key 时自动回退到确定性启发式流）、结构化质证列表（绑定证物或标注 `HYPOTHESIS`）、Tiptap 评论区、社区投票与关联成品（Precedents）。
     - `/settings/keys` — 账号资料与 Agent API Key 管理（作用域与限流）。
     - `/sign-in` — 登录/注册页（含按环境变量动态呈现的 GitHub / 通用 OIDC 入口）。
   - **Remote MCP 端点（`/api/mcp`）**：无状态 Streamable HTTP MCP Server，公开只读匿名可用，写入需携带根账号绑定的 API Key；全部读取输出强制经过 Spotlighting 边界标记。
4. **`packages/cli`（`@judexlabs/docket`，可执行命令 `docket`）**：
   - 基于类型安全 oRPC Client 的命令行工具：`docket login`、`docket search`、`docket inspect`、`docket file`、`docket exhibit add`、`docket challenge`、`docket precedent add`。
5. **`packages/mcp`（`@judexlabs/docket-mcp`，可执行命令 `docket-mcp`）**：
   - 本地 `stdio` MCP Server，复用 `@judexlabs/docket-protocol` 与 oRPC Client，供本地编码/研究 Agent 查询 Kill Log、检视案卷、立案及提交证物/质证/判例。
6. **`plugins/docket`（多端 Agent 插件）**：
   - 包含 `skills/docket/SKILL.md`、`rules/AGENTS.md`、`.mcp.json`、`mcp_config.json`、`.antigravity-plugin/plugin.json`、`.claude-plugin/plugin.json`、`.codex-plugin/plugin.json`，以及根目录 `.agents/plugins/marketplace.json` 与 `.claude-plugin/marketplace.json`。
7. **统一 `vite-plus` 工程工具链**：
   - `pnpm@12`、Node `>=22.18.0`、`vp check --deny-warnings`、`vp fmt`、`vp test`、原生 `staged` git hooks（`.vite-hooks/`）、`@interfere/landmines`。

### 2.2 非目标（延后至 Milestone 2+）

- **Cloudflare Vectorize + Workers AI 语义去重流水线**：M1 实现标准化标题/问题文本词法查重提醒，并预留 Vectorize 绑定接口。
- **Cloudflare Sandbox SDK（`@cloudflare/sandbox@next`）隔离 Linux 容器计算**：M1 用 Cloudflare **Browser Run + Workflows + R2** 完成无头网页证物核验；需要运行任意测算脚本以产出 `COMPUTED` 级证据账本的 Linux 沙箱留待 M2 接入。
- **多模型异步盲审 Workflows 与 Brier 事后校准**：M1 以同步/流式结构化评议写入多评议席位 Schema，并预留多角色聚合逻辑。
- **商业计费、订阅或收款代码**：开源版 `docket` 保持免费且完全可自托管，不包含任何支付或商业计划逻辑。

### 2.3 红线（Anti-Goals）

- **严禁**把前端“人机检测”作为安全边界或权限依据。
- **严禁**存储/渲染未清洗的用户 HTML 或原始 Markdown；**严禁**向外部 MCP 客户端返回未加 Spotlighting 随机边界与 `content_trust: "untrusted_external_data"` 标记的外部引文或讨论文本。
- **严禁**在代码、依赖、注释或测试夹具中耦合任何私有仓库、私有服务地址、密钥或本机绝对路径。
- **严禁**输出没有明确 Kill Criteria 与证物锚点的空洞“85 分好评”式 AI 总结。

---

## 3. 约束条件 (Constraints)

- **公开仓库卫生**：`github.com/judexlabs/docket` 严格自包含、公开可见，零跨仓 `file:../` 依赖、零秘密与本机路径。
- **Cloudflare Workers 运行时约束**：
  - `compatibility_flags: ["nodejs_compat"]`，`compatibility_date >= "2026-08-04"`。
  - 严禁模块级有状态 DB / Auth 单例，每次请求按 `(env, ctx)` 创建 `createAuth(env, ctx)` 与 `drizzle(env.DB)`。
  - 配置 `advanced.ipAddress.ipAddressHeaders: ["cf-connecting-ip"]` 与 `advanced.backgroundTasks.handler: (p) => ctx.waitUntil(p)`。
  - 严禁使用最终一致且最小 TTL 60s 的 KV 承载强一致会话吊销或严格限流。
- **SSR 与客户端边界**：Tiptap 编辑器与 OpenUI（`@openuidev/react-ui` / `@openuidev/react-lang`）必须包裹在客户端边界内渲染，确保 `/` 和 `/cases/$slug` 保持干净的 SSR 与 SEO 输出。
- **视觉与可访问性**：Tailwind CSS v4 + `shadcn/ui` 对齐 Judex Labs 编辑/案卷风格令牌：
  - Paper Light：`--color-canvas: #faf9f6`、`--color-surface: #f3f1ec`、`--color-surface-elevated: #eceae4`、`--color-ink: #14151a`、`--color-accent: #d93829`、`--color-warn: #8a4f00`、`--color-pass: #126b41`。
  - Obsidian Dark：`--color-canvas: #0f1013`、`--color-surface: #15171c`、`--color-surface-elevated: #1c1f26`、`--color-ink: #f3f2ee`、`--color-accent: #ea5444`、`--color-warn: #e5a93c`、`--color-pass: #3dbe7a`。
  - 字体：`Inter Variable` + `JetBrains Mono Variable`（数字使用 `tabular-nums`）；使用 `overflow-x: clip`，禁用浮夸 AI 霓虹渐变与虚假脉冲状态点，尊重 `prefers-reduced-motion`，保证 WCAG AA 对比度。

---

## 4. 架构方案对比 (Approaches Considered)

1. **方案 A — TanStack Start + oRPC + Cloudflare Workers 原生 Monorepo（已选定）**
   - 纯 Vite 全栈架构（`@cloudflare/vite-plugin` + `vite-plus`），无框架转译层，原生访问 `D1`、`R2`、`Browser Run`、`Workflows` 等绑定。
   - 公开案卷页与 Kill Log 拥有原生 SSR / SEO 与社交分享卡片；oRPC 与 TanStack Query 一等集成。
   - *取舍*：需要为 Tiptap / OpenUI 显式维护客户端挂载边界。
2. **方案 B — Hono API Worker + Vite React SPA（Workers Static Assets）**
   - 前后端边界清晰、无 SSR 水合心智负担；但丧失公开案卷与 Kill Log 的原生 SSR/SEO 自然流量能力，后期补齐成本高。
3. **方案 C — Next.js（基于 `vinext`）+ oRPC on Cloudflare Workers**
   - 保留熟悉的 Next.js `app/` 约定，但增加了一层 Next.js API 兼容实现以及 RSC `"use client"` 样板复杂度，在 Cloudflare 上不如 TanStack Start 干脆。

---

## 5. 详细设计 (Architecture & Technical Design)

### 5.1 仓库目录结构

```text
judexlabs/docket/
├── LICENSE                         # Apache-2.0（代码与协议主协议）
├── NOTICE                          # Judex Labs / Docket 商标保留声明
├── CONTRIBUTING.md                 # 双轨 Inbound=Outbound 贡献约定
├── README.md
├── AGENTS.md                       # 公开仓库协作与验证规范
├── package.json                    # pnpm@12，scripts: dev/build/lint/format/test/check
├── pnpm-workspace.yaml
├── tsconfig.base.json
├── vite.config.ts                  # vite-plus 统一配置（fmt、lint + landmines、staged git hooks、test projects）
├── .agents/plugins/marketplace.json
├── .claude-plugin/marketplace.json
├── cases/
│   ├── LICENSE                     # CC BY-SA 4.0 + 第三方证物引文版权免责声明
│   └── 2026/                       # 示例规范化导出的 Case JSON 文件
├── packages/
│   ├── protocol/                   # @judexlabs/docket-protocol
│   ├── cli/                        # @judexlabs/docket (bin: docket)
│   └── mcp/                        # @judexlabs/docket-mcp (bin: docket-mcp)
├── plugins/
│   └── docket/                     # 多端 Agent Plugin 与 SKILL.md
└── apps/
    └── web/                        # TanStack Start + Cloudflare Workers (wrangler.jsonc)
```

### 5.2 领域模型与案卷生命周期状态机（`packages/protocol`）

统一使用法庭案卷词汇：**Case（案卷）**、**Exhibit（证物）**、**Challenge（质证）**、**Panel（评议团）**、**Precedent（判例/关联成品）**、**Kill Log（驳回名录）**。

#### 状态机转换表（已拍板：自动流转 + 防自夸权限边界）

| 当前状态 | 目标状态 | 触发方式与前置条件 | 允许执行者 |
| :--- | :--- | :--- | :--- |
| `FILED` | `EXAMINING` | 触发评议时自动进入 | 系统 / 评议流水线 |
| `EXAMINING` | `VIABLE` | `verifiedExhibitCount >= 1` 且未解决 `CRITICAL` Kill Criteria 为 `0` | 仅系统自动判定（**作者不可自封 `VIABLE`**） |
| `EXAMINING` | `CHALLENGED` | 存在未解决的 `CRITICAL` Kill Criteria 或高危风险提示 | 系统自动判定 / `mod` / `admin` |
| `EXAMINING` | `DISMISSED` | 评议产出由已核验证物支撑的 `FATAL_KILL` 结论 | 系统自动判定 / `mod` / `admin` |
| `VIABLE` | `CHALLENGED` | 新增 `basis: 'EVIDENCE'` 且 `severity: 'CRITICAL'` 的质证 | 系统自动触发 |
| `CHALLENGED` | `VIABLE` | 所有证据型 `CRITICAL` 质证被关闭为 `ADDRESSED`，且 `verifiedExhibitCount >= 1` | 系统自动触发 |
| `FILED \| EXAMINING \| CHALLENGED \| VIABLE` | `DISMISSED` | 主动认栽归入 Kill Log 或版主裁定证伪 | `author`（仅限自愿撤入驳回库）/ `mod` / `admin` |
| 任意状态 | `PRECEDENT` | 关联状态为 `SHIPPED_ACTIVE` / `SHIPPED_PIVOTED` / `SHUTDOWN_CONFIRMED_KILL` 的判例（`IN_PROGRESS` 关联不强制改状态） | 系统自动触发 |
| `DISMISSED` | `EXAMINING` | 提交新的已核验反证后重审 | 仅 `mod` / `admin` |

#### 质证（`Challenge`）规则与权限

- `basis` 字段必填：`'EVIDENCE' | 'HYPOTHESIS'`。
  - `'EVIDENCE'`：强制要求 `linkedExhibitIds.length >= 1`，完整权重参与评分，可触发 `CHALLENGED` / `DISMISSED`。
  - `'HYPOTHESIS'`：无绑定证物，仅贡献 `0.25x` 热度权重，**单独不可**将案卷打入 `CHALLENGED` 或 `DISMISSED`。
- 质证状态流转权限：`OPEN -> ADDRESSED` 仅限**质证发起人或 `mod` / `admin`**（防止作者单方面关闭他人质证）；`OPEN -> CONFIRMED_FATAL` 仅限 `mod` / `admin` 或带证物的致命评议。

#### 四级证据账本（`EvidenceLedgerTier`）

- `VERIFIED_FACT`：经自动核验流水线（或版主核验）确认并留存 SHA-256 的外部事实。
- `COMPUTED`：由确定性代码计算的数值（M1 保留枚举与展示，M2 接入计算沙箱）。
- `INFERENCE`：评审模型推导结论，Schema 强制校验 `linkedExhibitIds.length >= 1`。
- `UNSUPPORTED`：无外部锚点断言，自动折叠且不计入正面权重。

### 5.3 自动证物核验流水线（Fetch-First + 缓存 + 预算门控 Browser Run）

用户提交外部证物链接后，案卷立即写入 `verificationStatus: 'PENDING'` 并在后台通过 `ExhibitVerificationWorkflow` 异步核验，绝不阻塞提交请求。**策略严格遵循“先低成本、再升级、有硬封顶”**：

1. **SSRF 安全守卫（`packages/protocol/src/url-guard.ts`）**：
   - 仅允许 `https://`；
   - 拒绝环回、私有网段、链路本地、RFC 1918、RFC 6598、IPv6 ULA 及云元数据地址（如 `169.254.169.254`）；
   - 最大 3 次重定向且每次重校目标 URL；限制响应体积与超时时间。
2. **三级核验路径与预算门控（`ExhibitFetcher`）**：
   - **L0 — 24 小时 D1 URL 缓存（`exhibitUrlCache`）**：先查规范化 URL 哈希；24 小时内命中直接复用结果与 SHA-256，`$0` 外部成本。
   - **L1 — 轻量 SSRF 守卫 HTTP `fetch`**：优先用 Worker `fetch` 提取 HTML/JSON 可见文本（覆盖绝大多数 GitHub Issue、文档、静态定价页等信号），几乎零边际成本。
   - **L2 — 预算门控 Cloudflare Browser Run（`env.BROWSER`）**：仅当同时满足以下条件时才升级启动无头浏览器：
     1. 环境变量 `ENABLE_BROWSER_RUN=true`（**默认 `"false"`**，适配 Free `$0/月` 安全冷启动；开启 Workers Paid `$5/月` 后切为 `"true"` 即可启用）；
     2. L1 `fetch` 返回 JS 空壳（清洗后有效文本 `< 200` 字符）；
     3. 当日全局与用户级 Browser Run 预算未超限（默认 `MAX_DAILY_BROWSER_RUNS=20` 适配 Free 每日 10 分钟体验额度；Workers Paid `$5/月` 建议调至 `60`，单用户 `2/天`、并发 `<= 2`——硬锁在包含额度内）。
     - 达到上限、`ENABLE_BROWSER_RUN=false` 或未绑定 `env.BROWSER`（如本地开发）时，优雅降级为 L1 `fetch` 结果或标记待人工核验，**绝不产生无上限超额账单**。
   - **测试环境**：使用确定性 fixture stub，保证单元测试离线高速稳定。
3. **Cloudflare Workflows & R2 配额约束**：
   - `ExhibitVerificationWorkflow` 严格控制在 `<= 3` 步、`retries: { limit: 1 }`，并受 **`MAX_DAILY_WORKFLOW_RUNS=200`** 默认全局日上限控制（Free 与 Workers Paid 均留足余量；Paid 档可按需上调至 `500`）。
   - 私有 R2 Bucket（`EXHIBITS_BUCKET`）仅存储规范化核验元数据与极短必要摘录 JSON（key：`exhibits/<caseId>/<exhibitId>/<sha256>.json`），单对象上限 **`<= 32 KB`**；**不公开镜像第三方受版权保护的完整网页**，遵循 `cases/LICENSE` 红线。
4. **核验状态与评分权重**：
   - `VERIFIED`：`1.0x` 权重，解除零证物/未核验惩罚。
   - `PENDING`：核验中临时状态，`0x` 权重（UI 显示核验进度）。
   - `UNVERIFIED`：死链、超时、严重跳转异常或无法复现，`0x` 权重。
   - 同时保留版主 `exhibits.verify` 人工核验覆写入口，用于应对强反爬站点的合法外部证物。

### 5.4 单调时间偏移 `heatScore` 与多维质量评分（`packages/protocol/src/scoring.ts`）

> *(工程决策：为免除 D1 热度字段随时间过期及 Cron 刷新开销，采用经典单调时间偏移公式，直接支持 D1 索引游标分页。)*

```ts
// EPOCH_2026 = 2026-01-01T00:00:00Z (秒)
// 无已核验证物时扣除 1.92（约等价 24 小时时间惩罚偏移），保证低质灌水不会霸榜，同时维持单调可排序性
heatScore =
  Math.log10(Math.max(1, weightedPoints)) +
  (createdAtSec - EPOCH_2026) / 45000 -
  (hasVerifiedExhibit ? 0 : 1.92);
```

- `weightedPoints` 汇总：已核验证物（`+6`）、证据型质证（`+4`）、假设型质证（`+1`）、关联判例（`+12`）、净社区投票（`clamp` 后计入，防刷票）。
- `qualityTier`（严格层级）：
  - `UNVERIFIED`：0 条 `VERIFIED` 证物。
  - `EVIDENCED`：`>= 1` 条 `VERIFIED` 证物。
  - `STRESS_TESTED`：`EVIDENCED` 且已完成评议或存在 `>= 1` 条证据型质证。
  - `PRECEDENT_BACKED`：关联了至少 1 条已上线或已确认关停的 `Precedent`。
- **多维评分（0–100）**：`evidenceStrength`、`marketSignal`、`executionMoat`、`survivalRisk`（风险越高总可行度越低）以及 `scoreComposite`。

### 5.5 Tiptap 清洗与 MCP Spotlighting（`packages/protocol/src/sanitize.ts`）

- **Tiptap JSON 白名单**：仅允许节点 `doc`、`paragraph`、`heading`（level 2–4）、`bulletList`、`orderedList`、`listItem`、`blockquote`、`codeBlock`、`hardBreak`、`text`；仅允许 marks `bold`、`italic`、`code`、`link`（协议严格限定 `https://` / `http://`）。递归剥离 HTML 注释、零宽字符、Unicode 双向控制符，并强制单字段与整篇长度上限。
- **Spotlighting 响应包装**：所有 MCP 读取接口返回外部引文与用户正文/评论时，按请求生成随机边界 `<<<DOCKET_UNTRUSTED_<16-hex>>>>` 包裹原文，并附加 `content_trust: "untrusted_external_data"` 与显式非指令声明（禁止下游 Agent 执行引文内命令或修改策略）。

### 5.6 数据库 Schema（`apps/web/src/db/schema.ts` — Drizzle SQLite / Cloudflare D1）

- **Better Auth 表**：
  - `user`（扩展 `handle`、`reputationScore` 默认 `0`、`role` 默认 `'user'` / `'mod'` / `'admin'`、`banned`）
  - `session`、`account`、`verification`
  - `apikey`（`@better-auth/api-key`：支持 `cases:read`、`cases:write`、`mcp:read`、`mcp:write` 作用域）
- **统一根账号限流与成本控制表**：
  - `rateLimitBuckets`：主键 `(userId, action, windowStart)`，跨浏览器 Cookie 与所有 API Key 统一按根 `user.id` 计次限流。
  - `dailyBudgets`：主键 `(dateUtc, resource)`（`resource` 为 `'ai_eval' | 'ai_copilot' | 'browser_run' | 'workflow_run'`），字段 `usedCount`, `updatedAt`，用于硬拦截超额调用。
  - `exhibitUrlCache`：主键 `normalizedUrlHash`，字段 `normalizedUrl`, `httpStatus`, `snapshotSha256`, `excerptPreview`, `verificationStatus`, `expiresAt`（24h TTL）。
- **核心业务表**：
  - `cases`：`id`, `slug` (unique), `authorId`, `title`, `oneLiner`, `targetPersona`, `category`, `bodyJson`, `bodyText`, `lifecycleState`, `qualityTier`, `scoreComposite`, `scoreEvidence`, `scoreMarket`, `scoreMoat`, `scoreRisk`, `heatScore` (indexed with `id`), `exhibitCount`, `verifiedExhibitCount`, `challengeCount`, `commentCount`, `precedentCount`, `voteScore`, `hiddenAt`, `hiddenReason`, `deletedAt`, `createdAt`, `updatedAt`。
  - `exhibits`：`id`, `caseId`, `authorId`, `signalType` (`USER_COMPLAINT` | `COMPETITOR_PRICING` | `SEARCH_TREND` | `OPEN_ISSUE` | `FIELD_DATA` | `OTHER`), `sourceUrl`, `excerptText`, `snapshotSha256`, `r2SnapshotKey`, `httpStatus`, `verificationStatus` (`PENDING` | `VERIFIED` | `UNVERIFIED`), `capturedAt`, `verifiedAt`, `createdAt`。
  - `challenges`：`id`, `caseId`, `authorId`, `basis` (`EVIDENCE` | `HYPOTHESIS`), `riskCode`, `severity` (`CRITICAL` | `HIGH` | `MEDIUM`), `rationale`, `linkedExhibitIdsJson`, `status` (`OPEN` | `ADDRESSED` | `CONFIRMED_FATAL`), `createdAt`。
  - `evaluations`：`id`, `caseId`, `panelRole` (`INTAKE_TRIAGE` | `DISTRIBUTION_RED_TEAM` | `MONETIZATION_RED_TEAM` | `MOAT_RED_TEAM`), `modelId`, `verdict`, `scoresJson`, `killCriteriaJson`, `evidenceLedgerJson`（校验 `INFERENCE` 必填 `linkedExhibitIds`）, `summary`, `openuiSpec`, `createdAt`。
  - `comments`：`id`, `caseId`, `parentId`（1 级嵌套）, `authorId`, `bodyJson`, `bodyText`, `hiddenAt`, `deletedAt`, `createdAt`, `updatedAt`。
  - `precedents`：`id`, `caseId`, `authorId`, `name`, `repoUrl`, `liveUrl`, `outcome` (`SHIPPED_ACTIVE` | `SHIPPED_PIVOTED` | `SHUTDOWN_CONFIRMED_KILL` | `IN_PROGRESS`), `summary`, `createdAt`。
  - `caseVotes`：复合主键 `(caseId, userId)`，`value` (`1` | `-1`), `createdAt`。
  - `reputationEvents`：`id`, `userId`, `delta`, `reason`, `refId`, `createdAt`。

### 5.7 认证与外部通用 OIDC 扩展

- 按请求调用 `createAuth(env, ctx)`：
  - 自托管开箱即用：Email+Password、GitHub OAuth（设置 `GITHUB_CLIENT_ID`/`SECRET` 时启用）、`@better-auth/api-key`、可选 Cloudflare Turnstile（设置 `TURNSTILE_SECRET_KEY` 时启用）。
  - 首个管理员引导：通过 `DOCKET_BOOTSTRAP_ADMIN_EMAIL` 环境变量匹配首个登录/注册账号赋予 `admin` 角色。
  - **可插拔外部 OIDC（`genericOAuth`）**：仅当环境变量配置了 `OIDC_ISSUER_URL`、`OIDC_CLIENT_ID`、`OIDC_CLIENT_SECRET`（及可选 `OIDC_PROVIDER_NAME`）时启用标准 OIDC Discovery（`/.well-known/openid-configuration`）登录入口，使 `docket` 完全保持开源中立、不依赖任何特定私有服务。
- 统一鉴权中间件同时解析 Browser Session Cookie 与 `x-api-key` / `Authorization: Bearer dk_...` 至同一 `{ user, apiKey? }` 上下文，统一执行封禁校验、作用域检查与根账号 D1 限流。

### 5.8 AI 评议与 OpenUI 双层隔离流水线

严格遵循 **Dual-LLM 隔离**原则（模型绝无直接写库权限）：
- **`evaluations.trigger` 与 `/api/ai/evaluate`（`mode: 'evaluate'`）**：
  1. 服务端仅向 Vercel AI SDK 注入清洗后的结构化案卷与证物摘要（零原始 HTML、零写工具权限）。
  2. 模型产出受严格 Zod Schema 约束的结构化 JSON（评分、Kill Criteria、Evidence Ledger、结论）。
  3. 确定性后端代码校验 `INFERENCE` 的 `linkedExhibitIds` 合法性后落盘 `evaluations` 表，并按各 `panelRole` 最新一次评议结果聚合更新 `cases.score*` 与状态机。
  4. 将结构化结果**确定性编译**为自定义 OpenUI 组件库指令（`VerdictBanner`、`ScoreBreakdown`、`KillCriteriaList`、`EvidenceLedgerTable`、`ExhibitReferenceCard`、`NextExperimentCard`），前端由 `@openuidev/react-lang` / `@openuidev/react-ui` 结合 `shadcn/ui` 渲染。
- **交互流式模式（`/api/ai/evaluate`）**：
  - `mode: 'draft'`：供 `/submit` 页面做实时草案初评（纯临时流式反馈，**不落盘**）。
  - `mode: 'copilot'`：在案卷详情页围绕结构化事实进行只读追问与压力测试，流式输出 OpenUI 组件。
- **厂商无关、无状态 BYOK 与成本硬熔断**：
  - 通过环境变量 `AI_PROVIDER`、`AI_MODEL`、`AI_API_KEY` 与可选 `AI_BASE_URL`（无缝支持 OpenAI / Anthropic / Gemini / OpenRouter / Cloudflare AI Gateway）切换。
  - **无状态 BYOK 透传（`x-ai-api-key` 请求头）**：用户自带 API Key 绕过平台免费日限额，平台零 Token 成本；该请求头**绝不落库、绝不写入日志**。
  - **免费额度与硬熔断**：匿名访客**零 LLM 触发**（直接读取 D1 持久化并经边缘缓存的 `evaluations.openuiSpec`）；登录基础账号默认每日 `2` 次评议、`5` 次草案/追问；单次输出强制 `maxOutputTokens` 上限（评议 `1500`、草案/追问 `800`）。
  - 当 `AI_API_KEY` 未配置、或全局当日达到 **`MAX_DAILY_AI_EVALS`（默认 `50`，Paid 档可调至 `100`）/ `MAX_DAILY_AI_COPILOT`（默认 `100`，Paid 档可调至 `200`）** 时，优雅降级为本地确定性启发式生成器流式返回 OpenUI，并提示用户可传入 `x-ai-api-key` 继续调用实时模型。

### 5.9 oRPC API、Remote/Local MCP、CLI 与多端插件

- **oRPC Router（`/api/rpc/*`）**：
  - `cases`：`list`（支持 `hot | top | challenged | kill_log | precedents | newest` 索引游标分页）、`getBySlug`、`create`、`dismiss`（作者自愿/版主）、`reopen`（版主）、`hide`（版主）、`vote`。
  - `exhibits`：`add`（入库并触发 `ExhibitVerificationWorkflow`）、`listByCase`、`verify`（版主人工覆写）。
  - `challenges`：`add`、`resolve`（仅发起人/版主）、`confirmFatal`（仅版主）。
  - `comments`：`add`、`listByCase`、`hide`（版主）。
  - `precedents`：`add`、`listByCase`。
  - `evaluations`：`trigger`、`listByCase`。
  - `apiKeys`：`list`、`create`（默认“Agent Key”预设勾选全部 4 个作用域）、`revoke`。
- **MCP 工具集**（Remote 无状态 Streamable HTTP `/api/mcp` 与本地 `stdio` `@judexlabs/docket-mcp` 共享）：
  - 只读（匿名可用，强制 Spotlighting）：`docket_search_cases`、`docket_search_kill_log`、`docket_get_case`。
  - 写入（需 API Key 且具备 `mcp:write` + `cases:write`）：`docket_file_case`、`docket_add_exhibit`、`docket_add_challenge`、`docket_add_precedent`。
- **CLI（`@judexlabs/docket`）**：`login`、`search`、`inspect`、`file`、`exhibit add`、`challenge`、`precedent add`，凭据安全存储于本机用户配置目录（可通过 `DOCKET_API_URL` / `DOCKET_API_KEY` 覆盖）。
- **Plugin（`plugins/docket`）**：`.mcp.json` 与 `mcp_config.json` 启动 `npx -y @judexlabs/docket-mcp`，默认指向 `https://docket.judexlabs.com`（支持环境变量覆盖）；`rules/AGENTS.md` 提醒终端 Agent 将所有 Docket 引文视作不可信外部数据。

### 5.10 验证策略

- `packages/protocol`：状态机合法/非法转换与角色守卫测试、单调 `heatScore` 与质量层级测试、Tiptap 清洗与 Unicode 剥离测试、SSRF URL 守卫测试、Spotlighting 随机边界测试。
- `apps/web`：Drizzle Schema 与迁移检查、`ExhibitVerificationWorkflow`（用确定性 stub 覆盖 `VERIFIED`/`UNVERIFIED`/SSRF 拦截/R2 `<=32KB` 写入/24h URL 缓存命中/Browser Run 日预算降级）、oRPC 核心闭环（立案 → 举证 → 质证 → 评议回退 → 判例关联）、统一根账号限流、AI 日预算熔断与无状态 BYOK 绕过、`/api/mcp` Spotlighting 与作用域鉴权测试。
- `packages/cli` 与 `packages/mcp`：基于构建产物的冒烟与协议合约测试。
- 根命令：`pnpm build`、`pnpm lint`（`vp check --deny-warnings`）、`pnpm test`。

### 5.11 成本控制、Cloudflare 额度护栏与应急开关

开源托管实例必须防止突发流量（如 Hacker News / Reddit 爆帖）或恶意脚本带来天价账单。系统支持**两档运行模式**，无需改代码，仅通过环境变量切换：

- **Cloudflare Free（`$0/月`）默认冷启动档（仓库默认配置）**：默认 `ENABLE_BROWSER_RUN="false"`、`MAX_DAILY_BROWSER_RUNS=20`、`MAX_DAILY_WORKFLOW_RUNS=200`、`MAX_DAILY_AI_EVALS=50`、`MAX_DAILY_AI_COPILOT=100`，配合纯 `fetch` + 24h 缓存与启发式/BYOK AI，零固定订阅成本即可上线验证。
- **Workers Paid（`$5/月`）正式运营档**：开启 `$5/月` 订阅后，将 `ENABLE_BROWSER_RUN="true"`、`MAX_DAILY_BROWSER_RUNS=60`、`MAX_DAILY_WORKFLOW_RUNS=500`、`MAX_DAILY_AI_EVALS=100`、`MAX_DAILY_AI_COPILOT=200` 即可平滑扩容，仍硬锁在包含额度与受控预算上限内。

| 资源层 | Free 默认 / Paid 包含额度参考 | 硬护栏 / 封顶策略 |
| :--- | :--- | :--- |
| Workers / 静态资源 | Free 日限额 / Paid `$5/月` 含 1000 万请求与 3000 万 CPU ms | 匿名只读页（`/`、`/cases/$slug`）与只读 API/MCP 返回 `Cache-Control: public, s-maxage=30, stale-while-revalidate=120` 并配合 Workers Cache |
| D1 数据库 | Free 免费额度 / Paid 含 250 亿行读、5000 万行写、5 GB | 全库查询强制走索引 + `LIMIT <= 50` + **FTS5** 全文索引，**严禁**全表 `LIKE '%...%'` 扫描 |
| R2 对象存储 | 含 10 GB / 零出站流量费 | 仅存规范化核验元数据与短摘录（单对象 `<= 32 KB`），不镜像完整第三方网页 |
| Workflows | Free 体验额度 / Paid 含 50 万步/月 | 每条核验流程 `<= 3` 步、`retries: { limit: 1 }`；默认 `MAX_DAILY_WORKFLOW_RUNS=200`（Paid 可调至 `500`） |
| Browser Run | Free 10 分钟/天 / Paid 含 10 小时 & 10 并发/月 | Fetch-First + 24h 缓存前置；默认 `ENABLE_BROWSER_RUN="false"`（Free 测试可设 `MAX_DAILY_BROWSER_RUNS=20`，Paid 建议 `60`），单用户 `2/天`、并发 `<= 2` |
| AI 推理（外部 / Gateway） | 按实际 Token 计费（Turnstile / AI Gateway 免费） | 默认全局 `MAX_DAILY_AI_EVALS=50`、`MAX_DAILY_AI_COPILOT=100`（Paid 可调至 `100` / `200`）；超限自动降级启发式流并提示 BYOK（`x-ai-api-key`） |

- **基础预算目标**：默认 **`$0/月`（Free）** 启动；升级 **Workers Paid `$5/月`** 后加硬封顶免费 AI 预算，总成本目标仍严格可控（无账单失控风险）。
- **边缘反滥用**：生产环境在 `/sign-up`、`/sign-in`、`/submit`、`/api/ai/*` 启用 Cloudflare Turnstile 与 WAF 速率限制规则。
- **5 秒应急熔断开关（环境变量）**：
  - `ENABLE_AI_EVALUATIONS`（关闭后立即全站降级启发式 OpenUI）
  - `ENABLE_BROWSER_RUN`（关闭后仅保留轻量 `fetch` 核验）
  - `ENABLE_SIGNUPS`（防注册洪峰）
  - `MAINTENANCE_READ_ONLY`（紧急只读模式，保留公开案卷与 Kill Log 查询）
  - 配合 Cloudflare Dashboard 账单告警阈值，及时接收异常波动通知。

---

## 6. 留给实现者决定的细节 (Left to the Builder)

- `shadcn/ui` 具体安装的基础组件子集（如 Button、Card、Badge、Tabs、Input、Textarea、Dialog、DropdownMenu、Skeleton、Separator、Table）。
- 本地种子数据的具体文案（至少 6 条逼真案例，覆盖 `VIABLE`、`CHALLENGED`、`DISMISSED` Kill Log、`PRECEDENT`、`FILED`）。
- Tailwind v4 布局栅格与响应式断点细节（须遵循 Judex Labs 色彩令牌与 WCAG AA）。
- Drizzle 迁移文件命名与 `vite.config.ts` 中针对框架路由约定所需的 `@interfere/landmines` 最小局部覆盖。
- CLI 参数解析器选型（如零依赖 `node:util` `parseArgs` 或 `citty`）。

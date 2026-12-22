# Docket 纯社交登录与外部 OIDC 认证设计文档

> **通过主流已验证邮箱社交账号与标准外部 OIDC 替代邮箱 + 密码登录，减少垃圾注册并降低社区参与摩擦。**

- **仓库**：`github.com/judexlabs/docket`（**公开仓库**，`Apache-2.0`）
- **日期**：2026-12-22
- **状态**：待审阅（Draft — Pending Approval）
- **规模**：中型变更（涉及 `apps/web` 认证配置、登录与账号关联界面、安全护栏及测试夹具迁移）

---

## 1. 动机与目标 (Intent & Why)

1. **消除邮箱密码垃圾注册面**：社区立案、举证和创建 Agent API Key 依赖统一根账号限流与信誉体系；彻底关闭邮箱 + 密码自注册可显著降低一次性邮箱批量灌水与撞库风险，并免除自维护邮件验证、找回密码和登录验证码的运维成本。
2. **降低登录摩擦**：用户直接通过已有主流社交账号一键登录，或通过部署方配置的外部 OIDC 单一入口登录。
3. **支持多社交身份关联与开源中立**：自托管实例无需额外部署 SSO 网关即可开箱配置 4 家零成本主流社交平台并支持在同一根账号下关联多平台身份；需要统一身份管理的组织或托管部署也可仅配置标准外部 OIDC，无冗余按钮。

---

## 2. 目标、非目标与红线 (Goals, Non-Goals & Anti-Goals)

### 2.1 目标（Goals）

1. **彻底关闭 `emailAndPassword`**：移除邮箱密码注册/登录 Tab、密码表单及登录 Turnstile 验证流程，登录页收敛为纯 OAuth / OIDC 入口。
2. **原生支持 4 家零成本、返回已验证邮箱的社交 Provider**：
   - 核心主推（`primary`）：`github`（GitHub）、`google`（Google）
   - 扩展可选（`secondary`）：`discord`（Discord）、`huggingface`（Hugging Face）
   - 按成对环境变量 fail-closed 启用，并与现有 `genericOAuth`（标准 OIDC Discovery + PKCE + ID Token 验签）无缝共存。
3. **安全的多账号关联**：
   - `accountLinking: { enabled: true, trustedProviders: [], allowDifferentEmails: true, allowUnlinkingAll: false }`。
   - `databaseHooks.user.create.before` 强制校验 `emailVerified === true` 且邮箱非空。
   - 在 `/settings/keys` 新增「Connected accounts」卡片管理本地已关联社交账号，并禁止解绑最后一个登录方式。
4. **纯 OIDC 部署自动收口**：当部署仅配置 `OIDC_*` 而未配置本地社交密钥时，`/sign-in` 仅呈现单一 SSO 登录按钮；`/settings/keys` 隐藏本地社交绑定列表，改为提示由外部 SSO 管理（若配置了可选 `OIDC_ACCOUNT_URL`，提供安全的账号管理外链）。
5. **保持既有安全与协议路径不变**：统一根账号限流、Agent API Key 作用域、封禁拦截、匿名只读访问、MCP 只读工具以及 `DOCKET_BOOTSTRAP_ADMIN_EMAIL`（要求 `emailVerified === true`）机制完全不变。

### 2.2 非目标（Non-Goals）

- 不支持无法稳定返回已验证邮箱或接入门槛较高的平台：`X (Twitter)`、`Reddit`、`Facebook`、`Cloudflare`、`Apple`。
- 不在公开案卷页、评论区或用户卡片上展示用户绑定的第三方社交账号。
- 不引入邮箱验证码（Magic Link / OTP）或 Passkey 作为替代登录方式。
- 不影响已有 API Key 认证路径与匿名只读访问能力。

### 2.3 红线（Anti-Goals）

- **严禁**把任何社交 Provider 列入 `trustedProviders` 盲信白名单跳过 `emailVerified` 校验。
- **严禁**允许 `emailVerified !== true` 或空邮箱的回调创建新账号，或触发 `DOCKET_BOOTSTRAP_ADMIN_EMAIL` 提权。
- **严禁**在代码中引入任何私有服务硬编码或外部不安全跳转（`OIDC_ACCOUNT_URL` 必须校验为 `https://` 或本地 loopback `http://localhost` / `http://127.0.0.1`）。
- **严禁**允许用户解绑最后一个登录账号导致自我锁死。

---

## 3. 架构方案对比 (Approaches Considered)

1. **方案 A — 开源仓同步支持 4 家已验证邮箱社交 Provider + 通用 OIDC + 账号关联管理（已选定）**
   - 自托管用户按需配置任意 1–4 家社交密钥即可开箱即用；组织/托管部署仅配置 `OIDC_*` 时，界面自动收口为纯 SSO 模式。
   - *取舍*：需在 `apps/web` 内维护一份轻量的 4-Provider 注册表与关联卡片，换取自托管与纯 OIDC 两种部署形态的体验都完整清晰。
2. **方案 B — 仅保留 GitHub + 通用 OIDC（未选）**
   - 改动面略小，但自托管社区用户想要启用 Google / Discord / Hugging Face 时必须自行额外维护外部 OIDC 网关，开箱门槛偏高。

---

## 4. 详细设计 (`apps/web`)

### 4.1 Provider 规范与环境变量 (`apps/web/src/server/env.ts`)

新增 `apps/web/src/lib/social-providers.ts` 集中定义 4 家社交 Provider 的顺序、标签与层级：

| ID | 展示名称 | 层级 | 环境变量（成对非空才启用） | 回调路径 |
| :--- | :--- | :--- | :--- | :--- |
| `github` | `GitHub` | `primary` | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | `/api/auth/callback/github` |
| `google` | `Google` | `primary` | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | `/api/auth/callback/google` |
| `discord` | `Discord` | `secondary` | `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | `/api/auth/callback/discord` |
| `huggingface` | `Hugging Face` | `secondary` | `HUGGINGFACE_CLIENT_ID`, `HUGGINGFACE_CLIENT_SECRET` | `/api/auth/callback/huggingface` |

既有 `OIDC_ISSUER_URL`、`OIDC_CLIENT_ID`、`OIDC_CLIENT_SECRET`、`OIDC_PROVIDER_NAME` 保持不变，新增可选 `OIDC_ACCOUNT_URL`（经 URL 校验器仅允许 `https://` 或本地 loopback `http://localhost` / `http://127.0.0.1`，非法值忽略为 `null`）。

`PublicAuthConfig` 移除 `providers.email` 与 `turnstileSiteKey`，调整为：

```ts
export interface PublicAuthConfig {
  signupsEnabled: boolean;
  socialProviders: Array<{
    id: 'github' | 'google' | 'discord' | 'huggingface';
    label: string;
    tier: 'primary' | 'secondary';
  }>;
  oidc: {
    enabled: true;
    providerId: 'oidc';
    name: string;
    accountUrl: string | null;
  } | null;
}
```

绝不向客户端暴露任何密钥或 Client ID。

### 4.2 Better Auth 配置与安全护栏 (`apps/web/src/lib/auth.ts`)

1. **下线密码与登录 Turnstile 插件**：
   - 设置 `emailAndPassword: { enabled: false }`。
   - 移除登录表单 `captcha`（Turnstile）插件、`apps/web/src/components/auth/turnstile-field.tsx` 及对应测试；反滥用由上游 OAuth 平台风控、D1 限流与边缘 WAF 承担。
2. **动态 `socialProviders`**：
   - 按成对非空环境变量构建上述 4 家 Provider，统一传入 `disableSignUp: !signupsEnabled`。
3. **多账号关联配置**：
   ```ts
   account: {
     accountLinking: {
       enabled: true,
       trustedProviders: [],
       allowDifferentEmails: true,
       allowUnlinkingAll: false,
     },
   }
   ```
   - 同邮箱自动合并仅在第三方与本地账号均为 `emailVerified === true` 时触发。
   - 登录后允许手动关联不同邮箱且已验证的第三方账号（`allowDifferentEmails: true`）；已归属他人的第三方账号会拒绝重复关联。
   - `allowUnlinkingAll: false` 在服务端阻止解绑最后一个登录方式。
4. **`databaseHooks.user.create.before` 强校验**：
   - 检查 `signupsEnabled` 后，新增强制校验 `email.trim().length > 0 && incomingUser.emailVerified === true`，不满足则抛出 `APIError('FORBIDDEN', { message: 'A verified email address from your identity provider is required.' })`。
   - 继续执行 `resolveUniqueHandle` 与 `DOCKET_BOOTSTRAP_ADMIN_EMAIL` 判定（确保未验证邮箱既无法建号也无法触发管理员引导）。
5. **OIDC Discovery 按需加载边界 (`apps/web/src/routes/api/auth/$.ts`)**：
   - 维持 `OIDC_PATH_SEGMENTS` 策略，确保普通会话校验、API Key 鉴权以及 `/list-accounts` / `/unlink-account` 请求不触发多余的 OIDC Discovery。

### 4.3 UI 设计

#### `/sign-in` 呈现形态

- **形态 1 — 纯 OIDC 部署**（0 个本地社交 Provider + 已启用 OIDC）：
  ```text
  +-------------------------------------------------+
  |  Sign in to Docket                              |
  |  Authenticate to file cases, attach exhibits,   |
  |  vote, and manage API keys.                     |
  |                                                 |
  |  [ ! Error alert banner (if ?error=...) ]       |
  |                                                 |
  |  [  Continue with <OIDC_PROVIDER_NAME>       ]  |
  +-------------------------------------------------+
  ```

- **形态 2 — 自托管多社交部署**（已配置 1–4 家本地社交 Provider，可选含 OIDC）：
  ```text
  +-------------------------------------------------+
  |  Sign in to Docket                              |
  |  Authenticate to file cases, attach exhibits,   |
  |  vote, and manage API keys.                     |
  |                                                 |
  |  [ ! Error alert banner (if ?error=...) ]       |
  |                                                 |
  |  [ [GH]  Continue with GitHub                ]  |
  |  [ [G ]  Continue with Google                ]  |
  |  --------------- More providers --------------- |
  |  [ [DC]  Continue with Discord               ]  |
  |  [ [HF]  Continue with Hugging Face          ]  |
  |  (若同时配置了 OIDC，则在底部展示对应 SSO 按钮)  |
  +-------------------------------------------------+
  ```

- **形态 3 — 未配置任何 Provider**（0 家社交 + 无 OIDC）：展示清晰的运维配置提示，避免呈现空白卡片。
- OAuth 登录统一传递 `callbackURL: safeRedirect` 与 `errorCallbackURL: '/sign-in'`，将常见错误查询参数（如 `access_denied`、`signup_disabled`、`account_not_linked`、`unable_to_create_user`）映射为清晰可读的提示文案。

#### `/settings/keys` 新增「Connected accounts」卡片

- **自托管与混合模式（配置了 `>= 1` 家本地社交 Provider，可选同时配置 `OIDC_*`）**：
  - 通过 `authClient.listAccounts()` 加载当前已关联账号（返回 `{ id, providerId, accountId, userId, scopes, createdAt, updatedAt }[]`），过滤掉历史遗留的 `credential` 等非社交条目；若某个已绑定 Provider 暂时未在环境变量中启用，仍将其显示为 `Connected`。
  - *（工程决策 / 建议默认值）* **混合模式下 `oidc` 同等可关联/解绑**：当同时配置了本地社交 Provider 与 `OIDC_*` 时，在列表中一并展示 `oidc` 行（名称取 `OIDC_PROVIDER_NAME`，若配置了 `OIDC_ACCOUNT_URL` 则附安全外链），与 4 家社交 Provider 共用 `linkSocial({ provider: 'oidc', ... })` 与 `unlinkAccount({ accountId: row.id })`。防锁死计数以 `account` 表中全部已关联账号总数为准（与服务端 `/unlink-account` 判定一致）。
  - 点击 `Connect` 调用 `authClient.linkSocial({ provider, callbackURL: '/settings/keys', errorCallbackURL: '/settings/keys' })`。
  - 点击 `Unlink` 调用 `authClient.unlinkAccount({ accountId: row.id })`（传入 Better Auth `account` 表主键 `id`），当已关联账号总数 `<= 1` 时禁用解绑按钮并提示至少保留一个登录方式。
  - *（工程决策 / 建议默认值）* **保留 24 小时新鲜会话守卫**：`better-auth@1.7.31` 的 `POST /api/auth/unlink-account` 默认受 `freshSessionMiddleware` 保护（`session.freshAge` 默认 24 小时，超期返回 `403 SESSION_NOT_FRESH`）。保持默认 `freshAge` 不降级为 `0`；前端遇到 `SESSION_NOT_FRESH` 时提示用户重新登录后再解绑，首版不额外构建重认证回跳流程。
- **纯 OIDC 模式（0 家本地社交 Provider 且启用 OIDC）**：
  - 隐藏本地社交绑定列表，改为提示当前账号与关联身份由 `<OIDC_PROVIDER_NAME>` 统一管理。
  - 若配置了合法的 `OIDC_ACCOUNT_URL`，提供外链按钮（`target="_blank" rel="noopener noreferrer"`）。

### 4.4 本地开发与测试验证策略

- **本地联调**：创建免费的本地 GitHub OAuth App（回调 `http://localhost:3000/api/auth/callback/github`），或接入任意本地测试用 OIDC Provider（如 `https://sso.example.com` / 本地 `http://localhost:...`）。
- **测试夹具迁移**：将现有 8 个依赖 `/api/auth/sign-up/email` 的服务端测试文件（`auth-config.test.ts`、`orpc-cases.test.ts`、`orpc-guards.test.ts`、`rate-limit.test.ts`、`security-regressions.test.ts`、`mcp/handler.test.ts`、`mcp/handler-guards.test.ts`、`ai/http-handler.test.ts`）统一迁移至共用的 `createTestUserWithSession` 辅助函数（调用 Better Auth `internalAdapter.createUser` + `createSession`），并移除废弃的 `turnstile-field.test.tsx`。
- **新增测试覆盖**：
  1. `/api/auth/sign-up/email` 与 `/api/auth/sign-in/email` 返回 `404`。
  2. 4 家社交 Provider 成对环境变量校验、`ENABLE_SIGNUPS=false` 透传以及 `PublicAuthConfig` 零密钥泄露。
  3. `OIDC_ACCOUNT_URL` 协议白名单校验（拒绝 `javascript:` 与非本地 `http://`）。
  4. `emailVerified !== true` 或空邮箱被 `databaseHooks.user.create.before` 拒绝建号，以及 `DOCKET_BOOTSTRAP_ADMIN_EMAIL` 仅在 `emailVerified === true` 时生效。
  5. `accountLinking` 安全规则断言（`trustedProviders` 为空、`allowDifferentEmails: true`、`allowUnlinkingAll: false`），覆盖同邮箱已验证自动合并、未验证拒绝合并、跨邮箱手动关联、最后一个账号防解绑与过期会话解绑返回 `403 SESSION_NOT_FRESH`。
- **根验证命令**：`pnpm check`、`pnpm build`。

---

## 5. 留给实现者决定的细节 (Left to the Builder)

- 4 家平台内联纯 SVG 图标的绘制与布局微调（遵循 Paper Light / Obsidian Dark 色彩令牌与 WCAG AA）。
- 共用测试辅助函数 `createTestUserWithSession` 的放置路径与函数签名。
- 错误查询参数到英文提示文案的具体措辞，以及遵循 `@interfere/landmines` 规则的模块拆分（单文件 `<= 500` 行、单模块 `<= 6` 导出）。

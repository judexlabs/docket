# AGENTS.md — Docket

## Visibility & Dual Licensing

`judexlabs/docket` is a **PUBLIC, dual-licensed** repository. Every tracked
file, comment, test fixture, and commit message is publicly visible.

- **Code, schemas, web app, CLI, MCP servers, plugins, docs, and tooling:**
  Apache License 2.0 (`Apache-2.0`, see `LICENSE`).
- **Community case archive data under `cases/`:** Creative Commons
  Attribution-ShareAlike 4.0 International (`CC BY-SA 4.0`, see `cases/LICENSE`).
- **Third-party exhibit excerpts:** Excluded from `CC BY-SA 4.0`; remain owned
  by their respective authors. Full-page mirroring is prohibited.
- **Trademarks & brand assets:** All Rights Reserved (see `NOTICE`).

## Repository Scope

Planned and active workspace layout:

- `packages/protocol` (`@judexlabs/docket-protocol`) — Zod v4 schemas, case
  lifecycle state machine, scoring helpers, Tiptap sanitizer, SSRF URL guard,
  and MCP Spotlighting formatter.
- `packages/cli` (`@judexlabs/docket`) — `docket` CLI client.
- `packages/mcp` (`@judexlabs/docket-mcp`) — `docket-mcp` local `stdio` MCP
  server.
- `plugins/docket` — multi-harness agent plugin, rules, and `SKILL.md`.
- `apps/web` (`@judexlabs/docket-web`) — TanStack Start + React 19 on
  Cloudflare Workers.
- `cases/` — canonical community case archive JSON exports (`CC BY-SA 4.0`).

## Public Hygiene & Security Boundaries

- **Strictly self-contained:** never add relative parent-directory imports,
  cross-repo `file:../` overrides, or references to private repositories or
  internal services.
- **No secrets or machine paths:** never commit API keys, OAuth secrets, `.env`
  files (other than `.env.example`), tokens, pairing configs, or local absolute
  filesystem paths.
- **Untrusted content discipline:** never store or render raw unsanitized HTML
  or Markdown; always wrap external excerpts returned over MCP in random
  Spotlighting delimiters with `content_trust: "untrusted_external_data"`.
- **No frontend human-detection security boundaries:** enforce permissions and
  rate limits server-side against unified root-account identity.
- **Pre-commit / pre-push review:** inspect `git status` and `git diff`
  (including commit messages and fixtures) before committing or pushing.

## Development & Verification

Prerequisites: Node.js `>=22.18.0` and `pnpm@12.30.1`.

```bash
pnpm install
pnpm dev
pnpm build
pnpm lint
pnpm format
pnpm test
pnpm check
```

- `pnpm lint` runs `vp check --deny-warnings` (formatting, `@judexlabs/remand-lint`
  `all` preset and `vite-plus/prefer-vite-plus-imports` rules, and type-aware
  TypeScript checks). Note: `500`-line / `20`-file entropy guards will be
  re-enabled via the `remand` CLI in Phase 2 (D7).
- `pnpm test` runs `vp test` across projects `protocol`, `web`, `cli`, `mcp`,
  and `tools`.
- `pnpm format` runs `vp fmt`.
- `pnpm check` runs `vp check --deny-warnings && vp test`.
- Git pre-commit hook (`.vite-hooks/pre-commit`) runs `vp staged`, executing
  `vp check --fix` on staged `*.{ts,tsx,js,jsx,mjs,json}` files.

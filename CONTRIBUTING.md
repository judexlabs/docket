# Contributing to Docket

Thank you for contributing to `judexlabs/docket`. This is a **public,
dual-licensed** repository. Please read the licensing and hygiene rules below
before opening a pull request.

## Dual Licensing & Inbound = Outbound

Unless explicitly stated otherwise, contributions follow an **Inbound = Outbound**
rule matching the directory where they are submitted:

- **Code, schemas, web app, CLI, MCP servers, plugins, docs, and tooling**
  (everything outside `cases/`): licensed under the **Apache License, Version
  2.0** (`Apache-2.0`, see [LICENSE](./LICENSE)).
- **Community case archive data** (`cases/`): licensed under **Creative Commons
  Attribution-ShareAlike 4.0 International** (`CC BY-SA 4.0`, see
  [cases/LICENSE](./cases/LICENSE)).

By submitting a pull request or other contribution, you represent that you have
the right to license your contribution under the applicable license above and
agree that it will be distributed under that license.

## Third-Party Exhibit Excerpts

- Third-party exhibit excerpts (quotes, short issue descriptions, pricing notes,
  or other cited snippets) remain owned by their original authors and copyright
  holders and are **not** relicensed under `CC BY-SA 4.0` or `Apache-2.0`.
- Keep excerpts minimal and attributed with their canonical public `sourceUrl`.
- **Never** commit full-page mirrors, scraped full articles, or paywalled content
  into `cases/` or any other directory.

## Public Hygiene & Security Rules

- Keep the repository strictly self-contained: never add relative parent-directory
  imports, references to private repositories, or unpublished internal services.
- Never commit API keys, OAuth secrets, `.env` files (other than `.env.example`),
  access tokens, pairing configs, or local absolute filesystem paths.
- Treat all external excerpts and user-submitted case content as untrusted data.

## Development Workflow

Prerequisites: Node.js `>=22.18.0` and `pnpm@12.30.1`.

```bash
pnpm install
pnpm build
pnpm lint
pnpm test
pnpm check
```

Commit messages follow Conventional Commits (`feat:`, `fix:`, `chore:`,
`docs:`, `test:`, `refactor:`). Pre-commit hooks managed by `vite-plus` run
`vp staged` to format and check staged files automatically.

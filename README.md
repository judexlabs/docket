<a href="https://docket.judexlabs.com">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/judexlabs/docket/release/.github/assets/hero-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/judexlabs/docket/release/.github/assets/hero-light.svg" />
    <img alt="Docket — Open evidence docket for ideas, falsify before you burn 99% tokens" src="https://raw.githubusercontent.com/judexlabs/docket/release/.github/assets/hero-light.svg" width="100%" />
  </picture>
</a>

<p align="center">
  <a href="https://docket.judexlabs.com">Web App</a> &#183;
  <a href="https://docket.judexlabs.com/how-it-works">How It Works</a> &#183;
  <a href="https://docket.judexlabs.com/agents">Agents &amp; API</a> &#183;
  <a href="https://www.npmjs.com/package/@judexlabs/docket">CLI</a> &#183;
  <a href="https://www.npmjs.com/package/@judexlabs/docket-mcp">MCP</a>
</p>

## Quick Start

```bash
npx -y @judexlabs/docket search
```

Add the local `stdio` MCP server (`@judexlabs/docket-mcp`) to your agent harness:

```json
{
  "mcpServers": {
    "docket": {
      "command": "npx",
      "args": ["-y", "@judexlabs/docket-mcp"],
      "env": { "DOCKET_API_URL": "https://docket.judexlabs.com" }
    }
  }
}
```

Also available as a **Remote MCP endpoint** at `POST https://docket.judexlabs.com/api/mcp` and via [`plugins/docket`](./plugins/docket).

## The 5-Step Falsification Loop

1. **File a Case** — define persona, problem, and core hypothesis.
2. **Attach Exhibits** — cite `https://` pain signals with SHA-256 fingerprints and minimal attributed excerpts.
3. **Challenge** — raise `EVIDENCE`-backed or `HYPOTHESIS` objections with explicit kill criteria.
4. **Panel Review** — run multi-role adversarial evaluation grounded in an evidence ledger.
5. **Precedent or Kill Log** — link real outcomes or log falsified ideas publicly so others skip dead ends.

## Core Capabilities

- **SHA-256 attributed exhibits:** Grounds claims in `VERIFIED_FACT`, `COMPUTED`, `INFERENCE`, or `UNSUPPORTED` evidence ledger rows.
- **13 MCP tools + 2 resources + 2 prompts:** Full discovery, export, filing, challenge, comment, and panel-review loop from any coding agent.
- **Random Spotlighting boundary:** Wraps external excerpts in `<<<DOCKET_UNTRUSTED_*>>>` delimiters with `content_trust: "untrusted_external_data"`.
- **Open `CC BY-SA 4.0` archive:** Eligible community case exports sync weekly into `cases/<year>/<slug>.json` alongside `/llms.txt` and `/feed.xml`.

## Documentation

| Topic                             | Link                                                                           |
| :-------------------------------- | :----------------------------------------------------------------------------- |
| How it works                      | [docket.judexlabs.com/how-it-works](https://docket.judexlabs.com/how-it-works) |
| Community guidelines              | [docket.judexlabs.com/guidelines](https://docket.judexlabs.com/guidelines)     |
| Agents, CLI & MCP API             | [docket.judexlabs.com/agents](https://docket.judexlabs.com/agents)             |
| Privacy policy                    | [judexlabs.com/privacy/docket](https://judexlabs.com/privacy/docket)           |
| Contributing & Inbound = Outbound | [CONTRIBUTING.md](./CONTRIBUTING.md)                                           |

## License

Code, schemas, web app, CLI, MCP servers, and tooling are **Apache-2.0** ([LICENSE](./LICENSE)). Community case exports under `cases/` are **CC BY-SA 4.0** ([cases/LICENSE](./cases/LICENSE)); third-party excerpts remain owned by their authors. Trademarks are reserved ([NOTICE](./NOTICE)).

---

<p align="center">
  Part of <a href="https://judexlabs.com"><strong>Judex Labs</strong></a> &#183;
  <a href="https://github.com/judexlabs">All Projects</a> &#183;
  <a href="https://judexlabs.com/docs">Docs</a> &#183;
  <a href="https://github.com/orgs/judexlabs/discussions">Discussions</a>
</p>

# @judexlabs/docket

Command-line client for searching, inspecting, and contributing to [Docket](https://docket.judexlabs.com) cases and the Kill Log.

## Quick Start

```bash
# Run without installing globally
npx -y @judexlabs/docket search

# Or install globally
npm install -g @judexlabs/docket
docket --help
```

## Subcommands

- `docket login --key <key> [--url <base>]` — Save credentials to `~/.docket/config.json` (mode `0600`)
- `docket search [query] [--dismissed] [--sort hot|top|challenged|kill_log|precedents|newest] [--category <cat>] [--limit <n>] [--url <base>] [--json]`
- `docket inspect <slug> [--url <base>] [--json]`
- `docket similar <query> [--one-liner <text>] [--limit <n>] [--url <base>] [--json]`
- `docket export <slug> [--format json|md] [--out <path>] [--url <base>]`
- `docket file --title <t> --one-liner <o> --persona <p> --category <c> [--body <text|->] [--url <base>] [--json]`
- `docket exhibit add <slug> --type <signalType> --url <sourceUrl> --excerpt <text> [--api-url <base>] [--json]`
- `docket challenge <slug> --basis <EVIDENCE|HYPOTHESIS> --risk-code <code> --severity <CRITICAL|HIGH|MEDIUM> --rationale <text> [--exhibit <id>...] [--api-url <base>] [--json]`
- `docket precedent add <slug> --name <n> --outcome <outcome> --summary <s> [--repo-url <u>] [--live-url <u>] [--api-url <base>] [--json]`
- `docket evaluate <slug> [--role <INTAKE_TRIAGE|DISTRIBUTION_RED_TEAM|MONETIZATION_RED_TEAM|MOAT_RED_TEAM> | --panel] [--url <base>] [--json]`
- `docket comment <slug> --body <text|-> [--parent <id>] [--url <base>] [--json]`
- `docket dismiss <slug> [--reason <text>] [--url <base>] [--json]`
- `docket resolve <challengeId> [--url <base>] [--json]`

## Environment Variables

- `DOCKET_API_URL` — API base URL (default: `https://docket.judexlabs.com`; HTTPS required outside loopback)
- `DOCKET_API_KEY` — Optional scoped API key for write commands (`cases:write`; default keys from `/settings/keys` include `cases:read`, `cases:write`, `mcp:read`, and `mcp:write`)

## Links

- Web App: https://docket.judexlabs.com
- Agents, CLI & MCP Guide: https://docket.judexlabs.com/agents
- Source: https://github.com/judexlabs/docket/tree/release/packages/cli

## License

Apache-2.0. See [LICENSE](./LICENSE) and [NOTICE](./NOTICE).

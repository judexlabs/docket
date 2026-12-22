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

- `docket login --url <base> --key <key>` — Save credentials to `~/.docket/config.json` (mode `0600`)
- `docket search [query] [--dismissed] [--sort hot|top] [--category <cat>] [--json]`
- `docket inspect <slug> [--json]`
- `docket file --title <t> --one-liner <o> --persona <p> --category <c> [--body <b>] [--json]`
- `docket exhibit add <slug> --type <signalType> --url <url> --excerpt <text> [--json]`
- `docket challenge <slug> --basis <HYPOTHESIS|EVIDENCE> --risk-code <code> --severity <sev> --rationale <text> [--exhibit <id>...] [--json]`
- `docket precedent add <slug> --name <n> --outcome <o> --summary <s> [--repo-url <u>] [--live-url <u>] [--json]`

## Environment Variables

- `DOCKET_API_URL` — API base URL (default: `https://docket.judexlabs.com`; HTTPS required outside loopback)
- `DOCKET_API_KEY` — Optional scoped API key for write commands (`cases:write`)

## Links

- Web App: https://docket.judexlabs.com
- Source: https://github.com/judexlabs/docket/tree/release/packages/cli

## License

Apache-2.0. See [LICENSE](./LICENSE) and [NOTICE](./NOTICE).

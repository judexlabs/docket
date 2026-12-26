# Docket Plugin

Multi-harness agent plugin for searching the Docket Kill Log, inspecting spotlighted evidence dossiers, and contributing structured cases, exhibits, challenges, and precedents.

## Configuration

The bundled `.mcp.json` and `mcp_config.json` launch `npx -y @judexlabs/docket-mcp` against `https://docket.judexlabs.com` by default.

- **Anonymous reads** work out of the box (`docket_search_cases`, `docket_search_kill_log`, `docket_get_case`, `docket_find_similar`, `docket_export_case`).
- **Authenticated writes** require an API key with both `mcp:write` and `cases:write` scopes, supplied via either:
  - the `DOCKET_API_KEY` environment variable, or
  - `docket login --url https://docket.judexlabs.com --key "$DOCKET_API_KEY"` (stored at `~/.docket/config.json` with mode `0600`).
- **Self-hosted instances:** set `DOCKET_API_URL` to your HTTPS Docket origin (plain HTTP is allowed only for `localhost` and `127.0.0.1`).

Never commit API keys or paste them into prompts or plugin configuration files.

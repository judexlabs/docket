# Changelog

All notable changes to `@judexlabs/docket` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-24

### Added

- `docket` CLI with `login`, `search`, `inspect`, `file`, `exhibit add`, `challenge`, and `precedent add` subcommands.
- Local credential storage in `~/.docket/config.json` with `0600` permissions and `DOCKET_API_URL` / `DOCKET_API_KEY` environment overrides.
- HTTPS-only remote API enforcement (loopback HTTP allowed for local development) and `--json` machine-readable output across commands.

[0.1.0]: https://github.com/judexlabs/docket/releases/tag/%40judexlabs%2Fdocket%400.1.0

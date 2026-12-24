# Changelog

All notable changes to `@judexlabs/docket-mcp` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-24

### Added

- Local `stdio` MCP server (`docket-mcp`) exposing anonymous read tools (`docket_search_cases`, `docket_search_kill_log`, `docket_get_case`) and scoped write tools (`docket_file_case`, `docket_add_exhibit`, `docket_add_challenge`, `docket_add_precedent`).
- Random `<<<DOCKET_UNTRUSTED_<16-hex>>>>` Spotlighting wrappers with `content_trust: "untrusted_external_data"` for all external case, exhibit, challenge, evaluation, precedent, and comment payloads.
- Multi-harness Docket plugin manifests and skill definitions aligned with `@judexlabs/docket-mcp`.

[0.1.0]: https://github.com/judexlabs/docket/releases/tag/%40judexlabs%2Fdocket-mcp%400.1.0

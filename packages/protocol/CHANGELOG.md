# Changelog

All notable changes to `@judexlabs/docket-protocol` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-24

### Added

- Zod v4 schemas for cases, exhibits, challenges, evaluations, precedents, API keys, and community archive exports.
- Case lifecycle state machine (`DRAFT`, `OPEN`, `UNDER_CHALLENGE`, `PRECEDENT`, `VIABLE`, `DISMISSED`) with anti-self-promotion guards.
- Four-dimensional scoring (`evidenceStrength`, `marketSignal`, `executionMoat`, `survivalRisk`) and heat calculation helpers.
- Tiptap JSON AST sanitizer (`sanitizeTiptapDoc`), SSRF-safe exhibit URL guard (`validateExhibitUrl`), and MCP Spotlighting wrapper (`wrapUntrustedExternalData`).

[0.1.0]: https://github.com/judexlabs/docket/releases/tag/%40judexlabs%2Fdocket-protocol%400.1.0

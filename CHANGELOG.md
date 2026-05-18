# Changelog

All notable changes to `@maison/sdk` are documented here. Format inspired by
[Keep a Changelog](https://keepachangelog.com/). The project adheres to
[Semver](https://semver.org/).

## [Unreleased]

## [0.1.0] - 2026-05-18

### Added
- `createMaisonClient({ baseUrl, tenant })` — single entry point.
- `client.concierge.chat({ visitorId, content, sessionId?, page? })` — talks to
  `POST /api/concierge/chat` on `maison-core`.
- `MaisonError` hierarchy: `MaisonNetworkError`, `MaisonTimeoutError`,
  `MaisonApiError`, `MaisonValidationError`, `MaisonForbiddenError`,
  `MaisonNotFoundError`.
- `HttpClient` with automatic retries (network errors, 5xx, 429), exponential
  backoff, configurable timeout.
- `X-Maison-Tenant` header automatically attached on every request.
- 42 tests, 97 %+ coverage on functions, 99 %+ coverage on lines.

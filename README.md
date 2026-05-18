# `@maison/sdk`

Official TypeScript SDK for the **Maison white-label platform**.
Talks to a `maison-core` backend on behalf of a tenant.

```ts
import { createMaisonClient } from "@maison/sdk";

const client = createMaisonClient({
  baseUrl: "https://api.maison-core.157.180.43.90.sslip.io",
  tenant: { slug: "fwurtz" },
});

const reply = await client.concierge.chat({
  visitorId: "uuid-from-localstorage",
  content: "Bonjour, je m'intéresse à vos services",
  page: "/",
});

console.log(reply.reply);          // "Bonjour ✦ comment puis-je vous aider ?"
console.log(reply.metadata.model); // "openai/gpt-oss-120b"
```

## Why this SDK exists

Each frontend client of the Maison platform (`client-fwurtz`, `client-villa-medicis`, …) is
**100 % custom UI** but consumes the same backend. The SDK is **the only place where business
logic lives on the client side** — frontends should never reimplement an HTTP call or a
validation rule.

Discipline rule (non-negotiable):

> If you find yourself writing a `fetch("...maison-core...")` in a client repo,
> stop. That code belongs in `@maison/sdk`.

## Install

```bash
bun add @maison/sdk          # Bun
npm install @maison/sdk      # npm
pnpm add @maison/sdk         # pnpm
```

The SDK is **framework-agnostic** (no React/Astro/Vue dependency). Plug it into Astro
endpoints, React components, Vue composables, or plain Node/Bun scripts.

## API surface

### `createMaisonClient(options)`

Single entry point. Returns a `MaisonClient` with one sub-client per feature.

```ts
interface MaisonClientOptions {
  baseUrl: string;                                        // required
  tenant: { slug: string };                               // required
  timeoutMs?: number;                                     // default 20_000
  retries?: number;                                       // default 2
  fetch?: FetchLike;                                      // for tests / custom runtimes
  onRetry?: (info: { attempt; error }) => void;           // observability hook
  headers?: Record<string, string>;                       // extra default headers
}

interface MaisonClient {
  concierge: ConciergeClient;
  // [future: catalog, billing, auth, …]
}
```

### `client.concierge.chat(request)`

Send a visitor message to the AI concierge.

```ts
interface ConciergeChatRequest {
  visitorId: string;     // ≤ 128 chars, non-empty
  content: string;       // ≤ 2000 chars, non-empty
  sessionId?: string;    // omit on first message, reuse on follow-ups
  page?: string;         // ≤ 2048 chars
}

interface ConciergeChatReply {
  sessionId: string;
  reply: string;
  metadata: {
    provider?: string;       // e.g. "groq"
    model?: string;          // e.g. "openai/gpt-oss-120b"
    latencyMs?: number;
    fallback?: boolean;      // true if the LLM was unavailable and a static reply was sent
    tokenUsage?: { prompt: number; completion: number };
  };
}
```

## Errors

Every failure is a typed `MaisonError` subclass. **One `try/catch` at the boundary**,
exhaustive `instanceof` checks inside:

```ts
import {
  isMaisonError,
  MaisonValidationError,   // 400
  MaisonForbiddenError,    // 403 (tenant inactive, etc.)
  MaisonNotFoundError,     // 404 (tenant or session not found)
  MaisonTimeoutError,      // request exceeded timeoutMs
  MaisonNetworkError,      // request never reached server
  MaisonApiError,          // catch-all for non-2xx
} from "@maison/sdk";

try {
  await client.concierge.chat({ visitorId, content });
} catch (err) {
  if (err instanceof MaisonValidationError) showFormError(err.body);
  else if (err instanceof MaisonNetworkError) showOfflineBanner();
  else if (isMaisonError(err)) reportToSentry(err);
  else throw err; // never silently swallow
}
```

The SDK **retries automatically** on transient failures (network errors, 5xx, 429) with
exponential backoff. 4xx errors are surfaced immediately.

## Architecture

```
src/
├── index.ts                       — public entry: createMaisonClient + re-exports
├── core/                          — framework-agnostic primitives
│   ├── http-client.ts             — fetch wrapper, retries, timeouts, error mapping
│   ├── http-client.test.ts
│   ├── errors.ts                  — MaisonError hierarchy
│   ├── errors.test.ts
│   └── index.ts                   — public re-exports
└── features/                      — one folder per feature
    └── concierge/
        ├── client.ts              — createConciergeClient + input validation
        ├── client.test.ts
        ├── types.ts               — public types
        └── index.ts               — public re-exports
```

See [docs/adr/0001-sdk-design.md](./docs/adr/0001-sdk-design.md) for the design rationale.

## Development

```bash
bun install
bun test                  # 42+ tests
bun run test:coverage     # text + lcov report in ./coverage
bun run check             # typecheck + lint + tests (CI gate)
```

**Quality bar**: `bun run check` must be green on every commit. Coverage target ≥ 95 %.

## Versioning & propagation

Strict **semver**. Renovate (self-hosted) opens an auto-mergeable MR on every
`client-*` repo each time we publish:
- `patch` / `minor` → auto-merged after CI passes
- `major` → manual review (breaking change documented in CHANGELOG.md)

## License

UNLICENSED — proprietary, all rights reserved.

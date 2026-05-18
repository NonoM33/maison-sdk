import { HttpClient } from "./core/http-client.ts";
import type { FetchLike } from "./core/http-client.ts";
import { createConciergeClient } from "./features/concierge/client.ts";
import type { ConciergeClient } from "./features/concierge/client.ts";

export type {
  FetchLike,
  HttpClientOptions,
  HttpMethod,
  RequestOptions,
} from "./core/http-client.ts";
export {
  isMaisonError,
  MaisonApiError,
  MaisonError,
  MaisonForbiddenError,
  MaisonNetworkError,
  MaisonNotFoundError,
  MaisonTimeoutError,
  MaisonValidationError,
} from "./core/errors.ts";
export type {
  ConciergeChatMetadata,
  ConciergeChatReply,
  ConciergeChatRequest,
  ConciergeClient,
  ConciergeMessageRole,
} from "./features/concierge/index.ts";

/**
 * Identifies which tenant the SDK is talking on behalf of.
 *
 * The backend resolves the tenant in this order:
 *   1. `X-Maison-Tenant` header (always set by the SDK, value = `tenant.slug`)
 *   2. `Host` header (subdomain extraction, fallback)
 *
 * Pass `tenant.slug` here; the SDK takes care of the header wiring.
 */
export interface MaisonTenantContext {
  readonly slug: string;
}

export interface MaisonClientOptions {
  /** Absolute base URL of the Maison API. */
  readonly baseUrl: string;
  /** Tenant context — required so the backend knows which client we're talking for. */
  readonly tenant: MaisonTenantContext;
  /** Per-request hard timeout, in ms. Defaults to 20_000. */
  readonly timeoutMs?: number;
  /** Number of transient-error retries. Defaults to 2. */
  readonly retries?: number;
  /** Custom `fetch` (for tests / runtimes without global fetch). */
  readonly fetch?: FetchLike;
  /** Callback fired before each retry attempt. */
  readonly onRetry?: (info: { attempt: number; error: unknown }) => void;
  /** Extra headers (auth tokens, locale, etc.). */
  readonly headers?: Readonly<Record<string, string>>;
}

export interface MaisonClient {
  readonly concierge: ConciergeClient;
}

/**
 * Create a typed Maison client.
 *
 * @example
 * ```ts
 * const client = createMaisonClient({
 *   baseUrl: "https://api.maison-core.157.180.43.90.sslip.io",
 *   tenant: { slug: "fwurtz" },
 * });
 *
 * const reply = await client.concierge.chat({
 *   visitorId: "uuid-from-localstorage",
 *   content: "Bonjour",
 *   page: "/",
 * });
 * ```
 */
export function createMaisonClient(options: MaisonClientOptions): MaisonClient {
  const http = new HttpClient({
    baseUrl: options.baseUrl,
    defaultHeaders: {
      "X-Maison-Tenant": options.tenant.slug,
      ...options.headers,
    },
    ...(options.timeoutMs !== undefined && { timeoutMs: options.timeoutMs }),
    ...(options.retries !== undefined && { retries: options.retries }),
    ...(options.fetch !== undefined && { fetch: options.fetch }),
    ...(options.onRetry !== undefined && { onRetry: options.onRetry }),
  });

  return {
    concierge: createConciergeClient(http),
  };
}

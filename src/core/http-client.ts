import {
  MaisonApiError,
  MaisonForbiddenError,
  MaisonNetworkError,
  MaisonNotFoundError,
  MaisonTimeoutError,
  MaisonValidationError,
} from "./errors.ts";

export type HttpMethod = "GET" | "POST" | "PATCH" | "DELETE";

/**
 * Minimal fetch signature accepted by the SDK — compatible with the global
 * `fetch`, `node-fetch`, undici, msw, and trivial test doubles. We don't
 * require the runtime-specific extras (`preconnect`, etc.).
 */
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface HttpClientOptions {
  /** Absolute base URL of the Maison API, e.g. `https://api.maison-core.157.180.43.90.sslip.io`. */
  readonly baseUrl: string;
  /** Headers attached to every request (will be overridden by per-request headers). */
  readonly defaultHeaders?: Readonly<Record<string, string>>;
  /** Maximum time the SDK waits for a single attempt. Defaults to 20_000 ms. */
  readonly timeoutMs?: number;
  /** Number of retries on transient failures (network errors, 5xx, 429). Defaults to 2. */
  readonly retries?: number;
  /** Base delay before the first retry. Doubles each attempt. Defaults to 200 ms. */
  readonly retryDelayMs?: number;
  /** Custom `fetch` implementation (used by tests). Defaults to the global `fetch`. */
  readonly fetch?: FetchLike;
  /** Custom delay function (used by tests to skip real waits). */
  readonly sleep?: (ms: number) => Promise<void>;
  /** Notified before each retry attempt. */
  readonly onRetry?: (info: { attempt: number; error: unknown }) => void;
}

export interface RequestOptions {
  readonly method?: HttpMethod;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: unknown;
  readonly signal?: AbortSignal;
}

const DEFAULT_TIMEOUT_MS = 20_000;
const DEFAULT_RETRIES = 2;
const DEFAULT_RETRY_DELAY_MS = 200;

export class HttpClient {
  private readonly baseUrl: string;
  private readonly defaultHeaders: Readonly<Record<string, string>>;
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly retryDelayMs: number;
  private readonly fetchImpl: FetchLike;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly onRetry: (info: { attempt: number; error: unknown }) => void;

  constructor(options: HttpClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.defaultHeaders = options.defaultHeaders ?? {};
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.retries = options.retries ?? DEFAULT_RETRIES;
    this.retryDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
    this.fetchImpl = options.fetch ?? fetch;
    this.sleep = options.sleep ?? defaultSleep;
    this.onRetry = options.onRetry ?? (() => undefined);
  }

  async request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const url = this.buildUrl(path);
    const headers = this.buildHeaders(options);
    const init = this.buildRequestInit(options, headers);

    let lastError: unknown;
    for (let attempt = 0; attempt <= this.retries; attempt += 1) {
      if (attempt > 0) {
        this.onRetry({ attempt, error: lastError });
        await this.sleep(this.retryDelayMs * 2 ** (attempt - 1));
      }
      try {
        return await this.performRequest<T>(url, init, options.signal);
      } catch (error) {
        lastError = error;
        if (!this.isRetryable(error)) {
          throw error;
        }
      }
    }
    throw lastError as Error;
  }

  private buildUrl(path: string): string {
    if (path.startsWith("http://") || path.startsWith("https://")) {
      return path;
    }
    const normalized = path.startsWith("/") ? path : `/${path}`;
    return `${this.baseUrl}${normalized}`;
  }

  private buildHeaders(options: RequestOptions): Headers {
    const headers = new Headers();
    for (const [k, v] of Object.entries(this.defaultHeaders)) {
      headers.set(k, v);
    }
    if (options.headers) {
      for (const [k, v] of Object.entries(options.headers)) {
        headers.set(k, v);
      }
    }
    if (options.body !== undefined && !headers.has("content-type")) {
      headers.set("content-type", "application/json");
    }
    return headers;
  }

  private buildRequestInit(options: RequestOptions, headers: Headers): RequestInit {
    const init: RequestInit = {
      method: options.method ?? "GET",
      headers,
    };
    if (options.body !== undefined) {
      init.body = typeof options.body === "string" ? options.body : JSON.stringify(options.body);
    }
    return init;
  }

  private async performRequest<T>(
    url: string,
    init: RequestInit,
    externalSignal?: AbortSignal,
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    externalSignal?.addEventListener("abort", () => controller.abort(), { once: true });

    let response: Response;
    try {
      response = await this.fetchImpl(url, { ...init, signal: controller.signal });
    } catch (error) {
      if (controller.signal.aborted) {
        throw new MaisonTimeoutError(this.timeoutMs);
      }
      throw new MaisonNetworkError("Request failed before reaching the server", { cause: error });
    } finally {
      clearTimeout(timer);
    }

    return this.parseResponse<T>(response);
  }

  private async parseResponse<T>(response: Response): Promise<T> {
    const body = await this.readBody(response);
    if (response.ok) {
      return body as T;
    }
    const message = this.extractMessage(body) ?? `Request failed with status ${response.status}`;
    throw this.mapStatusToError(response.status, message, body);
  }

  private async readBody(response: Response): Promise<unknown> {
    const contentType = response.headers.get("content-type") ?? "";
    if (contentType.includes("application/json")) {
      try {
        return await response.json();
      } catch {
        return null;
      }
    }
    const text = await response.text();
    return text.length > 0 ? text : null;
  }

  private extractMessage(body: unknown): string | null {
    if (
      body !== null &&
      typeof body === "object" &&
      "error" in body &&
      typeof (body as { error: unknown }).error === "string"
    ) {
      return (body as { error: string }).error;
    }
    if (
      body !== null &&
      typeof body === "object" &&
      "message" in body &&
      typeof (body as { message: unknown }).message === "string"
    ) {
      return (body as { message: string }).message;
    }
    return null;
  }

  private mapStatusToError(status: number, message: string, body: unknown): MaisonApiError {
    if (status === 400) return new MaisonValidationError(message, body);
    if (status === 403) return new MaisonForbiddenError(message, body);
    if (status === 404) return new MaisonNotFoundError(message, body);
    return new MaisonApiError(message, status, body);
  }

  private isRetryable(error: unknown): boolean {
    if (error instanceof MaisonNetworkError) return true;
    if (error instanceof MaisonApiError) {
      return error.status >= 500 || error.status === 429;
    }
    return false;
  }
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

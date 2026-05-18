import { describe, expect, it } from "bun:test";
import {
  MaisonApiError,
  MaisonForbiddenError,
  MaisonNetworkError,
  MaisonNotFoundError,
  MaisonTimeoutError,
  MaisonValidationError,
} from "./errors.ts";
import { type FetchLike, HttpClient } from "./http-client.ts";

interface FakeCall {
  readonly url: string;
  readonly init: RequestInit;
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function textResponse(text: string, status = 200): Response {
  return new Response(text, { status, headers: { "content-type": "text/plain" } });
}

function buildFakeFetch(responses: Array<Response | Error>): {
  fetch: FetchLike;
  calls: FakeCall[];
} {
  const calls: FakeCall[] = [];
  let index = 0;
  const fakeFetch: FetchLike = (input, init) => {
    calls.push({ url: input, init: init ?? {} });
    const next = responses[index++];
    if (!next) {
      return Promise.reject(new Error(`No fake response queued for call #${calls.length}`));
    }
    if (next instanceof Error) {
      return Promise.reject(next);
    }
    return Promise.resolve(next);
  };
  return { fetch: fakeFetch, calls };
}

const NOOP_SLEEP = (_ms: number): Promise<void> => Promise.resolve();

describe("HttpClient — happy path", () => {
  it("GETs the path and parses JSON", async () => {
    const { fetch, calls } = buildFakeFetch([jsonResponse({ status: "ok" })]);
    const client = new HttpClient({
      baseUrl: "https://api.example.com",
      fetch,
      sleep: NOOP_SLEEP,
    });

    const body = await client.request<{ status: string }>("/health");

    expect(body).toEqual({ status: "ok" });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://api.example.com/health");
    expect(calls[0]?.init.method).toBe("GET");
  });

  it("normalizes trailing slashes in baseUrl and missing leading slash in path", async () => {
    const { fetch, calls } = buildFakeFetch([jsonResponse({})]);
    const client = new HttpClient({
      baseUrl: "https://api.example.com///",
      fetch,
      sleep: NOOP_SLEEP,
    });
    await client.request("api/x");
    expect(calls[0]?.url).toBe("https://api.example.com/api/x");
  });

  it("POSTs with a JSON body and adds content-type automatically", async () => {
    const { fetch, calls } = buildFakeFetch([jsonResponse({ ok: true })]);
    const client = new HttpClient({
      baseUrl: "https://api.example.com",
      fetch,
      sleep: NOOP_SLEEP,
    });

    await client.request("/echo", { method: "POST", body: { hello: "world" } });

    const init = calls[0]?.init;
    expect(init?.method).toBe("POST");
    expect(init?.body).toBe(JSON.stringify({ hello: "world" }));
    const headers = init?.headers as Headers;
    expect(headers.get("content-type")).toBe("application/json");
  });

  it("includes defaultHeaders and lets per-request headers override", async () => {
    const { fetch, calls } = buildFakeFetch([jsonResponse({})]);
    const client = new HttpClient({
      baseUrl: "https://api.example.com",
      defaultHeaders: { Authorization: "Bearer xxx", "X-Tenant": "fwurtz" },
      fetch,
      sleep: NOOP_SLEEP,
    });
    await client.request("/x", { headers: { "X-Tenant": "override" } });
    const headers = calls[0]?.init.headers as Headers;
    expect(headers.get("authorization")).toBe("Bearer xxx");
    expect(headers.get("x-tenant")).toBe("override");
  });

  it("returns the body as text fallback when content-type is not JSON", async () => {
    const { fetch } = buildFakeFetch([textResponse("plain text")]);
    const client = new HttpClient({
      baseUrl: "https://api.example.com",
      fetch,
      sleep: NOOP_SLEEP,
    });
    const body = await client.request<string>("/raw");
    expect(body).toBe("plain text");
  });
});

describe("HttpClient — error mapping", () => {
  it("maps 400 to MaisonValidationError with parsed body", async () => {
    const { fetch } = buildFakeFetch([jsonResponse({ error: "invalid_payload", issues: [] }, 400)]);
    const client = new HttpClient({
      baseUrl: "https://api.example.com",
      fetch,
      sleep: NOOP_SLEEP,
      retries: 0,
    });

    await expect(client.request("/x")).rejects.toBeInstanceOf(MaisonValidationError);
  });

  it("maps 403 to MaisonForbiddenError", async () => {
    const { fetch } = buildFakeFetch([jsonResponse({ error: "tenant_inactive" }, 403)]);
    const client = new HttpClient({
      baseUrl: "https://api.example.com",
      fetch,
      sleep: NOOP_SLEEP,
      retries: 0,
    });
    await expect(client.request("/x")).rejects.toBeInstanceOf(MaisonForbiddenError);
  });

  it("maps 404 to MaisonNotFoundError", async () => {
    const { fetch } = buildFakeFetch([jsonResponse({ error: "tenant_not_found" }, 404)]);
    const client = new HttpClient({
      baseUrl: "https://api.example.com",
      fetch,
      sleep: NOOP_SLEEP,
      retries: 0,
    });
    await expect(client.request("/x")).rejects.toBeInstanceOf(MaisonNotFoundError);
  });

  it("maps other 4xx to MaisonApiError", async () => {
    const { fetch } = buildFakeFetch([jsonResponse({ message: "too many" }, 429)]);
    const client = new HttpClient({
      baseUrl: "https://api.example.com",
      fetch,
      sleep: NOOP_SLEEP,
      retries: 0,
    });
    await expect(client.request("/x")).rejects.toMatchObject({ status: 429 });
  });

  it("extracts message from `error` or `message` field, fallback to status", async () => {
    const { fetch: f1 } = buildFakeFetch([jsonResponse({ error: "specific" }, 500)]);
    const c1 = new HttpClient({ baseUrl: "https://x", fetch: f1, retries: 0, sleep: NOOP_SLEEP });
    await expect(c1.request("/")).rejects.toMatchObject({ message: "specific" });

    const { fetch: f2 } = buildFakeFetch([jsonResponse({ message: "via msg" }, 500)]);
    const c2 = new HttpClient({ baseUrl: "https://x", fetch: f2, retries: 0, sleep: NOOP_SLEEP });
    await expect(c2.request("/")).rejects.toMatchObject({ message: "via msg" });

    const { fetch: f3 } = buildFakeFetch([jsonResponse({}, 500)]);
    const c3 = new HttpClient({ baseUrl: "https://x", fetch: f3, retries: 0, sleep: NOOP_SLEEP });
    await expect(c3.request("/")).rejects.toMatchObject({
      message: "Request failed with status 500",
    });
  });
});

describe("HttpClient — retries", () => {
  it("retries on transient network errors and succeeds eventually", async () => {
    const { fetch, calls } = buildFakeFetch([
      new TypeError("network failure"),
      new TypeError("network failure"),
      jsonResponse({ status: "ok" }),
    ]);
    const retries: number[] = [];
    const client = new HttpClient({
      baseUrl: "https://api.example.com",
      fetch,
      retries: 2,
      retryDelayMs: 1,
      sleep: NOOP_SLEEP,
      onRetry: ({ attempt }) => retries.push(attempt),
    });
    const body = await client.request<{ status: string }>("/x");
    expect(body).toEqual({ status: "ok" });
    expect(calls).toHaveLength(3);
    expect(retries).toEqual([1, 2]);
  });

  it("retries on 5xx", async () => {
    const { fetch, calls } = buildFakeFetch([
      jsonResponse({ error: "boom" }, 500),
      jsonResponse({ status: "ok" }),
    ]);
    const client = new HttpClient({
      baseUrl: "https://api.example.com",
      fetch,
      retries: 1,
      sleep: NOOP_SLEEP,
    });
    const body = await client.request<{ status: string }>("/x");
    expect(body).toEqual({ status: "ok" });
    expect(calls).toHaveLength(2);
  });

  it("retries on 429 then gives up with the last error", async () => {
    const { fetch, calls } = buildFakeFetch([
      jsonResponse({ message: "slow down" }, 429),
      jsonResponse({ message: "slow down" }, 429),
      jsonResponse({ message: "slow down" }, 429),
    ]);
    const client = new HttpClient({
      baseUrl: "https://api.example.com",
      fetch,
      retries: 2,
      sleep: NOOP_SLEEP,
    });
    await expect(client.request("/x")).rejects.toMatchObject({ status: 429 });
    expect(calls).toHaveLength(3);
  });

  it("does NOT retry on 4xx (other than 429)", async () => {
    const { fetch, calls } = buildFakeFetch([jsonResponse({ error: "nope" }, 400)]);
    const client = new HttpClient({
      baseUrl: "https://api.example.com",
      fetch,
      retries: 3,
      sleep: NOOP_SLEEP,
    });
    await expect(client.request("/x")).rejects.toBeInstanceOf(MaisonValidationError);
    expect(calls).toHaveLength(1);
  });

  it("respects retryDelayMs and doubles the delay each attempt", async () => {
    const { fetch } = buildFakeFetch([
      new TypeError("net"),
      new TypeError("net"),
      jsonResponse({}),
    ]);
    const sleeps: number[] = [];
    const client = new HttpClient({
      baseUrl: "https://api.example.com",
      fetch,
      retries: 2,
      retryDelayMs: 50,
      sleep: (ms) => {
        sleeps.push(ms);
        return Promise.resolve();
      },
    });
    await client.request("/x");
    expect(sleeps).toEqual([50, 100]);
  });
});

describe("HttpClient — timeouts", () => {
  it("throws MaisonTimeoutError when the request exceeds timeoutMs", async () => {
    const fakeFetch: FetchLike = (_input, init) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"));
        });
      });
    };
    const client = new HttpClient({
      baseUrl: "https://api.example.com",
      fetch: fakeFetch,
      timeoutMs: 10,
      retries: 0,
      sleep: NOOP_SLEEP,
    });
    await expect(client.request("/slow")).rejects.toBeInstanceOf(MaisonTimeoutError);
  });
});

describe("HttpClient — network errors", () => {
  it("wraps fetch rejections in MaisonNetworkError with cause", async () => {
    const cause = new TypeError("dns failed");
    const { fetch } = buildFakeFetch([cause]);
    const client = new HttpClient({
      baseUrl: "https://api.example.com",
      fetch,
      retries: 0,
      sleep: NOOP_SLEEP,
    });
    try {
      await client.request("/x");
      throw new Error("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(MaisonNetworkError);
      expect((e as MaisonNetworkError).cause).toBe(cause);
    }
  });
});

describe("HttpClient — exhaustive types", () => {
  it("handles MaisonApiError instance check uniformly", async () => {
    const { fetch } = buildFakeFetch([jsonResponse({}, 502)]);
    const client = new HttpClient({
      baseUrl: "https://x",
      fetch,
      retries: 0,
      sleep: NOOP_SLEEP,
    });
    await expect(client.request("/")).rejects.toBeInstanceOf(MaisonApiError);
  });
});

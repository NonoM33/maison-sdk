import { describe, expect, it } from "bun:test";
import { type FetchLike, HttpClient } from "../../core/http-client.ts";
import { createConciergeClient } from "./client.ts";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

interface FakeCall {
  readonly url: string;
  readonly method: string;
  readonly body: string;
  readonly headers: Headers;
}

function buildFakeHttp(reply: unknown, status = 200): { http: HttpClient; calls: FakeCall[] } {
  const calls: FakeCall[] = [];
  const fakeFetch: FetchLike = (input, init) => {
    calls.push({
      url: input,
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? init.body : "",
      headers: init?.headers as Headers,
    });
    return Promise.resolve(jsonResponse(reply, status));
  };
  const http = new HttpClient({
    baseUrl: "https://api.example.com",
    fetch: fakeFetch,
    retries: 0,
    sleep: () => Promise.resolve(),
    defaultHeaders: { "X-Maison-Tenant": "fwurtz" },
  });
  return { http, calls };
}

function firstCall(calls: readonly FakeCall[]): FakeCall {
  const call = calls[0];
  if (!call) {
    throw new Error("Expected at least one fetch call, got none");
  }
  return call;
}

describe("createConciergeClient.chat — happy path", () => {
  it("POSTs to /api/concierge/chat with the JSON body", async () => {
    const { http, calls } = buildFakeHttp({
      sessionId: "sess-123",
      reply: "Bonjour ✦",
      metadata: { provider: "groq", model: "x", latencyMs: 42, fallback: false },
    });
    const concierge = createConciergeClient(http);

    const result = await concierge.chat({
      visitorId: "visitor-abc",
      content: "Bonjour",
      page: "/",
    });

    expect(result.sessionId).toBe("sess-123");
    expect(result.reply).toBe("Bonjour ✦");
    expect(result.metadata.fallback).toBe(false);

    expect(calls).toHaveLength(1);
    const call = firstCall(calls);
    expect(call.url).toBe("https://api.example.com/api/concierge/chat");
    expect(call.method).toBe("POST");
    const parsed = JSON.parse(call.body) as Record<string, unknown>;
    expect(parsed).toEqual({ visitorId: "visitor-abc", content: "Bonjour", page: "/" });
  });

  it("omits sessionId and page when not provided", async () => {
    const { http, calls } = buildFakeHttp({
      sessionId: "sess-1",
      reply: "hi",
      metadata: {},
    });
    const concierge = createConciergeClient(http);

    await concierge.chat({ visitorId: "v1", content: "Hello" });

    const parsed = JSON.parse(firstCall(calls).body) as Record<string, unknown>;
    expect(parsed).toEqual({ visitorId: "v1", content: "Hello" });
  });

  it("forwards the tenant header set on the HttpClient", async () => {
    const { http, calls } = buildFakeHttp({ sessionId: "x", reply: "y", metadata: {} });
    const concierge = createConciergeClient(http);
    await concierge.chat({ visitorId: "v1", content: "Hi" });
    expect(firstCall(calls).headers.get("x-maison-tenant")).toBe("fwurtz");
  });
});

describe("createConciergeClient.chat — input validation", () => {
  const { http } = buildFakeHttp({ sessionId: "x", reply: "y", metadata: {} });
  const concierge = createConciergeClient(http);

  it("rejects empty visitorId", () => {
    expect(() => concierge.chat({ visitorId: "", content: "x" })).toThrow(
      /visitorId must be a non-empty/,
    );
  });

  it("rejects empty content", () => {
    expect(() => concierge.chat({ visitorId: "v", content: "" })).toThrow(
      /content must be a non-empty/,
    );
  });

  it("rejects visitorId longer than 128 chars", () => {
    expect(() => concierge.chat({ visitorId: "v".repeat(129), content: "x" })).toThrow(
      /visitorId must be ≤ 128/,
    );
  });

  it("rejects content longer than 2000 chars", () => {
    expect(() => concierge.chat({ visitorId: "v", content: "x".repeat(2001) })).toThrow(
      /content must be ≤ 2000/,
    );
  });

  it("rejects empty sessionId when provided", () => {
    expect(() => concierge.chat({ visitorId: "v", content: "x", sessionId: "" })).toThrow(
      /sessionId must be a non-empty/,
    );
  });

  it("rejects page longer than 2048 chars", () => {
    expect(() => concierge.chat({ visitorId: "v", content: "x", page: "p".repeat(2049) })).toThrow(
      /page must be ≤ 2048/,
    );
  });
});

describe("createConciergeClient.chat — error mapping", () => {
  it("propagates MaisonValidationError (400) from the HTTP layer", async () => {
    const { http } = buildFakeHttp({ error: "invalid_payload" }, 400);
    const concierge = createConciergeClient(http);
    await expect(concierge.chat({ visitorId: "v", content: "hi" })).rejects.toMatchObject({
      name: "MaisonValidationError",
      status: 400,
    });
  });

  it("propagates MaisonNotFoundError (404) when the tenant isn't resolved", async () => {
    const { http } = buildFakeHttp({ error: "tenant_not_found" }, 404);
    const concierge = createConciergeClient(http);
    await expect(concierge.chat({ visitorId: "v", content: "hi" })).rejects.toMatchObject({
      name: "MaisonNotFoundError",
      status: 404,
    });
  });
});

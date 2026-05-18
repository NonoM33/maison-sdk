import { describe, expect, it } from "bun:test";
import type { FetchLike } from "./core/http-client.ts";
import { MaisonValidationError, createMaisonClient, isMaisonError } from "./index.ts";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

interface E2ECall {
  readonly url: string;
  readonly headers: Headers;
  readonly body: string;
}

describe("createMaisonClient — end-to-end visitor journey", () => {
  it("wires tenant header + concierge in a single call", async () => {
    const calls: E2ECall[] = [];
    const fakeFetch: FetchLike = (input, init) => {
      calls.push({
        url: input,
        headers: init?.headers as Headers,
        body: typeof init?.body === "string" ? init.body : "",
      });
      return Promise.resolve(
        jsonResponse({
          sessionId: "sess-xyz",
          reply: "Bonjour ✦",
          metadata: { provider: "groq", model: "x", latencyMs: 12, fallback: false },
        }),
      );
    };

    const client = createMaisonClient({
      baseUrl: "https://api.maison-core.157.180.43.90.sslip.io",
      tenant: { slug: "fwurtz" },
      fetch: fakeFetch,
      retries: 0,
      timeoutMs: 5000,
    });

    const reply = await client.concierge.chat({
      visitorId: "visitor-abc",
      content: "Bonjour",
      page: "/",
    });

    expect(reply.sessionId).toBe("sess-xyz");
    expect(reply.reply).toBe("Bonjour ✦");

    expect(calls).toHaveLength(1);
    const call = calls[0];
    if (!call) throw new Error("Expected one call");
    expect(call.url).toBe("https://api.maison-core.157.180.43.90.sslip.io/api/concierge/chat");
    expect(call.headers.get("x-maison-tenant")).toBe("fwurtz");
  });

  it("lets the caller add extra headers without dropping the tenant header", async () => {
    const calls: Headers[] = [];
    const fakeFetch: FetchLike = (_input, init) => {
      calls.push(init?.headers as Headers);
      return Promise.resolve(jsonResponse({ sessionId: "s", reply: "r", metadata: {} }));
    };

    const client = createMaisonClient({
      baseUrl: "https://x",
      tenant: { slug: "fwurtz" },
      fetch: fakeFetch,
      retries: 0,
      headers: { "Accept-Language": "fr-FR" },
    });

    await client.concierge.chat({ visitorId: "v", content: "hi" });
    const headers = calls[0];
    if (!headers) throw new Error("Expected headers");
    expect(headers.get("x-maison-tenant")).toBe("fwurtz");
    expect(headers.get("accept-language")).toBe("fr-FR");
  });

  it("re-exports MaisonError types usable from a single import", () => {
    const err = new MaisonValidationError("nope", { issues: [] });
    expect(isMaisonError(err)).toBe(true);
    expect(err.status).toBe(400);
  });
});

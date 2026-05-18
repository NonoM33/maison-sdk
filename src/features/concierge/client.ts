import type { HttpClient } from "../../core/http-client.ts";
import type { ConciergeChatReply, ConciergeChatRequest } from "./types.ts";

export interface ConciergeClient {
  /**
   * Send a visitor message to the concierge.
   *
   * Validation:
   * - `visitorId` must be a non-empty string ≤ 128 chars
   * - `content` must be a non-empty string ≤ 2000 chars
   * - `page` (optional) must be ≤ 2048 chars when provided
   *
   * Resolves with the concierge reply. Throws one of the typed `MaisonError`
   * subclasses on network/HTTP failures (see core/errors.ts).
   */
  chat(request: ConciergeChatRequest): Promise<ConciergeChatReply>;
}

const VISITOR_ID_MAX = 128;
const CONTENT_MAX = 2000;
const PAGE_MAX = 2048;

export function createConciergeClient(http: HttpClient): ConciergeClient {
  return {
    chat(request) {
      validate(request);
      const body = {
        visitorId: request.visitorId,
        content: request.content,
        ...(request.sessionId !== undefined && { sessionId: request.sessionId }),
        ...(request.page !== undefined && { page: request.page }),
      };
      return http.request<ConciergeChatReply>("/api/concierge/chat", {
        method: "POST",
        body,
      });
    },
  };
}

function validate(request: ConciergeChatRequest): void {
  assertNonEmptyString(request.visitorId, "visitorId", VISITOR_ID_MAX);
  assertNonEmptyString(request.content, "content", CONTENT_MAX);
  if (request.sessionId !== undefined) {
    assertNonEmptyString(request.sessionId, "sessionId", 64);
  }
  if (request.page !== undefined && request.page.length > PAGE_MAX) {
    throw new TypeError(`page must be ≤ ${PAGE_MAX} chars`);
  }
}

function assertNonEmptyString(value: unknown, field: string, max: number): asserts value is string {
  if (typeof value !== "string" || value.length === 0) {
    throw new TypeError(`${field} must be a non-empty string`);
  }
  if (value.length > max) {
    throw new TypeError(`${field} must be ≤ ${max} chars`);
  }
}

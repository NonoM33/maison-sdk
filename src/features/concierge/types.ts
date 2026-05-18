export type ConciergeMessageRole = "visitor" | "concierge" | "system";

export interface ConciergeChatRequest {
  /** Stable opaque identifier of the visitor (e.g. UUID stored in localStorage). */
  readonly visitorId: string;
  /** The new message from the visitor. */
  readonly content: string;
  /** Existing session id to continue a conversation. If omitted, a new session is created. */
  readonly sessionId?: string;
  /** Optional page URL/path the visitor is on (for analytics & contextual greeting). */
  readonly page?: string;
}

export interface ConciergeChatMetadata {
  readonly provider?: string;
  readonly model?: string;
  readonly latencyMs?: number;
  /** `true` if the platform fell back to a static response (LLM unavailable). */
  readonly fallback?: boolean;
  readonly tokenUsage?: {
    readonly prompt: number;
    readonly completion: number;
  };
}

export interface ConciergeChatReply {
  /** Session id to reuse for follow-up messages. */
  readonly sessionId: string;
  /** The concierge's text reply. */
  readonly reply: string;
  /** Diagnostic info (provider, latency, fallback, tokens). */
  readonly metadata: ConciergeChatMetadata;
}

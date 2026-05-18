import { describe, expect, it } from "bun:test";
import {
  MaisonApiError,
  MaisonError,
  MaisonForbiddenError,
  MaisonNetworkError,
  MaisonNotFoundError,
  MaisonTimeoutError,
  MaisonValidationError,
  isMaisonError,
} from "./errors.ts";

describe("MaisonError hierarchy", () => {
  it("MaisonError keeps the message and name", () => {
    const err = new MaisonError("boom");
    expect(err.message).toBe("boom");
    expect(err.name).toBe("MaisonError");
    expect(err instanceof Error).toBe(true);
  });

  it("MaisonError preserves `cause` via Error options", () => {
    const cause = new Error("upstream");
    const err = new MaisonError("wrap", { cause });
    expect(err.cause).toBe(cause);
  });

  it("MaisonNetworkError extends MaisonError", () => {
    const err = new MaisonNetworkError("offline");
    expect(err instanceof MaisonError).toBe(true);
    expect(err instanceof MaisonNetworkError).toBe(true);
    expect(err.name).toBe("MaisonNetworkError");
  });

  it("MaisonTimeoutError carries timeoutMs and extends MaisonNetworkError", () => {
    const err = new MaisonTimeoutError(5000);
    expect(err instanceof MaisonNetworkError).toBe(true);
    expect(err.timeoutMs).toBe(5000);
    expect(err.message).toContain("5000");
  });

  it("MaisonApiError carries status and body", () => {
    const err = new MaisonApiError("server error", 500, { error: "boom" });
    expect(err.status).toBe(500);
    expect(err.body).toEqual({ error: "boom" });
  });

  it("MaisonNotFoundError sets status=404", () => {
    const err = new MaisonNotFoundError("tenant not found", { slug: "x" });
    expect(err instanceof MaisonApiError).toBe(true);
    expect(err.status).toBe(404);
    expect(err.name).toBe("MaisonNotFoundError");
  });

  it("MaisonValidationError sets status=400", () => {
    const err = new MaisonValidationError("invalid payload", { issues: [] });
    expect(err.status).toBe(400);
    expect(err.name).toBe("MaisonValidationError");
  });

  it("MaisonForbiddenError sets status=403", () => {
    const err = new MaisonForbiddenError("tenant inactive", { slug: "x" });
    expect(err.status).toBe(403);
    expect(err.name).toBe("MaisonForbiddenError");
  });
});

describe("isMaisonError", () => {
  it("returns true for any MaisonError subclass", () => {
    expect(isMaisonError(new MaisonError("x"))).toBe(true);
    expect(isMaisonError(new MaisonNetworkError("x"))).toBe(true);
    expect(isMaisonError(new MaisonApiError("x", 500, null))).toBe(true);
    expect(isMaisonError(new MaisonNotFoundError("x", null))).toBe(true);
  });

  it("returns false for non-Maison errors", () => {
    expect(isMaisonError(new Error("native"))).toBe(false);
    expect(isMaisonError("string")).toBe(false);
    expect(isMaisonError(null)).toBe(false);
    expect(isMaisonError(undefined)).toBe(false);
    expect(isMaisonError({ name: "MaisonError" })).toBe(false);
  });
});

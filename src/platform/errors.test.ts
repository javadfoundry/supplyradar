import { describe, expect, it } from "vitest";
import { Conflict, DomainError, Forbidden, NotFound, toErrorResult } from "./errors";

describe("errors", () => {
  it("carry code and class name", () => {
    const e = new NotFound("x");
    expect(e).toBeInstanceOf(DomainError);
    expect(e.code).toBe("not_found");
    expect(e.name).toBe("NotFound");
    expect(new Forbidden().code).toBe("forbidden");
    expect(new Conflict().code).toBe("conflict");
  });
  it("maps domain errors to a result and ignores unexpected ones", () => {
    expect(toErrorResult(new Forbidden("no"))).toEqual({
      ok: false,
      error: { code: "forbidden", message: "no" },
    });
    expect(toErrorResult(new Error("boom"))).toBeNull();
  });
});

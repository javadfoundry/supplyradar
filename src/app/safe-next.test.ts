import { describe, expect, it } from "vitest";
import { safeNext } from "./safe-next";

describe("safeNext", () => {
  const good = `/invite/${"a".repeat(43)}`;
  it("accepts an invitation path", () => expect(safeNext(good)).toBe(good));
  it("rejects anything else", () => {
    for (const bad of [
      "https://evil.example",
      "//evil.example",
      "/settings",
      `${good}/../x`,
      `${good}?a=1`,
      null,
    ]) {
      expect(safeNext(bad)).toBeUndefined();
    }
  });
});

import { describe, expect, it } from "vitest";
import { normalizeName, toAsciiDigits } from "./text";

describe("normalizeName", () => {
  it("unifies Arabic and Persian letter forms", () => {
    expect(normalizeName("پارچه‌ي كتان")).toBe(normalizeName("پارچه ی کتان"));
  });
  it("drops diacritics and tatweel, collapses spaces, lowercases", () => {
    expect(normalizeName("  مُـــحمد   ABC ")).toBe("محمد abc");
  });
  it("converts Persian and Arabic digits", () => {
    expect(toAsciiDigits("۱۲۳ ٤٥٦ 7")).toBe("123 456 7");
  });
});

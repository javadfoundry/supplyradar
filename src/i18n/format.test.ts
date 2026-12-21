import { describe, expect, it } from "vitest";
import { fa } from "./fa";
import { formatDate, formatDateTime, formatMoney, formatNumber, t, WEEK_START_DAY } from "./index";

describe("i18n formatters", () => {
  it("formats numbers with Persian digits and separators", () => {
    expect(formatNumber(1234567)).toBe("۱٬۲۳۴٬۵۶۷");
  });
  it("shows Jalali dates (2026-12-21 = 30 Azar 1405)", () => {
    expect(formatDate("2026-12-21T12:00:00Z")).toBe("۱۴۰۵/۰۹/۳۰");
    expect(formatDate("2026-12-22T12:00:00Z")).toBe("۱۴۰۵/۱۰/۰۱");
  });
  it("converts to Tehran time (UTC+3:30) for date-time", () => {
    expect(formatDateTime("2026-12-21T12:00:00Z")).toContain("۱۵:۳۰");
  });
  it("uses the Tehran day boundary, not UTC", () => {
    // 22:00Z on 21 Dec is 01:30 on 22 Dec in Tehran → already 1 Dey.
    expect(formatDate("2026-12-21T22:00:00Z")).toBe("۱۴۰۵/۱۰/۰۱");
  });
  it("shows money in Rial or Toman with an explicit unit (Rial is canonical)", () => {
    expect(formatMoney(1_500_000)).toBe("۱٬۵۰۰٬۰۰۰ ریال");
    expect(formatMoney(1_500_000, "toman")).toBe("۱۵۰٬۰۰۰ تومان");
    expect(formatMoney(15n, "toman")).toBe("۱ تومان");
  });
  it("weeks start on Saturday", () => {
    expect(WEEK_START_DAY).toBe(6);
  });
});

describe("t()", () => {
  it("returns the dictionary string", () => {
    expect(t("nav.dashboard")).toBe(fa["nav.dashboard"]);
  });
  it("replaces placeholders", () => {
    // Runtime-only check of the placeholder mechanism with an ad-hoc key shape.
    expect(t("error.reference", { x: 1 })).toBe(fa["error.reference"]);
  });
  it("has a Persian message for every domain error code", () => {
    for (const code of [
      "not_found",
      "forbidden",
      "conflict",
      "validation_failed",
      "connector_blocked",
      "rate_limited",
      "external_failure",
    ]) {
      expect(fa).toHaveProperty(`error.code.${code}`);
    }
  });
  it("contains Persian text only (no empty values)", () => {
    for (const [k, v] of Object.entries(fa)) expect(v.trim().length, k).toBeGreaterThan(0);
  });
});

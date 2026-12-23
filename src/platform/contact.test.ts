import { describe, expect, it } from "vitest";
import { normalizeContact, normalizePhone, normalizeWebsite } from "./contact";
import { matchName } from "./text";

describe("normalizePhone", () => {
  it.each([
    ["09121234567", "+989121234567"],
    ["۰۹۱۲ ۱۲۳ ۴۵۶۷", "+989121234567"],
    ["+98 912 123 4567", "+989121234567"],
    ["00989121234567", "+989121234567"],
    ["021-88776655", "+982188776655"],
    ["031 3222 1100", "+983132221100"],
    ["02188776655 ext. 12", "+982188776655;ext=12"],
  ])("%s → %s", (raw, expected) => {
    expect(normalizePhone(raw)).toBe(expected);
  });

  it.each(["12345", "0912", "abc", "", "09121234567890"])("rejects %j", (raw) => {
    expect(normalizePhone(raw)).toBeNull();
  });
});

describe("other contact keys", () => {
  it("keys a website by domain, but a shared host by its path", () => {
    expect(normalizeWebsite("https://WWW.Example.IR/a?utm_source=x")).toBe("example.ir");
    expect(normalizeWebsite("instagram.com/Some.Shop/")).toBe("instagram.com/some.shop");
    expect(normalizeWebsite("instagram.com")).toBeNull();
  });
  it("strips handle prefixes", () => {
    expect(normalizeContact("instagram", "@My_Shop")).toBe("my_shop");
    expect(normalizeContact("telegram", "https://t.me/My_Shop")).toBe("my_shop");
  });
  it("lowercases email and rejects malformed ones", () => {
    expect(normalizeContact("email", " A@B.ir ")).toBe("a@b.ir");
    expect(normalizeContact("email", "a@b")).toBeNull();
  });
});

describe("matchName", () => {
  it("ignores legal-form words and letter variants", () => {
    expect(matchName("شرکت بازرگانی كاوه")).toBe(matchName("کاوه"));
  });
  it("keeps a name made only of legal words", () => {
    expect(matchName("گروه صنعتی")).toBe("گروه صنعتی");
  });
});

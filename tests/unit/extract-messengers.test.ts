import { describe, expect, it } from "vitest";
import { extract } from "@/modules/discovery/extract";
import { normalizeContact } from "@/platform/contact";

const read = (payload: string, contentType = "text/plain") =>
  extract({ payload, contentType }, { cities: [], terms: [] }).contacts.map(
    (c) => `${c.kind}:${c.norm}`,
  );
const NUMBER = "+989121234567";
const both = [`whatsapp:${NUMBER}`, `mobile:${NUMBER}`].sort();

describe("whatsapp", () => {
  it.each([
    "واتساپ: ۰۹۱۲۱۲۳۴۵۶۷",
    "واتس اپ 0912 123 4567",
    "WhatsApp: +98 912 123 4567",
    "09121234567 (واتساپ)",
    "https://wa.me/989121234567",
    "https://api.whatsapp.com/send?phone=989121234567&text=salam",
  ])("is read from %s, and the number stays a mobile", (text) => {
    expect(read(text).sort()).toEqual(both);
  });

  it("keeps the mobile when the same number is also given for Telegram", () => {
    expect(read("واتساپ و تلگرام: 09121234567").sort()).toEqual(
      [...both, `telegram:${NUMBER}`].sort(),
    );
  });

  it("is read from a link in a web page", () => {
    expect(read('<a href="https://wa.me/989121234567">پیام بدهید</a>', "text/html").sort()).toEqual(
      both,
    );
  });

  it("is not guessed when the word only appears near a number", () => {
    expect(read("واتساپ نداریم، تماس 09121234567")).toEqual([`mobile:${NUMBER}`]);
  });
});

describe("rubika", () => {
  it.each(["https://rubika.ir/alborz_shop", "rubika.ir/alborz_shop", "روبیکا: @alborz_shop"])(
    "is read from %s, not as a website",
    (text) => {
      expect(read(text)).toEqual(["rubika:alborz_shop"]);
    },
  );

  it("is read from a link in a web page", () => {
    expect(read('<a href="https://rubika.ir/alborz_shop">کانال</a>', "text/html")).toEqual([
      "rubika:alborz_shop",
    ]);
  });

  it("ignores a group invitation, which names no business", () => {
    expect(read("https://rubika.ir/joing/ABCDEF123")).toEqual([]);
  });

  it("normalizes a typed value", () => {
    expect(normalizeContact("rubika", "https://rubika.ir/Alborz_Shop")).toBe("alborz_shop");
  });
});

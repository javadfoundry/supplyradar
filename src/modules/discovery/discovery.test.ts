import { describe, expect, it } from "vitest";
import { matchName, normalizeName } from "@/platform/text";
import { extract } from "./extract";
import { expandKeywords } from "./keywords";
import { ATTACH, type Identity, REVIEW, scoreMatch, similarity } from "./resolve";

const context = {
  cities: [
    { code: "1", name: "تهران" },
    { code: "2", name: "تبریز" },
  ],
  terms: ["پارچه نخی", "ملحفه"],
};
const text = (payload: string) => extract({ payload, contentType: "text/plain" }, context);

describe("extraction", () => {
  it("reads a Persian channel post, with evidence pointing into the text", () => {
    const post = [
      "پخش عمده پارچه البرز",
      "فروش عمده پارچه نخی و ملحفه",
      "آدرس: تهران، بازار بزرگ، سرای امید پلاک ۱۲",
      "تلفن: ۰۲۱-۵۵۱۲۳۴۵۶  موبایل ۰۹۱۲ ۱۲۳ ۴۵۶۷",
      "تلگرام: @alborz_fabric",
      "اینستاگرام: alborz.fabric",
      "sales@alborz.ir www.alborz.ir",
    ].join("\n");
    const found = text(post);
    expect(found.name).toBe("پخش عمده پارچه البرز");
    expect(found.type).toBe("distributor");
    expect(found.cityCode).toBe("1");
    expect(found.address).toContain("بازار بزرگ");
    expect(found.products).toEqual(["پارچه نخی", "ملحفه"]);
    expect(found.contacts.map((c) => [c.kind, c.norm])).toEqual(
      expect.arrayContaining([
        ["phone", "+982155123456"],
        ["mobile", "+989121234567"],
        ["telegram", "alborz_fabric"],
        ["instagram", "alborz.fabric"],
        ["email", "sales@alborz.ir"],
        ["website", "alborz.ir"],
      ]),
    );
    for (const e of found.evidence.filter((x) => x.field === "mobile")) {
      expect(e.snippet).toContain("0912");
    }
    expect(found.evidence.length).toBeGreaterThanOrEqual(found.contacts.length + 3);
  });

  it("prefers structured data in HTML and reads tel links", () => {
    const found = extract(
      {
        contentType: "text/html",
        payload: `<html><script type="application/ld+json">{"@type":"LocalBusiness","name":"تولیدی کاوه","address":{"addressLocality":"تبریز","streetAddress":"شهرک صنعتی"}}</script>
<body><a href="tel:+984133445566">تماس</a><p>کارخانه ملحفه</p></body></html>`,
      },
      context,
    );
    expect(found).toMatchObject({ name: "تولیدی کاوه", type: "manufacturer", cityCode: "2" });
    expect(found.contacts).toMatchObject([{ kind: "phone", norm: "+984133445566" }]);
  });

  it("finds nothing to claim in text without it", () => {
    const found = text("سلام، قیمت؟ 12345");
    expect(found.contacts).toEqual([]);
    expect(found.cityCode).toBeNull();
    expect(found.type).toBe("other");
  });
});

describe("keyword expansion", () => {
  it("builds templates per type, city first, without repeats", () => {
    const terms = expandKeywords({
      products: [{ name: "پارچه", synonyms: ["منسوجات", "پارچه"] }],
      supplierTypes: ["wholesaler", "manufacturer"],
      cities: ["تهران"],
    });
    const words = terms.map((t) => t.term);
    expect(words).toEqual(
      expect.arrayContaining(["پارچه عمده تهران", "تولیدی منسوجات", "عمده فروشی پارچه"]),
    );
    expect(new Set(terms.map((t) => t.termNorm)).size).toBe(terms.length);
    expect(terms[0]?.term).toContain("تهران");
  });
});

/** Golden pairs: [a, b, same business?]. */
const id = (name: string, city: string | null, ...contacts: [string, string][]): Identity => ({
  nameMatch: matchName(name),
  cityCode: city,
  contacts: contacts.map(([kind, norm]) => ({ kind, norm })),
});
const mobile = (n: string): [string, string] => ["mobile", n];
const GOLDEN: [Identity, Identity, boolean][] = [
  [id("پخش البرز", "1", mobile("1")), id("شرکت پخش البرز", "1", mobile("1")), true],
  [id("نساجی کاوه", "2", mobile("2")), id("نساجی کاوه تبریز", "2", mobile("2")), true],
  [
    id("آرد سپید", "1", ["website", "sepid.ir"]),
    id("گروه آرد سپید", "1", ["website", "sepid.ir"]),
    true,
  ],
  [
    id("روغن نوین", null, ["instagram", "novin"]),
    id("روغن نوین", null, ["instagram", "novin"]),
    true,
  ],
  [
    id("بازرگانی احمدی", "1", mobile("3"), ["email", "a@b.ir"]),
    id("احمدی", "1", mobile("3"), ["email", "a@b.ir"]),
    true,
  ],
  [id("فروشگاه مهر", "1"), id("فروشگاه مهر", "1"), true],
  [id("پارچه سرای نور", "1", mobile("4")), id("الکتریکی بهمن", "1", mobile("4")), false],
  [id("پخش البرز", "1", mobile("5")), id("پخش دماوند", "1", mobile("6")), false],
  [id("آرد سپید", "1"), id("آرد سپید", "2"), false],
  [id("لبنیات کوهستان", "2"), id("صنایع چوب ارس", "2"), false],
  [
    id("پخش مواد غذایی رضایی", "1", mobile("7")),
    id("پخش مواد غذایی کریمی", "1", mobile("8")),
    false,
  ],
  [
    id("کاغذ پارس", "1", ["website", "pars.ir"]),
    id("رنگ الوان", "2", ["website", "alvan.ir"]),
    false,
  ],
];

describe("entity resolution", () => {
  it("measures similarity like trigrams do", () => {
    expect(similarity("البرز", "البرز")).toBe(1);
    expect(similarity(normalizeName("البرز"), "دماوند")).toBeLessThan(0.2);
  });

  it("has full precision and recall on the golden pairs at the review threshold", () => {
    let [truePositive, falsePositive, falseNegative] = [0, 0, 0];
    for (const [a, b, same] of GOLDEN) {
      const flagged = scoreMatch(a, b).score >= REVIEW;
      // A shared switchboard is meant to reach a person, not to be attached.
      const switchboard = scoreMatch(a, b).reasons.includes("shared_phone_different_name");
      if (flagged && same) truePositive++;
      else if (flagged && !switchboard) falsePositive++;
      else if (same) falseNegative++;
    }
    expect({ truePositive, falsePositive, falseNegative }).toEqual({
      truePositive: 6,
      falsePositive: 0,
      falseNegative: 0,
    });
  });

  it("never attaches on its own what only shares a switchboard or a name", () => {
    for (const [a, b, same] of GOLDEN) {
      if (!same) expect(scoreMatch(a, b).score).toBeLessThan(ATTACH);
    }
    const [a, b] = GOLDEN[5] as [Identity, Identity, boolean];
    expect(scoreMatch(a, b).score).toBeLessThan(ATTACH);
  });
});

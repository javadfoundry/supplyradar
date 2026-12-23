// Cases taken from the shape of real company sites.
import { describe, expect, it } from "vitest";
import { extract, siteName } from "@/modules/discovery/extract";

const cities = ["تهران", "شیراز", "فارس", "البرز", "کرج", "شال", "داران"].map((name) => ({
  code: name,
  name,
}));
const read = (payload: string) =>
  extract({ payload, contentType: "text/html" }, { cities, terms: [] });

describe("address", () => {
  it.each([
    "<label>نام کاربری یا آدرس ایمیل * الزامی</label>",
    "<h3>آدرس</h3> پیراهن شورت",
    "<h2>تماس با ما | آدرس، تلفن و ساعات کاری</h2>",
    "<a>آدرس و موقعیت</a>",
  ])("is not taken from %s", (html) => expect(read(html).address).toBeNull());

  it("skips a false label and takes the real one", () => {
    const found = read("<p>آدرس ایمیل * الزامی</p><p>آدرس: تهران، منیریه</p>");
    expect(found.address).toBe("تهران، منیریه");
  });

  it("reads past an inner label and decodes entities", () => {
    const found = read("<p>آدرس مغازه : تهران &#8211; میدان منیریه</p>");
    expect(found.address).toBe("تهران – میدان منیریه");
  });
});

it("prefers the city over the province written before it", () => {
  expect(read("<p>فارس، شیراز، بلوار ستارخان</p>").cityCode).toBe("شیراز");
  expect(read("<p>البرز، کرج</p>").cityCode).toBe("کرج");
});

it("reads an address written under its label", () => {
  expect(read("<p>آدرس مغازه :<br>تهران، میدان منیریه</p>").address).toBe("تهران، میدان منیریه");
});

it("does not take an everyday word for a town outside an address", () => {
  expect(read("<p>فروش شال و پیراهن به فروشگاه داران</p>").cityCode).toBeNull();
  expect(read("<p>آدرس: داران، خیابان اصلی</p>").cityCode).toBe("داران");
});

it("ignores the choices of a drop-down", () => {
  expect(read("<select><option>شیراز</option></select><p>تهران</p>").cityCode).toBe("تهران");
});

it("does not read a link scheme or a postal code as a contact", () => {
  const found = read(
    "<p>اینستاگرام: https://www.instagram.com/tds_roastery</p><p>کدپستی 8194635731</p>",
  );
  expect(found.contacts.map((c) => `${c.kind}:${c.norm}`)).toEqual(["instagram:tds_roastery"]);
});

describe("siteName", () => {
  it("takes the name the site gives itself, without a shop prefix", () => {
    const og = '<meta property="og:site_name" content="فروشگاه اینترنتی قهوه فردا">';
    expect(siteName(`${og}<title>خرید قهوه | قهوه فردا</title>`)).toBe("قهوه فردا");
  });
  it("falls back to the first part of the title", () => {
    expect(siteName("<title>مای لیست ، پخش عمده</title>")).toBe("مای لیست");
    expect(siteName("<p>بدون عنوان</p>")).toBeUndefined();
  });
});

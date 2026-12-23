// Contract tests over hand-written fixture pages served on a local server.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { checkSite, readSite, SiteRefused } from "@/modules/discovery/company-site";
import { redirect, send, startSite } from "../helpers/site";

let site: Awaited<ReturnType<typeof startSite>>;
beforeAll(async () => {
  site = await startSite();
});
afterAll(() => site.close());
beforeEach(() => site.reset());

const read = (url = site.url(), deny: string[] = []) =>
  readSite(url, { http: site.http, deny, politely: async () => {} });
const code = (expected: string) => expect.objectContaining({ code: expected });

describe("company-site", () => {
  it("reads the home, contact and about pages of one site", async () => {
    const result = await read();
    expect(result.pages).toBe(3);
    expect(result.payload).toContain("tel:09131000001");
    expect(result.payload).not.toContain("tracker");
    expect(site.hits).toEqual([
      "sepehr.test/robots.txt",
      "sepehr.test/",
      "sepehr.test/contact",
      "sepehr.test/about",
    ]);
  });

  it("obeys robots.txt and stops when it cannot be read", async () => {
    site.route("/robots.txt", send("User-agent: SupplyRadarBot\nDisallow: /\n", "text/plain"));
    await expect(read()).rejects.toEqual(code("robots"));
    expect(site.hits).toEqual(["sepehr.test/robots.txt"]);
    site.reset();
    site.route("/robots.txt", send("", "text/plain", 503));
    await expect(read()).rejects.toEqual(code("robots"));
  });

  it("follows the home page to a new domain, under that domain's rules", async () => {
    site.route("sepehr.test/", redirect(site.url("/", "new.test")));
    const result = await read();
    expect(result.url).toBe(site.url("/", "new.test"));
    expect(site.hits).toContain("new.test/robots.txt");
    expect(site.hits).toContain("new.test/contact");
  });

  it("never fetches platforms or denied domains, even through a redirect", async () => {
    for (const url of ["https://divar.ir/v/abc", "instagram.com/shop", "https://t.me/channel"]) {
      expect(() => checkSite(url, [])).toThrow(SiteRefused);
    }
    await expect(read(site.url(), ["sepehr.test"])).rejects.toEqual(code("denied"));
    site.route("sepehr.test/", redirect(site.url("/v/abc", "divar.ir")));
    await expect(read()).rejects.toEqual(code("platform"));
  });

  it("asks for manual capture when the page is built in the browser", async () => {
    site.route("/", send('<div id="root"></div><script src="/app.js"></script>'));
    await expect(read()).rejects.toEqual(code("needs_manual_capture"));
  });

  it("reports a missing site and reads no more than five pages", async () => {
    site.route("/", send("", "text/html", 500));
    await expect(read()).rejects.toEqual(code("status"));
    site.reset();
    const links = Array.from({ length: 20 }, (_, i) => `<a href="/about-${i}">درباره</a>`);
    site.route("/", send(`<p>${"متن ".repeat(40)}</p>${links.join("")}`));
    await read();
    expect(site.hits.filter((h) => h.includes("/about-"))).toHaveLength(4);
  });
});

import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createHttpClient, isPublicAddress } from "@/platform/http";
import { redirect, send, startSite } from "../helpers/site";

let site: Awaited<ReturnType<typeof startSite>>;
beforeAll(async () => {
  site = await startSite();
});
afterAll(() => site.close());
beforeEach(() => site.reset());

const refuses = (code: string) => expect.objectContaining({ code });

describe("public address check", () => {
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "255.255.255.255",
    "::1",
    "::",
    "fe80::1",
    "fc00::1",
    "fd00:ec2::254",
    "ff02::1",
    "::ffff:127.0.0.1",
    "::ffff:a00:1",
    "64:ff9b::a00:1",
    "2002:7f00:1::",
    "2001:db8::1",
    "not-an-address",
  ])("refuses %s", (address) => expect(isPublicAddress(address)).toBe(false));

  it.each(["1.1.1.1", "185.143.232.1", "2a01:4f8::1"])("allows %s", (address) =>
    expect(isPublicAddress(address)).toBe(true),
  );
});

describe("safe http client", () => {
  // The production client: no overrides.
  const strict = createHttpClient({ userAgent: "test" });

  it.each([
    "http://127.0.0.1/",
    "http://2130706433/",
    "http://0x7f.1/",
    "http://[::1]/",
    "http://[::ffff:192.168.0.1]/",
    "http://169.254.169.254/latest/meta-data",
    "http://localhost/",
  ])("refuses %s", async (url) => {
    await expect(strict.get(url)).rejects.toEqual(refuses("address"));
  });

  it.each([
    "file:///etc/passwd",
    "ftp://example.ir/",
    "http://user:pass@example.ir/",
    "http://example.ir:8080/",
    "nonsense",
  ])("refuses the URL %s", async (url) => {
    await expect(strict.get(url)).rejects.toEqual(refuses("url"));
  });

  it("refuses a name that resolves to a private address", async () => {
    await expect(site.http.get(site.url("/", "internal.test"))).rejects.toEqual(refuses("address"));
    expect(site.hits).toEqual([]);
  });

  it("checks every redirect hop", async () => {
    site.route("/go", redirect(site.url("/", "internal.test")));
    await expect(site.http.get(site.url("/go"))).rejects.toEqual(refuses("address"));
    site.route("/meta", redirect(site.url("/", "169.254.169.254")));
    await expect(site.http.get(site.url("/meta"))).rejects.toEqual(refuses("address"));
    site.route("/loop", redirect("/loop"));
    await expect(site.http.get(site.url("/loop"))).rejects.toEqual(refuses("redirects"));
  });

  it("limits type, size, unpacked size and time", async () => {
    site.route("/pdf", send("%PDF", "application/pdf"));
    await expect(site.http.get(site.url("/pdf"))).rejects.toEqual(refuses("type"));
    site.route("/big", send("x".repeat(2000)));
    await expect(site.http.get(site.url("/big"), { maxBytes: 1000 })).rejects.toEqual(
      refuses("size"),
    );
    site.route("/bomb", (res) => {
      res.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip" });
      res.end(gzipSync("x".repeat(100_000)));
    });
    await expect(site.http.get(site.url("/bomb"), { maxBytes: 1000 })).rejects.toEqual(
      refuses("size"),
    );
    site.route("/slow", () => {});
    await expect(site.http.get(site.url("/slow"), { timeoutMs: 200 })).rejects.toEqual(
      refuses("timeout"),
    );
  });

  it("reads a compressed page in its declared charset", async () => {
    site.route("/fa", (res) => {
      res.writeHead(200, {
        "content-type": "text/html; charset=windows-1256",
        "content-encoding": "gzip",
      });
      res.end(gzipSync(Buffer.from([0xd3, 0xe1, 0xc7, 0xe3])));
    });
    expect((await site.http.get(site.url("/fa"))).body).toBe("سلام");
  });
});

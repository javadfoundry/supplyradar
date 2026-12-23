// A local web server standing in for company sites. Every `*.test` name resolves to it, so the
// real client, DNS check included, runs unchanged apart from allowing this one address.
import type { lookup } from "node:dns";
import { readFileSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { createHttpClient, isPublicAddress } from "@/platform/http";

const fixture = (name: string) =>
  readFileSync(new URL(`../fixtures/company-site/${name}`, import.meta.url), "utf8");

export type Route = (res: ServerResponse) => void;

export const send =
  (body: string, type = "text/html; charset=utf-8", status = 200): Route =>
  (res) => {
    res.writeHead(status, { "content-type": type });
    res.end(body);
  };
export const redirect =
  (location: string): Route =>
  (res) => {
    res.writeHead(302, { location });
    res.end();
  };

export async function startSite() {
  const routes = new Map<string, Route>();
  const hits: string[] = [];
  const server = createServer((req, res) => {
    const host = (req.headers.host ?? "").split(":")[0];
    hits.push(`${host}${req.url}`);
    const route = routes.get(`${host}${req.url}`) ?? routes.get(req.url ?? "");
    (route ?? send("", "text/html", 404))(res);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;

  /** `internal.test` answers with a private address, like a rebinding or internal name would. */
  const resolve = ((
    hostname: string,
    _options: unknown,
    callback: (...args: unknown[]) => void,
  ) => {
    const address = hostname === "internal.test" ? "10.0.0.5" : "127.0.0.1";
    callback(null, [{ address, family: 4 }]);
  }) as unknown as typeof lookup;

  const http = createHttpClient({
    userAgent: "SupplyRadarBot/1.0 (+test)",
    ports: [port],
    resolve,
    isAllowed: (a) => a === "127.0.0.1" || isPublicAddress(a),
  });

  return {
    http,
    hits,
    url: (path = "/", host = "sepehr.test") => `http://${host}:${port}${path}`,
    reset() {
      routes.clear();
      hits.length = 0;
      routes.set("/robots.txt", send("User-agent: *\nDisallow: /private/\n", "text/plain"));
      routes.set("/", send(fixture("home.html")));
      routes.set("/contact", send(fixture("contact.html")));
      routes.set("/about", send("<p>درباره ما: تولید پارچه</p>"));
    },
    route: (path: string, handler: Route) => routes.set(path, handler),
    close: () => new Promise((done) => server.close(done)),
  };
}

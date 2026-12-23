// `company-site` connector (INTEGRATIONS §6): a business's own public pages, within robots.txt.
import robotsParser from "robots-parser";
import { FetchRefused, type HttpClient, type Page } from "@/platform/http";

export const BOT_NAME = "SupplyRadarBot";
export const MAX_PAGES = 5;
const MAX_STORED = 1_000_000;

/** Platforms whose terms or login walls make them manual-only. Never fetched, whatever is asked. */
const PLATFORMS =
  /(^|\.)(divar\.ir|sheypoor\.com|instagram\.com|t\.me|telegram\.(me|org)|ble\.ir|eitaa\.com|rubika\.ir|wa\.me|whatsapp\.com|facebook\.com|linkedin\.com|x\.com|twitter\.com|google\.[a-z.]+|digikala\.com|basalam\.com|torob\.com|emalls\.ir)$/;

export type SiteRefusal =
  FetchRefused["code"] | "platform" | "denied" | "robots" | "needs_manual_capture";

export class SiteRefused extends Error {
  constructor(readonly code: SiteRefusal) {
    super(code);
  }
}

export interface SiteOptions {
  http: HttpClient;
  /** Domains the workspace or the operator excluded. */
  deny: readonly string[];
  /** Waits for this host's turn. */
  politely(host: string): Promise<void>;
  signal?: AbortSignal | undefined;
}

export function checkSite(address: string, deny: readonly string[]): URL {
  const url = URL.parse(/^https?:\/\//i.test(address) ? address : `https://${address}`);
  if (!url?.hostname.includes(".")) throw new SiteRefused("url");
  const host = url.hostname
    .toLowerCase()
    .replace(/^www\./, "")
    .replace(/\.$/, "");
  if (PLATFORMS.test(host)) throw new SiteRefused("platform");
  if (deny.some((d) => host === d || host.endsWith(`.${d}`))) throw new SiteRefused("denied");
  return url;
}

const sameSite = (a: URL, b: URL) =>
  a.hostname.replace(/^www\./, "") === b.hostname.replace(/^www\./, "");

const INTERESTING = /contact|about|تماس|درباره|ارتباط/i;

/** Same-site links that look like a contact or about page. */
function contactLinks(page: Page): string[] {
  const base = new URL(page.url);
  const found = new Set<string>();
  for (const [, href = "", label = ""] of page.body.matchAll(
    /<a\b[^>]*?href=["']([^"'#]+)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi,
  )) {
    const url = URL.parse(href, base);
    if (!url || !/^https?:$/.test(url.protocol) || !sameSite(url, base)) continue;
    let path = url.pathname;
    try {
      path = decodeURIComponent(path);
    } catch {
      // Keep it encoded.
    }
    if (INTERESTING.test(path) || INTERESTING.test(label)) found.add(url.href);
  }
  found.delete(base.href);
  return [...found];
}

/** Scripts and styles carry nothing about the business, except structured data. */
const slim = (html: string) =>
  html
    .replace(/<script(?![^>]*ld\+json)[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<svg[\s\S]*?<\/svg>/gi, "");

export async function readSite(address: string, options: SiteOptions) {
  const { http, signal } = options;
  const start = checkSite(address, options.deny);
  let site = start;
  const rules = new Map<string, ReturnType<typeof robotsParser>>();

  /** A missing robots.txt allows everything; one that cannot be read allows nothing. */
  async function robotsFor(url: URL) {
    const known = rules.get(url.origin);
    if (known) return known;
    const file = `${url.origin}/robots.txt`;
    await options.politely(url.host);
    let page: Page;
    try {
      page = await http.get(file, {
        maxBytes: 500_000,
        types: ["text/plain", "text/html", "application/octet-stream", ""],
        signal,
        allow: (hop) => !PLATFORMS.test(hop.hostname),
      });
    } catch (e) {
      if (e instanceof FetchRefused) throw new SiteRefused(e.code);
      throw e;
    }
    if (page.status >= 500 || page.status === 429) throw new SiteRefused("robots");
    // Many sites answer a missing file with an HTML page: that is no rule.
    const robots = robotsParser(file, page.contentType === "text/html" ? "" : page.body);
    rules.set(url.origin, robots);
    return robots;
  }

  /** Why this address may not be read, or nothing when it may. */
  async function objection(url: URL, mayLeave: boolean): Promise<SiteRefused | undefined> {
    try {
      checkSite(url.href, options.deny);
      if (!mayLeave && !sameSite(url, site)) return new SiteRefused("url");
      const robots = await robotsFor(url);
      return robots.isAllowed(url.href, BOT_NAME) === false ? new SiteRefused("robots") : undefined;
    } catch (e) {
      if (e instanceof SiteRefused) return e;
      throw e;
    }
  }

  /** The first page may move the business to another domain; later pages stay on it. */
  async function fetchPage(url: string, mayLeave = false): Promise<Page> {
    let refused: SiteRefused | undefined;
    try {
      await options.politely(new URL(url).host);
      return await http.get(url, {
        signal,
        allow: async (hop) => {
          refused = await objection(hop, mayLeave);
          return !refused;
        },
      });
    } catch (e) {
      if (refused) throw refused;
      if (e instanceof FetchRefused) throw new SiteRefused(e.code);
      throw e;
    }
  }

  const first = await fetchPage(start.href, true);
  if (first.status !== 200) throw new SiteRefused("status");
  site = new URL(first.url);
  const pages = [first];
  for (const link of contactLinks(first).slice(0, MAX_PAGES - 1)) {
    try {
      const page = await fetchPage(link);
      if (page.status === 200) pages.push(page);
    } catch (e) {
      // A forbidden or broken sub-page does not lose the pages already read.
      if (!(e instanceof SiteRefused)) throw e;
    }
  }
  const html = pages
    .map((p) => slim(p.body))
    .join("\n")
    .slice(0, MAX_STORED);
  const visible = html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  // Pages built in the browser arrive empty; nothing is guessed from them.
  if (visible.length < 80 && !html.includes("ld+json")) {
    throw new SiteRefused("needs_manual_capture");
  }
  return { url: first.url, payload: html, pages: pages.length };
}

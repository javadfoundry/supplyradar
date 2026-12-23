// The only client for fetching pages chosen by users or sources (SECURITY.md §5). The address is
// checked inside the DNS lookup the socket uses, so a name cannot change between check and connect.
import { lookup as dnsLookup } from "node:dns";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { brotliDecompressSync, gunzipSync, inflateSync } from "node:zlib";

export class FetchRefused extends Error {
  constructor(
    readonly code:
      | "url"
      | "address"
      | "redirects"
      | "status"
      | "type"
      | "size"
      | "timeout"
      | "network",
  ) {
    super(code);
  }
}

const v4 = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  v4.addSubnet(net, prefix, "ipv4");
}
const v6Global = new BlockList();
v6Global.addSubnet("2000::", 3, "ipv6");
const v6Special = new BlockList();
v6Special.addSubnet("2001::", 32, "ipv6"); // Teredo
v6Special.addSubnet("2001:db8::", 32, "ipv6");
v6Special.addSubnet("2002::", 16, "ipv6"); // 6to4 can wrap a private IPv4

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !v4.check(address, "ipv4");
  if (family === 6) return v6Global.check(address, "ipv6") && !v6Special.check(address, "ipv6");
  return false;
}

export interface Page {
  url: string;
  status: number;
  contentType: string;
  body: string;
}

export interface HttpOptions {
  userAgent: string;
  /** Tests replace these to reach a local server; production keeps the defaults. */
  isAllowed?: (address: string) => boolean;
  ports?: readonly number[];
  resolve?: typeof dnsLookup;
}

export interface GetOptions {
  maxBytes?: number;
  timeoutMs?: number;
  types?: readonly string[];
  signal?: AbortSignal | undefined;
  /** Called for every hop, so a redirect cannot leave the allowed site or its robots rules. */
  allow?: (url: URL) => Promise<boolean> | boolean;
}

const MAX_REDIRECTS = 5;

export function createHttpClient(options: HttpOptions) {
  const {
    userAgent,
    isAllowed = isPublicAddress,
    ports = [80, 443],
    resolve = dnsLookup,
  } = options;

  const lookup: LookupFunction = (hostname, lookupOptions, callback) => {
    resolve(hostname, { all: true }, (err, addresses) => {
      if (err) return callback(err, "", 4);
      // One private address is enough to refuse: the name is not a plain public site.
      const first = addresses[0];
      if (!first || addresses.some((a) => !isAllowed(a.address))) {
        return callback(new FetchRefused("address"), "", 4);
      }
      if (lookupOptions.all) {
        return (callback as unknown as (e: null, a: typeof addresses) => void)(null, addresses);
      }
      callback(null, first.address, first.family);
    });
  };

  function checkUrl(url: URL) {
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new FetchRefused("url");
    if (url.username || url.password) throw new FetchRefused("url");
    const port = Number(url.port || (url.protocol === "https:" ? 443 : 80));
    if (!ports.includes(port)) throw new FetchRefused("url");
    // A literal address never reaches the lookup.
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (isIP(host) && !isAllowed(host)) throw new FetchRefused("address");
  }

  const open = (url: URL, signal: AbortSignal) =>
    new Promise<IncomingMessage>((done, fail) => {
      const send = url.protocol === "https:" ? httpsRequest : httpRequest;
      const req = send(url, {
        // No pooled connection: each request resolves and is checked.
        agent: false,
        lookup,
        signal,
        headers: {
          "user-agent": userAgent,
          accept: "text/html,text/plain;q=0.9",
          "accept-encoding": "gzip, br, deflate",
          "accept-language": "fa,en;q=0.8",
        },
      });
      req.on("response", done);
      req.on("error", fail);
      req.end();
    });

  async function body(res: IncomingMessage, maxBytes: number): Promise<Buffer> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of res) {
      size += (chunk as Buffer).length;
      if (size > maxBytes) throw new FetchRefused("size");
      chunks.push(chunk as Buffer);
    }
    const data = Buffer.concat(chunks);
    const encoding = res.headers["content-encoding"];
    const limit = { maxOutputLength: maxBytes };
    try {
      if (encoding === "gzip") return gunzipSync(data, limit);
      if (encoding === "br") return brotliDecompressSync(data, limit);
      if (encoding === "deflate") return inflateSync(data, limit);
    } catch {
      throw new FetchRefused("size");
    }
    return data;
  }

  function decode(data: Buffer, header: string): string {
    const declared =
      /charset=["']?([\w-]+)/i.exec(header)?.[1] ??
      /<meta[^>]+charset=["']?([\w-]+)/i.exec(data.toString("latin1", 0, 2048))?.[1] ??
      "utf-8";
    try {
      return new TextDecoder(declared).decode(data);
    } catch {
      return new TextDecoder().decode(data);
    }
  }

  return {
    async get(address: string, get: GetOptions = {}): Promise<Page> {
      const { maxBytes = 2_000_000, timeoutMs = 15_000, types = ["text/html", "text/plain"] } = get;
      const deadline = AbortSignal.timeout(timeoutMs);
      const signal = get.signal ? AbortSignal.any([get.signal, deadline]) : deadline;
      let url = URL.parse(address);
      try {
        for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
          if (!url) throw new FetchRefused("url");
          checkUrl(url);
          if (get.allow && !(await get.allow(url))) throw new FetchRefused("url");
          const res = await open(url, signal);
          const status = res.statusCode ?? 0;
          const location = res.headers.location;
          if (status >= 300 && status < 400 && location) {
            res.destroy();
            url = URL.parse(location, url);
            continue;
          }
          const header = res.headers["content-type"] ?? "";
          const contentType = header.split(";")[0]?.trim().toLowerCase() ?? "";
          if (status !== 200) {
            res.destroy();
            return { url: url.href, status, contentType, body: "" };
          }
          if (!types.includes(contentType)) {
            res.destroy();
            throw new FetchRefused("type");
          }
          const data = await body(res, maxBytes);
          return { url: url.href, status, contentType, body: decode(data, header) };
        }
        throw new FetchRefused("redirects");
      } catch (e) {
        if (e instanceof FetchRefused) throw e;
        if (get.signal?.aborted) throw e;
        if (deadline.aborted) throw new FetchRefused("timeout");
        const cause = (e as { cause?: unknown }).cause;
        if (cause instanceof FetchRefused) throw cause;
        throw new FetchRefused("network");
      }
    },
  };
}
export type HttpClient = ReturnType<typeof createHttpClient>;

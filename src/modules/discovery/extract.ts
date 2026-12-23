// Deterministic extraction (DISCOVERY-ENGINE §5.1). Pure: every value carries where it came from.
import { type ContactKind, normalizeContact } from "@/platform/contact";
import { normalizeName, toAsciiDigits } from "@/platform/text";

export const EXTRACTOR_VERSION = 1;

export interface Evidence {
  field: string;
  value: string;
  start: number;
  end: number;
  snippet: string;
}
export interface Extracted {
  name: string;
  type: string;
  cityCode: string | null;
  address: string | null;
  contacts: { kind: ContactKind; value: string; norm: string }[];
  products: string[];
  evidence: Evidence[];
}
export interface ExtractContext {
  cities: { code: string; name: string }[];
  /** Product names and synonyms to look for. */
  terms: string[];
}

/** Same length as the input, so offsets stay valid: digits to ASCII, Arabic letters to Persian. */
export const readable = (text: string) =>
  toAsciiDigits(text).replace(/[يى]/g, "ی").replace(/ك/g, "ک");

const TYPE_SIGNALS: [string, RegExp][] = [
  ["manufacturer", /تولیدی|کارخانه|تولید\s?‌?کننده|تولیدکننده|کارگاه/],
  ["importer", /وارد\s?‌?کننده|واردکننده|واردات/],
  ["distributor", /پخش|نمایندگی|توزیع/],
  ["wholesaler", /عمده|بنکدار/],
];
const NAME_HINT = /^(شرکت|تولیدی|کارخانه|پخش|فروشگاه|بازرگانی|صنایع|گروه|کارگاه|عمده)/;
// The address may be on the line after its label; the lookahead leaves it matchable again.
const ADDRESS_HINT = /(?:آدرس|نشانی)\s*([:：-])?(?=\s*([^\n]{0,300}(?:\n\s*[^\n]{0,300})?))/g;
const ADDRESS_WORD = /خیابان|بلوار|کوچه|پلاک|میدان|شهرک|پاساژ|بازار|طبقه|جاده|کیلومتر|روبرو|نبش/;
/** "Shop:", "central office:" and the like, between the label and the address itself. */
const SUB_LABEL = /^(?:مغازه|فروشگاه|کارگاه|دفتر|کارخانه)[^:：]{0,20}[:：]\s*/;
/** Provinces that are not the name of a city anyone means; the city usually follows. */
const PROVINCE_ONLY = new Set(["فارس", "البرز", "گیلان", "مازندران", "خوزستان", "هرمزگان"]);

/** Towns named like everyday words (scarf, owners, light): believed only inside an address. */
const COMMON_WORDS = new Set(["شال", "داران", "نور", "بهار", "جم"]);

/** The first labelled line that reads like an address, not like a form field or a heading. */
function labelledAddress(text: string, cities: ExtractContext["cities"]) {
  for (const match of text.matchAll(ADDRESS_HINT)) {
    const value =
      (match[2] ?? "")
        .split("\n")
        .map((line) => line.trim().replace(SUB_LABEL, "").trim())
        .find(Boolean) ?? "";
    const looksLike =
      ADDRESS_WORD.test(value) || cities.some((c) => value.startsWith(readable(c.name)));
    // A colon says "what follows is the address"; without one the words must say so.
    if (value.length >= 5 && (looksLike || match[1] === ":" || match[1] === "：")) {
      return { value, start: match.index, end: text.indexOf(value, match.index) + value.length };
    }
  }
}

const entity = (code: number) => (code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : " ");

/** The name a company gives its own site: `og:site_name`, else the start of the title. */
export function siteName(html: string): string | undefined {
  const og =
    /<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i.exec(html)?.[1] ??
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:site_name["']/i.exec(html)?.[1];
  const title = /<title[^>]*>([^<]+)<\/title>/i.exec(html)?.[1];
  const name = decode(og ?? title ?? "")
    .split(/\s[-–—]\s|[|•،,:]/)[0]
    ?.replace(/^\s*فروشگاه (?:اینترنتی|آنلاین)\s+/, "")
    .trim()
    .slice(0, 120);
  return name && name.length >= 2 ? name : undefined;
}

const decode = (text: string) =>
  text
    .replace(/&#(\d+);/g, (_, n: string) => entity(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => entity(Number.parseInt(n, 16)))
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");

const stripTags = (html: string) =>
  decode(html)
    .replace(/<(script|style|select)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<a\b[^>]*href=["'](?:tel|mailto):([^"']+)["'][^>]*>/gi, " $1 ")
    .replace(
      /<a\b[^>]*href=["'](https?:\/\/(?:www\.)?(?:instagram\.com|t\.me|ble\.ir|eitaa\.com|rubika\.ir|wa\.me|api\.whatsapp\.com)\/[^"']+)["'][^>]*>/gi,
      " $1 ",
    )
    .replace(/<\/(p|div|li|h\d|tr)>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/[ \t]+/g, " ");

const ORGANIZATION = /Organization|LocalBusiness|Store|Corporation/;

/** Organization name, phone and address from JSON-LD blocks. */
function jsonLd(html: string): { name?: string; telephone?: string; address?: string } {
  for (const [, block] of html.matchAll(
    /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    try {
      const data: unknown = JSON.parse(block ?? "");
      const graph = (data as { "@graph"?: unknown })?.["@graph"];
      for (const item of [data, graph].flat()) {
        const node = item as Record<string, unknown> | undefined;
        if (!node || !ORGANIZATION.test(String(node["@type"]))) continue;
        const address = node.address as Record<string, unknown> | string | undefined;
        const line =
          typeof address === "object"
            ? [address.addressRegion, address.addressLocality, address.streetAddress]
                .filter(Boolean)
                .join("، ")
            : address;
        return {
          ...(typeof node.name === "string" ? { name: node.name } : {}),
          ...(typeof node.telephone === "string" ? { telephone: node.telephone } : {}),
          ...(line ? { address: line } : {}),
        };
      }
    } catch {
      // Broken structured data is common; the visible text is still read.
    }
  }
  return {};
}

const PATTERNS: { kind: ContactKind; regex: RegExp }[] = [
  { kind: "email", regex: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g },
  {
    kind: "instagram",
    regex:
      /(?:instagram\.com\/|(?:اینستاگرام|اینستا|instagram)\s*[:：]\s*@?(?!https?:|www\.))([a-z0-9_.]{3,60})/gi,
  },
  {
    kind: "telegram",
    regex:
      /(?:(?:t|telegram)\.me\/|(?:تلگرام|telegram)\s*[:：]\s*@?(?!https?:|www\.))([a-z0-9_]{4,60})/gi,
  },
  { kind: "bale", regex: /ble\.ir\/([a-z0-9_]{3,60})/gi },
  { kind: "eitaa", regex: /eitaa\.com\/([a-z0-9_]{3,60})/gi },
  {
    kind: "rubika",
    // `joing`/`joinc` links are invitations to a group or channel, not a name.
    regex:
      /(?:rubika\.ir\/(?!join)|(?:روبیکا|rubika)\s*[:：]\s*@?(?!https?:|www\.|rubika\.))([a-z0-9_]{4,60})/gi,
  },
  { kind: "website", regex: /(?:https?:\/\/|www\.)[^\s<>"'،]+/gi },
  // Mobile, landline with area code, +98 / 0098 forms.
  {
    kind: "phone",
    regex: /(?<![\w+])(?:\+|00)?(?:98)?[\s-]?\(?0?\d{2,3}\)?(?:[\s-]?\d){7,8}(?!\d)/g,
  },
];
const SOCIAL_HOST =
  /instagram\.com|t\.me|telegram\.me|ble\.ir|eitaa\.com|rubika\.ir|wa\.me|api\.whatsapp\.com/i;

/**
 * A WhatsApp number is also a phone number, so these add a contact without claiming the text:
 * the phone pattern still reads the same digits. The word must sit right next to the number.
 */
const NUMBER = "((?:\\+|00)?\\d(?:[ -]?\\d){9,13})";
const WHATSAPP = [
  `(?:wa\\.me/|api\\.whatsapp\\.com/send/?\\?phone=)${NUMBER}`,
  `(?:واتس ?\u200c?اپ|whats ?app)(?: و تلگرام)?[ \\t:：()–-]{0,5}${NUMBER}`,
  `${NUMBER} ?\\( ?(?:واتس ?\u200c?اپ|whats ?app)`,
].map((source) => new RegExp(source, "gi"));

export function extract(
  input: { payload: string; contentType: string },
  context: ExtractContext,
): Extracted {
  const html = input.contentType === "text/html";
  const structured = html ? jsonLd(input.payload) : {};
  const prefix = [structured.name, structured.telephone, structured.address].filter(Boolean);
  const body = html ? stripTags(input.payload) : input.payload;
  // Only the content is read. The address it came from may be a listing site or a shared channel.
  const text = readable([...prefix, body].join("\n"));
  const evidence: Evidence[] = [];
  const add = (field: string, value: string, start: number, end: number) => {
    const snippet = text.slice(Math.max(0, start - 40), Math.min(text.length, end + 40)).trim();
    evidence.push({ field, value, start, end, snippet });
  };

  const contacts: Extracted["contacts"] = [];
  const taken: [number, number][] = [];
  for (const { kind, regex } of PATTERNS) {
    for (const match of text.matchAll(regex)) {
      const start = match.index;
      const end = start + match[0].length;
      if (taken.some(([a, b]) => start < b && end > a)) continue;
      let value = (match[1] ?? match[0]).replace(/[.)\]]+$/, "").trim();
      let actual: ContactKind = kind;
      if (kind === "website" && SOCIAL_HOST.test(value)) continue;
      if (kind === "phone" && /کد\s?‌?پستی[^\d]{0,10}$/.test(text.slice(0, start))) continue;
      const norm = normalizeContact(actual, value);
      if (!norm) continue;
      if (actual === "phone" && norm.startsWith("+989")) actual = "mobile";
      if (actual === "mobile" || actual === "phone") value = value.replace(/\s+/g, " ");
      taken.push([start, end]);
      if (!contacts.some((c) => c.kind === actual && c.norm === norm)) {
        contacts.push({ kind: actual, value, norm });
        add(actual, value, start, end);
      }
    }
  }

  for (const regex of WHATSAPP) {
    for (const match of text.matchAll(regex)) {
      const digits = match[1] ?? "";
      // Links carry the country code without a plus.
      const norm = normalizeContact("whatsapp", /^98\d{10}$/.test(digits) ? `+${digits}` : digits);
      if (!norm || contacts.some((c) => c.kind === "whatsapp" && c.norm === norm)) continue;
      const end = match.index + match[0].length;
      contacts.push({ kind: "whatsapp", value: digits, norm });
      add("whatsapp", digits, match.index, end);
      if (!contacts.some((c) => c.norm === norm && (c.kind === "mobile" || c.kind === "phone"))) {
        const kind = norm.startsWith("+989") ? "mobile" : "phone";
        contacts.push({ kind, value: digits, norm });
        add(kind, digits, match.index, end);
      }
    }
  }

  const lines: { text: string; start: number }[] = [];
  let offset = 0;
  for (const line of text.split("\n")) {
    lines.push({ text: line, start: offset });
    offset += line.length + 1;
  }
  const clean = (line: string) =>
    line
      .replace(/https?:\/\/\S+/g, "")
      .replace(/^[\s\p{P}\p{S}]+|[\s\p{P}\p{S}]+$/gu, "")
      .slice(0, 120)
      .trim();
  const candidates = lines
    .map((l) => ({ ...l, value: clean(l.text) }))
    .filter((l) => l.value.length >= 3 && /\p{L}/u.test(l.value));
  const named = structured.name
    ? { value: structured.name.slice(0, 120), start: 0, text: structured.name }
    : (candidates.find((l) => NAME_HINT.test(l.value)) ?? candidates[0]);
  // A line usually continues with other details after a separator.
  const name = named ? (named.value.split(/[|•\n]|\s-\s|[،,:]\s/)[0]?.trim() ?? "") : "";
  if (named && name) add("name", name, named.start, named.start + named.text.length);

  let type = "other";
  for (const [candidate, regex] of TYPE_SIGNALS) {
    const match = regex.exec(text);
    if (match) {
      type = candidate;
      add("type", candidate, match.index, match.index + match[0].length);
      break;
    }
  }

  let address: string | null = null;
  const labelled = labelledAddress(text, context.cities);
  if (labelled) {
    address = labelled.value;
    add("address", address, labelled.start, labelled.end);
  } else if (structured.address) {
    address = structured.address;
    add("address", address, 0, address.length);
  }

  // A city is a whole word; the address is searched first, then the rest.
  let cityCode: string | null = null;
  const boundary = (s: string) => ` ${s.replace(/[\s\p{P}]+/gu, " ")} `;
  const inAddress = address ? readable(address) : "";
  for (const where of [inAddress, text]) {
    const haystack = boundary(where);
    let best: { code: string; name: string; at: number } | undefined;
    for (const city of context.cities) {
      if (PROVINCE_ONLY.has(city.name)) continue;
      if (where !== inAddress && COMMON_WORDS.has(city.name)) continue;
      const position = haystack.indexOf(` ${readable(city.name)} `);
      // The earliest mention wins; at the same place, the longer name.
      if (position < 0) continue;
      if (
        !best ||
        position < best.at ||
        (position === best.at && city.name.length > best.name.length)
      ) {
        best = { code: city.code, name: city.name, at: position };
      }
    }
    if (best) {
      cityCode = best.code;
      const index = text.indexOf(readable(best.name));
      if (index >= 0) add("city", best.name, index, index + best.name.length);
      break;
    }
  }

  const products: string[] = [];
  const lower = text.toLowerCase();
  for (const term of context.terms) {
    const index = lower.indexOf(readable(term).toLowerCase());
    if (index >= 0 && normalizeName(term) && !products.includes(term)) {
      products.push(term);
      add("product", term, index, index + term.length);
    }
  }

  return { name, type, cityCode, address, contacts, products, evidence };
}

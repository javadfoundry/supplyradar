/** Contact-value match keys (DATABASE.md §6). `null` = not normalizable; the raw value is kept. */
import { parsePhoneNumberFromString } from "libphonenumber-js/max";
import { toAsciiDigits } from "./text";

export const CONTACT_KINDS = [
  "mobile",
  "phone",
  "whatsapp",
  "telegram",
  "bale",
  "eitaa",
  "rubika",
  "email",
  "website",
  "instagram",
  "other",
] as const;
export type ContactKind = (typeof CONTACT_KINDS)[number];

/** E.164, region IR, with `;ext=` when there is an extension. */
export function normalizePhone(raw: string): string | null {
  const phone = parsePhoneNumberFromString(toAsciiDigits(raw).trim(), "IR");
  if (!phone?.isValid()) return null;
  return phone.ext ? `${phone.number};ext=${phone.ext}` : phone.number;
}

/** Hosts where the path, not the domain, identifies a business. */
const SHARED_HOSTS =
  /^(instagram\.com|t\.me|telegram\.me|ble\.ir|eitaa\.com|rubika\.ir|wa\.me|linktr\.ee)$/;

function parseUrl(raw: string): URL | null {
  const value = raw.trim();
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    return url.hostname.includes(".") ? url : null;
  } catch {
    return null;
  }
}

/** Domain without `www.`; on shared hosts the first path segment is part of the key. */
export function normalizeWebsite(raw: string): string | null {
  const url = parseUrl(raw);
  if (!url) return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (!SHARED_HOSTS.test(host)) return host;
  const segment = url.pathname.split("/").filter(Boolean)[0];
  return segment ? `${host}/${segment.toLowerCase()}` : null;
}

/** Handle without `@` or URL prefix. */
export function normalizeHandle(raw: string): string | null {
  const handle = raw
    .trim()
    .replace(
      /^(https?:\/\/)?(www\.)?(instagram\.com|t\.me|telegram\.me|ble\.ir|eitaa\.com|rubika\.ir)\//i,
      "",
    )
    .replace(/^@/, "")
    .split(/[/?#]/)[0]
    ?.toLowerCase();
  return handle && /^[a-z0-9_.]{2,64}$/.test(handle) ? handle : null;
}

export function normalizeContact(kind: ContactKind, raw: string): string | null {
  switch (kind) {
    case "mobile":
    case "phone":
    case "whatsapp":
      return normalizePhone(raw);
    case "telegram":
    case "bale":
    case "eitaa":
    case "rubika":
      return normalizePhone(raw) ?? normalizeHandle(raw);
    case "instagram":
      return normalizeHandle(raw);
    case "email": {
      const email = raw.trim().toLowerCase();
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
    }
    case "website":
      return normalizeWebsite(raw);
    case "other":
      return null;
  }
}

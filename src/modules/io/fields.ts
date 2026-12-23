// Columns of an import file, automatic mapping, and per-row validation. Pure functions.
import { type MessageKey, t } from "@/i18n";
import { SUPPLIER_TYPES } from "@/modules/suppliers/contract";
import { type ContactKind, normalizeContact } from "@/platform/contact";
import { matchName, normalizeName } from "@/platform/text";
import type { ImportKind } from "./contract";

export const SUPPLIER_FIELDS = [
  "name",
  "legalName",
  "type",
  "mobile",
  "phone",
  "email",
  "website",
  "instagram",
  "telegram",
  "province",
  "city",
  "address",
  "tags",
  "description",
] as const;
export const PRODUCT_FIELDS = ["name", "category", "unit", "description"] as const;
export type SupplierField = (typeof SUPPLIER_FIELDS)[number];

export const fieldsOf = (kind: ImportKind): readonly string[] =>
  kind === "suppliers" ? SUPPLIER_FIELDS : PRODUCT_FIELDS;
export const fieldLabel = (field: string) => t(`io.field.${field}` as MessageKey);

/** A header matches a field by its Persian label or its English key. */
export function autoMap(kind: ImportKind, headers: string[]): Record<string, number> {
  const keys = headers.map((h) => normalizeName(h));
  const mapping: Record<string, number> = {};
  for (const field of fieldsOf(kind)) {
    const names = [normalizeName(fieldLabel(field)), field.toLowerCase()];
    const column = keys.findIndex((k) => names.includes(k));
    if (column >= 0) mapping[field] = column;
  }
  return mapping;
}

export const CONTACT_FIELDS = [
  "mobile",
  "phone",
  "email",
  "website",
  "instagram",
  "telegram",
] as const satisfies readonly ContactKind[];
/** One contact of these kinds belongs to one supplier. */
export const UNIQUE_KINDS: readonly string[] = ["mobile", "phone", "email", "website"];

export interface ImportContact {
  kind: ContactKind;
  value: string;
  norm: string | null;
}
export interface SupplierRow {
  name: string;
  nameNorm: string;
  nameMatch: string;
  legalName?: string;
  type: string;
  description?: string;
  province?: string;
  city?: string;
  address?: string;
  tags: string[];
  contacts: ImportContact[];
}
export interface ProductRow {
  name: string;
  nameNorm: string;
  category?: string;
  unit?: string;
  description?: string;
}
export interface RowIssue {
  field: string;
  /** "invalid_contact" is a warning: the value is kept as typed. */
  code:
    | "required"
    | "too_long"
    | "invalid_type"
    | "invalid_contact"
    | "unknown_city"
    | "unknown_category";
}
export const isBlocking = (issue: RowIssue) =>
  issue.code === "required" || issue.code === "too_long" || issue.code === "invalid_type";

const LIMITS: Record<string, number> = {
  name: 160,
  legalName: 200,
  description: 4000,
  province: 100,
  city: 100,
  address: 500,
  category: 120,
  unit: 40,
};
const split = (v: string) =>
  v
    .split(/[،,;|\n]/)
    .map((x) => x.trim())
    .filter(Boolean);

/** Reads the mapped cells and checks their lengths. */
function cells(fields: readonly string[], mapping: Record<string, number>, raw: string[]) {
  const values: Record<string, string> = {};
  const issues: RowIssue[] = [];
  for (const field of fields) {
    const column = mapping[field];
    const value = column === undefined ? "" : (raw[column] ?? "").trim();
    if (!value) continue;
    if (value.length > (LIMITS[field] ?? 2000)) issues.push({ field, code: "too_long" });
    else values[field] = value;
  }
  if (!values.name || values.name.length < 2) {
    if (!issues.some((i) => i.field === "name")) issues.push({ field: "name", code: "required" });
  }
  return { values, issues };
}

function parseType(value: string | undefined): string | null {
  if (!value) return "other";
  const key = normalizeName(value);
  return (
    SUPPLIER_TYPES.find(
      (type) => type === key || normalizeName(t(`supplierType.${type}`)) === key,
    ) ?? null
  );
}

export function parseSupplierRow(mapping: Record<string, number>, raw: string[]) {
  const { values, issues } = cells(SUPPLIER_FIELDS, mapping, raw);
  const type = parseType(values.type);
  if (type === null) issues.push({ field: "type", code: "invalid_type" });
  const contacts: ImportContact[] = [];
  for (const kind of CONTACT_FIELDS) {
    for (const value of split(values[kind] ?? "").slice(0, 10)) {
      const norm = normalizeContact(kind, value);
      if (!norm) issues.push({ field: kind, code: "invalid_contact" });
      if (value.length > 200) continue;
      if (!contacts.some((c) => c.kind === kind && (c.norm ?? c.value) === (norm ?? value))) {
        contacts.push({ kind, value, norm });
      }
    }
  }
  const name = values.name ?? "";
  const { legalName, description, province, city, address } = values;
  const row: SupplierRow = {
    name,
    nameNorm: normalizeName(name),
    nameMatch: matchName(name),
    type: type ?? "other",
    tags: split(values.tags ?? "")
      .filter((x) => x.length <= 40)
      .slice(0, 30),
    contacts,
    ...(legalName ? { legalName } : {}),
    ...(description ? { description } : {}),
    ...(province ? { province } : {}),
    ...(city ? { city } : {}),
    ...(address ? { address } : {}),
  };
  return { row, issues };
}

export function parseProductRow(mapping: Record<string, number>, raw: string[]) {
  const { values, issues } = cells(PRODUCT_FIELDS, mapping, raw);
  const name = values.name ?? "";
  const { category, unit, description } = values;
  const row: ProductRow = {
    name,
    nameNorm: normalizeName(name),
    ...(category ? { category } : {}),
    ...(unit ? { unit } : {}),
    ...(description ? { description } : {}),
  };
  return { row, issues };
}

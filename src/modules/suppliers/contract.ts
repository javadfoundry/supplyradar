import { z } from "zod";
import { CONTACT_KINDS } from "@/platform/contact";

export const SUPPLIER_TYPES = [
  "wholesaler",
  "manufacturer",
  "distributor",
  "importer",
  "retailer_wholesale",
  "other",
] as const;
export const SUPPLIER_STATUSES = ["active", "inactive", "blacklisted"] as const;
export const SUPPLIER_SORTS = ["updated", "created", "name"] as const;
export const SUPPLIER_PAGE_SIZE = 25;

const blank = (v: unknown) => v === undefined || v === null || String(v).trim() === "";
const optionalText = (max: number) =>
  z.preprocess((v) => (blank(v) ? undefined : v), z.string().trim().max(max).optional());
const optionalId = z.preprocess((v) => (blank(v) ? undefined : v), z.uuid().optional());
const cityCode = z.string().regex(/^\d{1,12}$/);
const optionalCity = z.preprocess((v) => (blank(v) ? undefined : v), cityCode.optional());

const core = {
  name: z.string().trim().min(2).max(160),
  legalName: optionalText(200),
  type: z.enum(SUPPLIER_TYPES),
  description: optionalText(4000),
  assigneeId: optionalId,
};

export const supplierCreateInput = z.object({
  ...core,
  mobile: optionalText(40),
  phone: optionalText(40),
  website: optionalText(200),
  cityCode: optionalCity,
  /** Set after the user has seen the duplicate warning. */
  allowDuplicates: z.boolean().default(false),
});
export type SupplierCreateInput = z.input<typeof supplierCreateInput>;

export const supplierUpdateInput = z
  .object({
    ...core,
    id: z.uuid(),
    status: z.enum(SUPPLIER_STATUSES),
    doNotContact: z.boolean().default(false),
    doNotContactReason: optionalText(500),
    categoryIds: z.array(z.uuid()).max(30).default([]),
    tags: z.array(z.string().trim().min(1).max(40)).max(30).default([]),
  })
  .refine((v) => !v.doNotContact || v.doNotContactReason, {
    path: ["doNotContactReason"],
    message: "a reason is required",
  });
export type SupplierUpdateInput = z.input<typeof supplierUpdateInput>;

export const contactInput = z.object({
  supplierId: z.uuid(),
  kind: z.enum(CONTACT_KINDS),
  value: z.string().trim().min(2).max(200),
  label: optionalText(60),
  isPrimary: z.preprocess((v) => v === true || v === "on", z.boolean()),
});
export type ContactInput = z.input<typeof contactInput>;

export const addressInput = z
  .object({
    supplierId: z.uuid(),
    cityCode: optionalCity,
    addressText: optionalText(500),
    postalCode: optionalText(20),
  })
  .refine((v) => v.cityCode || v.addressText, { path: ["addressText"], message: "empty address" });
export type AddressInput = z.input<typeof addressInput>;

export const offeringInput = z.object({
  supplierId: z.uuid(),
  productId: optionalId,
  text: z.string().trim().min(2).max(200),
  notes: optionalText(1000),
});
export type OfferingInput = z.input<typeof offeringInput>;

export const supplierItemInput = z.object({ supplierId: z.uuid(), itemId: z.uuid() });
export const supplierIdInput = z.object({ supplierId: z.uuid() });

/** The list page's query string. Anything invalid is ignored. */
export const supplierFilter = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  status: z.enum(SUPPLIER_STATUSES).optional().catch(undefined),
  type: z.enum(SUPPLIER_TYPES).optional().catch(undefined),
  cityCode: cityCode.optional().catch(undefined),
  categoryId: z.uuid().optional().catch(undefined),
  assigneeId: z.uuid().optional().catch(undefined),
  archived: z.enum(["1"]).optional().catch(undefined),
  sort: z.enum(SUPPLIER_SORTS).catch("updated"),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});
export type SupplierFilter = z.infer<typeof supplierFilter>;

import { z } from "zod";
import { toAsciiDigits } from "@/platform/text";

export const PROJECT_STATUSES = ["draft", "active", "paused", "done"] as const;
export const SUPPLIER_TYPES = [
  "wholesaler",
  "manufacturer",
  "distributor",
  "importer",
  "retailer_wholesale",
  "other",
] as const;

const blank = (v: unknown) => v === undefined || v === null || String(v).trim() === "";
const optionalText = (max: number) =>
  z.preprocess((v) => (blank(v) ? undefined : v), z.string().trim().max(max).optional());
/** Form numbers may arrive with Persian digits. */
const optionalNumber = (schema: z.ZodNumber) =>
  z.preprocess(
    (v) => (blank(v) ? undefined : Number(toAsciiDigits(String(v).trim()))),
    schema.optional(),
  );
const optionalDate = z.preprocess((v) => (blank(v) ? undefined : v), z.iso.date().optional());
const optionalId = z.preprocess((v) => (blank(v) ? undefined : v), z.uuid().optional());

export const criteriaInput = z.object({
  notes: optionalText(2000),
  supplierTypes: z.array(z.enum(SUPPLIER_TYPES)).default([]),
  shipsToOtherCities: z.boolean().default(false),
  maxMinimumOrder: optionalNumber(z.number().positive().max(1_000_000_000_000)),
});

export const projectInput = z.object({
  title: z.string().trim().min(2).max(160),
  description: optionalText(4000),
  targetSupplierCount: optionalNumber(z.number().int().positive().max(100_000)),
  dueAt: optionalDate,
  ownerId: optionalId,
  criteria: criteriaInput,
});
export type ProjectInput = z.input<typeof projectInput>;
export const projectUpdateInput = projectInput.extend({
  id: z.uuid(),
  status: z.enum(PROJECT_STATUSES),
});
export type ProjectUpdateInput = z.input<typeof projectUpdateInput>;

export const projectProductInput = z
  .object({
    projectId: z.uuid(),
    productId: optionalId,
    name: optionalText(120),
    unit: optionalText(40),
    estQuantity: optionalNumber(z.number().positive().max(1_000_000_000_000)),
    notes: optionalText(1000),
  })
  .refine((v) => v.productId || v.name, { path: ["name"], message: "name or product required" });
export type ProjectProductInput = z.input<typeof projectProductInput>;
export const projectItemInput = z.object({ projectId: z.uuid(), itemId: z.uuid() });
export const projectCityInput = z.object({
  projectId: z.uuid(),
  cityCode: z.string().regex(/^\d{1,12}$/),
});
export const projectIdInput = z.object({ projectId: z.uuid() });

/** `?status=` of the list page. */
export const projectFilter = z.object({
  status: z
    .enum([...PROJECT_STATUSES, "archived"])
    .optional()
    .catch(undefined),
});
export type ProjectFilter = z.infer<typeof projectFilter>;

import { z } from "zod";
import { toAsciiDigits } from "@/platform/text";

const blank = (v: unknown) => v === undefined || v === null || String(v).trim() === "";
const optionalText = (max: number) =>
  z.preprocess((v) => (blank(v) ? undefined : v), z.string().trim().max(max).optional());
/** Accepts Persian digits and thousands separators. */
const toNumber = (v: unknown) =>
  Number(
    toAsciiDigits(String(v))
      .replace(/[,٬\s]/g, "")
      .replace("٫", "."),
  );
const number = (schema: z.ZodNumber) =>
  z.preprocess((v) => (blank(v) ? undefined : toNumber(v)), schema);
const optionalNumber = (schema: z.ZodNumber) =>
  z.preprocess((v) => (blank(v) ? undefined : toNumber(v)), schema.optional());
const optionalDate = z.preprocess((v) => (blank(v) ? undefined : v), z.iso.date().optional());

export const quoteInput = z
  .object({
    projectId: z.uuid(),
    supplierId: z.uuid(),
    projectProductId: z.preprocess((v) => (blank(v) ? undefined : v), z.uuid().optional()),
    productName: optionalText(160),
    unit: optionalText(40),
    /** In the workspace's display currency; stored as Rial. */
    unitPrice: number(z.number().positive().max(100_000_000_000_000)),
    minOrderQty: optionalNumber(z.number().positive().max(1_000_000_000_000)),
    leadTimeDays: optionalNumber(z.number().int().min(0).max(3650)),
    validUntil: optionalDate,
    receivedAt: optionalDate,
    paymentTerms: optionalText(300),
    notes: optionalText(1000),
  })
  .refine((v) => v.projectProductId || (v.productName && v.unit), {
    path: ["productName"],
    message: "a project product, or a name and unit",
  });
export type QuoteInput = z.input<typeof quoteInput>;
export const quoteIdInput = z.object({ id: z.uuid() });

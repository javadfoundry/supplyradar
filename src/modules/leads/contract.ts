import { z } from "zod";
import { SUPPLIER_TYPES } from "@/modules/suppliers/contract";

export const LEAD_STATUSES = [
  "needs_review",
  "possible_duplicate",
  "approved",
  "rejected",
  "merged",
] as const;
export const REJECT_REASONS = [
  "not_supplier",
  "irrelevant",
  "retail",
  "no_contact",
  "other",
] as const;
export const LEAD_PAGE_SIZE = 25;

const blank = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const optional = <T extends z.ZodType>(schema: T) => z.preprocess(blank, schema.optional());
const flag = z.preprocess((v) => v === true || v === "on", z.boolean());

export const leadFilter = z.object({
  status: z.enum(LEAD_STATUSES).catch("needs_review"),
  campaignId: z.uuid().optional().catch(undefined),
  projectId: z.uuid().optional().catch(undefined),
  q: z.string().trim().max(100).optional().catch(undefined),
  hasPhone: z.enum(["1"]).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});
export type LeadFilter = z.infer<typeof leadFilter>;

export const leadIdInput = z.object({ leadId: z.uuid() });
export const approveInput = z.object({
  leadId: z.uuid(),
  projectId: optional(z.uuid()),
  allowSimilarName: flag,
});
export const rejectInput = z.object({
  leadIds: z.array(z.uuid()).min(1).max(100),
  reason: z.enum(REJECT_REASONS),
  note: optional(z.string().trim().max(500)),
});
export const leadUpdateInput = z.object({
  leadId: z.uuid(),
  name: z.string().trim().min(2).max(160),
  type: z.enum(SUPPLIER_TYPES),
  cityCode: optional(z.string().regex(/^\d{1,12}$/)),
  address: optional(z.string().trim().max(500)),
});
export const duplicateInput = z.object({ leadId: z.uuid(), otherId: z.uuid() });

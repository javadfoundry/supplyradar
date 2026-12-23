import { z } from "zod";
import type { CampaignConfig } from "@/db/schema/discovery";
import { SUPPLIER_TYPES } from "@/modules/suppliers/contract";

export type { CampaignConfig };
export const CAMPAIGN_TYPES = SUPPLIER_TYPES.filter((t) => t !== "other");
const blank = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const optional = <T extends z.ZodType>(schema: T) => z.preprocess(blank, schema.optional());

export const campaignInput = z.object({
  id: optional(z.uuid()),
  projectId: z.uuid(),
  name: z.string().trim().min(2).max(160),
  /** "product: synonym, synonym" per line. */
  products: z.string().trim().min(2).max(2000),
  supplierTypes: z.array(z.enum(CAMPAIGN_TYPES)).min(1),
  cityCodes: z
    .array(z.string().regex(/^\d{1,12}$/))
    .max(30)
    .default([]),
  maxTasks: z.coerce.number().int().min(1).max(500).default(100),
  maxLeads: z.coerce.number().int().min(1).max(5000).default(500),
});
export type CampaignInput = z.input<typeof campaignInput>;

export const campaignIdInput = z.object({ campaignId: z.uuid() });
export const runIdInput = z.object({ runId: z.uuid() });
export const keywordInput = z.object({
  campaignId: z.uuid(),
  term: z.string().trim().min(2).max(200),
});
export const approvalInput = z.object({ campaignId: z.uuid(), ids: z.array(z.uuid()).max(2000) });

export const captureInput = z
  .object({
    text: z.string().trim().max(100_000).default(""),
    url: optional(
      z
        .url()
        .max(2000)
        .regex(/^https?:\/\//),
    ),
    campaignId: optional(z.uuid()),
  })
  .refine((v) => v.text || v.url, { message: "text or url", path: ["text"] });
export type CaptureInput = z.input<typeof captureInput>;

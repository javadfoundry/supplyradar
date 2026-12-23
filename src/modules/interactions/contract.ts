import { z } from "zod";
import { toAsciiDigits } from "@/platform/text";

export const INTERACTION_KINDS = ["call", "message", "email", "meeting", "visit"] as const;
export const DIRECTIONS = ["outbound", "inbound"] as const;
export const RATING_CRITERIA = ["price", "reliability", "speed", "quality", "shipping"] as const;

const blank = (v: unknown) => v === undefined || v === null || String(v).trim() === "";
const optionalText = (max: number) =>
  z.preprocess((v) => (blank(v) ? undefined : v), z.string().trim().max(max).optional());
/** `<input type="datetime-local">` gives no zone: it is Tehran time (no daylight saving). */
const tehranTime = z.preprocess(
  (v) => (typeof v === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(v) ? `${v}:00+03:30` : v),
  z.coerce.date(),
);
const optionalTime = z.preprocess((v) => (blank(v) ? undefined : v), tehranTime.optional());

export const noteInput = z.object({
  supplierId: z.uuid(),
  body: z.string().trim().min(1).max(4000),
});

export const interactionInput = z.object({
  supplierId: z.uuid(),
  projectId: z.preprocess((v) => (blank(v) ? undefined : v), z.uuid().optional()),
  kind: z.enum(INTERACTION_KINDS),
  direction: z.enum(DIRECTIONS),
  outcome: optionalText(200),
  summary: z.string().trim().min(1).max(4000),
  occurredAt: optionalTime,
});

export const followUpInput = z.object({
  supplierId: z.uuid(),
  title: z.string().trim().min(2).max(200),
  dueAt: tehranTime,
  assigneeId: z.preprocess((v) => (blank(v) ? undefined : v), z.uuid().optional()),
});

export const followUpStatusInput = z.object({
  id: z.uuid(),
  status: z.enum(["open", "done", "cancelled"]),
});

const score = z.preprocess(
  (v) => (typeof v === "string" ? Number(toAsciiDigits(v)) : v),
  z.number().int().min(1).max(5),
);
export const ratingInput = z.object({
  supplierId: z.uuid(),
  price: score,
  reliability: score,
  speed: score,
  quality: score,
  shipping: score,
  comment: optionalText(1000),
});

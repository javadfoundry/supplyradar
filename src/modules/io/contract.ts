import { z } from "zod";

export const IMPORT_KINDS = ["suppliers", "leads", "products"] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];

export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_ROWS = 200_000;
export const MAX_COLUMNS = 60;
export const MAX_CELL = 5_000;
export const FILE_TTL_DAYS = 30;

export const ROW_ACTIONS = ["create", "merge", "skip"] as const;
export type RowAction = (typeof ROW_ACTIONS)[number];

export const batchIdInput = z.object({ batchId: z.uuid() });
export const mappingInput = z.object({
  batchId: z.uuid(),
  mapping: z.record(
    z.string(),
    z
      .number()
      .int()
      .min(0)
      .max(MAX_COLUMNS - 1),
  ),
});
export const rowActionInput = z.object({
  batchId: z.uuid(),
  rowId: z.uuid(),
  action: z.enum(ROW_ACTIONS),
});
export const bulkActionInput = z.object({ batchId: z.uuid(), action: z.enum(ROW_ACTIONS) });
export const exportFormat = z.enum(["xlsx", "csv"]).catch("xlsx");
export type ExportFormat = z.infer<typeof exportFormat>;

// Import use cases called from the UI. The heavy work runs in the worker (process.ts).
import { createHash } from "node:crypto";
import { and, asc, desc, eq, gt, inArray, sql } from "drizzle-orm";
import type { PgBoss } from "pg-boss";
import { files, importBatches, importRows } from "@/db/schema/io";
import { suppliers } from "@/db/schema/suppliers";
import { recordAudit } from "@/modules/audit";
import { enqueue, importQueue } from "@/modules/jobs";
import { assertCan } from "@/platform/authz";
import type { Ctx } from "@/platform/context";
import type { Database, Tx } from "@/platform/db";
import { Conflict, NotFound, ValidationFailed } from "@/platform/errors";
import { uuidv7 } from "@/platform/ids";
import type { StoragePort } from "@/platform/storage";
import { FILE_TTL_DAYS, type ImportKind, MAX_FILE_BYTES, type RowAction } from "./contract";
import { fieldsOf } from "./fields";
import { BadFile, sniffFormat } from "./sheet";

const ROWS_SHOWN = 50;

export type Batch = typeof importBatches.$inferSelect;
export type ImportPhase = "parse" | "validate" | "commit";

export async function lockBatch(tx: Tx, id: string, ...expected: Batch["status"][]) {
  const [batch] = await tx
    .select()
    .from(importBatches)
    .where(eq(importBatches.id, id))
    .for("update");
  if (!batch) throw new NotFound("Import not found");
  if (expected.length && !expected.includes(batch.status)) {
    throw new Conflict("The import is not in the expected state");
  }
  return batch;
}

const queue = (boss: PgBoss, tx: Tx, ctx: Ctx, batchId: string, phase: ImportPhase) =>
  enqueue(
    boss,
    tx,
    ctx,
    importQueue,
    { batchId, phase },
    {
      dedupeKey: `import:${batchId}:${phase}`,
      entity: { type: "import_batch", id: batchId },
    },
  );

export async function uploadImport(
  database: Database,
  boss: PgBoss,
  storage: StoragePort,
  ctx: Ctx,
  input: { kind: ImportKind; name: string; data: Buffer },
): Promise<{ batchId: string }> {
  assertCan(ctx, "import:run");
  if (input.data.length > MAX_FILE_BYTES) throw new ValidationFailed("size");
  let format: "csv" | "xlsx";
  try {
    format = sniffFormat(input.name, input.data);
  } catch (e) {
    if (e instanceof BadFile) throw new ValidationFailed(e.code);
    throw e;
  }
  const fileId = uuidv7();
  const batchId = uuidv7();
  const storageKey = `workspaces/${ctx.workspaceId}/${fileId}`;
  const originalName = input.name.replace(/[\\/\p{Cc}]/gu, "_").slice(-200);
  await storage.put(storageKey, input.data);
  try {
    await database.withWorkspace(ctx, async (tx) => {
      await tx.insert(files).values({
        id: fileId,
        workspaceId: ctx.workspaceId,
        storageKey,
        originalName,
        format,
        size: input.data.length,
        sha256: createHash("sha256").update(input.data).digest("hex"),
        expiresAt: new Date(Date.now() + FILE_TTL_DAYS * 86_400_000),
        uploadedBy: ctx.userId,
      });
      await tx.insert(importBatches).values({
        id: batchId,
        workspaceId: ctx.workspaceId,
        kind: input.kind,
        fileId,
        status: "parsing",
        createdBy: ctx.userId,
      });
      await queue(boss, tx, ctx, batchId, "parse");
      await recordAudit(tx, ctx, {
        action: "import.upload",
        entityType: "import_batch",
        entityId: batchId,
        diff: { kind: input.kind, file: originalName, size: input.data.length },
      });
    });
  } catch (e) {
    await storage.remove(storageKey);
    throw e;
  }
  return { batchId };
}

export async function listImports(database: Database, ctx: Ctx) {
  assertCan(ctx, "import:run");
  return database.withWorkspace(ctx, (tx) =>
    tx
      .select({ batch: importBatches, fileName: files.originalName })
      .from(importBatches)
      .innerJoin(files, eq(files.id, importBatches.fileId))
      .orderBy(desc(importBatches.createdAt))
      .limit(30),
  );
}

/** The batch, a sample of the file, and the rows that need a decision or have a problem. */
export async function getImport(database: Database, ctx: Ctx, batchId: string) {
  assertCan(ctx, "import:run");
  return database.withWorkspace(ctx, async (tx) => {
    const [found] = await tx
      .select({ batch: importBatches, fileName: files.originalName })
      .from(importBatches)
      .innerJoin(files, eq(files.id, importBatches.fileId))
      .where(eq(importBatches.id, batchId));
    if (!found) throw new NotFound("Import not found");
    const rows = (status: "ok" | "pending" | "duplicate" | "error", limit: number) =>
      tx
        .select({ row: importRows, matchedName: suppliers.name })
        .from(importRows)
        .leftJoin(suppliers, eq(suppliers.id, importRows.matchedSupplierId))
        .where(and(eq(importRows.batchId, batchId), eq(importRows.status, status)))
        .orderBy(asc(importRows.rowNo))
        .limit(limit);
    return {
      ...found,
      sample: found.batch.status === "awaiting_mapping" ? await rows("pending", 3) : [],
      duplicates: await rows("duplicate", ROWS_SHOWN),
      errors: await rows("error", ROWS_SHOWN),
    };
  });
}

export async function saveMapping(
  database: Database,
  boss: PgBoss,
  ctx: Ctx,
  batchId: string,
  mapping: Record<string, number>,
) {
  assertCan(ctx, "import:run");
  await database.withWorkspace(ctx, async (tx) => {
    const batch = await lockBatch(tx, batchId, "awaiting_mapping", "awaiting_confirmation");
    const allowed = fieldsOf(batch.kind);
    const columns = batch.headers?.length ?? 0;
    const clean = Object.fromEntries(
      Object.entries(mapping).filter(([f, i]) => allowed.includes(f) && i < columns),
    );
    if (clean.name === undefined) throw new ValidationFailed("The name column is required");
    await tx
      .update(importBatches)
      .set({ mapping: clean, status: "validating", updatedAt: new Date() })
      .where(eq(importBatches.id, batchId));
    await queue(boss, tx, ctx, batchId, "validate");
  });
}

/** A shared phone, email or site can never create a second record. */
const allowed = {
  contact: ["merge", "skip"],
  name: ["create", "merge", "skip"],
  file: ["skip"],
} as const;

export async function setRowAction(
  database: Database,
  ctx: Ctx,
  batchId: string,
  rowId: string,
  action: RowAction,
) {
  assertCan(ctx, "import:run");
  await database.withWorkspace(ctx, async (tx) => {
    const batch = await lockBatch(tx, batchId, "awaiting_confirmation");
    const [row] = await tx
      .select()
      .from(importRows)
      .where(and(eq(importRows.batchId, batchId), eq(importRows.id, rowId)));
    if (row?.status !== "duplicate" || !row.matchReason) throw new NotFound("Row not found");
    const choices: readonly string[] =
      batch.kind === "products" ? ["skip"] : allowed[row.matchReason];
    if (!choices.includes(action)) throw new ValidationFailed("That choice is not possible");
    await tx.update(importRows).set({ action }).where(eq(importRows.id, rowId));
  });
}

/** Applies one choice to every duplicate for which it is possible. */
export async function setAllDuplicates(
  database: Database,
  ctx: Ctx,
  batchId: string,
  action: RowAction,
) {
  assertCan(ctx, "import:run");
  await database.withWorkspace(ctx, async (tx) => {
    const batch = await lockBatch(tx, batchId, "awaiting_confirmation");
    if (batch.kind === "products" && action !== "skip") return;
    const reasons = (Object.keys(allowed) as (keyof typeof allowed)[]).filter((r) =>
      (allowed[r] as readonly string[]).includes(action),
    );
    await tx
      .update(importRows)
      .set({ action })
      .where(
        and(
          eq(importRows.batchId, batchId),
          eq(importRows.status, "duplicate"),
          inArray(importRows.matchReason, reasons),
        ),
      );
  });
}

/** Counts of what a commit would do now. */
export async function summarize(database: Database, ctx: Ctx, batchId: string) {
  assertCan(ctx, "import:run");
  const rows = await database.withWorkspace(ctx, (tx) =>
    tx
      .select({
        status: importRows.status,
        action: importRows.action,
        n: sql<number>`count(*)`.mapWith(Number),
      })
      .from(importRows)
      .where(eq(importRows.batchId, batchId))
      .groupBy(importRows.status, importRows.action),
  );
  const total = (pick: (r: (typeof rows)[number]) => boolean) =>
    rows.filter(pick).reduce((sum, r) => sum + r.n, 0);
  return {
    create: total((r) => r.action === "create" && r.status !== "imported"),
    merge: total((r) => r.action === "merge" && r.status !== "imported"),
    skip: total((r) => r.action === "skip" && r.status !== "error"),
    error: total((r) => r.status === "error"),
    duplicate: total((r) => r.status === "duplicate"),
  };
}

/** The user's confirmation. After a failed commit the same call resumes it. */
export async function confirmImport(database: Database, boss: PgBoss, ctx: Ctx, batchId: string) {
  assertCan(ctx, "import:run");
  const summary = await summarize(database, ctx, batchId);
  await database.withWorkspace(ctx, async (tx) => {
    const batch = await lockBatch(tx, batchId, "awaiting_confirmation", "failed");
    if (batch.status === "failed" && batch.stats.committing !== 1) {
      throw new Conflict("The import cannot be resumed");
    }
    await tx
      .update(importBatches)
      .set({
        status: "importing",
        error: null,
        stats: { created: 0, merged: 0, conflicts: 0, ...batch.stats, committing: 1 },
        updatedAt: new Date(),
      })
      .where(eq(importBatches.id, batchId));
    await queue(boss, tx, ctx, batchId, "commit");
    await recordAudit(tx, ctx, {
      action: "import.commit",
      entityType: "import_batch",
      entityId: batchId,
      diff: { kind: batch.kind, ...summary },
    });
  });
}

export async function cancelImport(database: Database, ctx: Ctx, batchId: string) {
  assertCan(ctx, "import:run");
  await database.withWorkspace(ctx, async (tx) => {
    await lockBatch(tx, batchId, "awaiting_mapping", "awaiting_confirmation", "failed");
    await tx
      .update(importBatches)
      .set({ status: "cancelled", updatedAt: new Date() })
      .where(eq(importBatches.id, batchId));
  });
}

/** Pages through every row of a batch, for the result report. */
export async function* reportRows(database: Database, ctx: Ctx, batchId: string) {
  assertCan(ctx, "import:run");
  let after = 0;
  for (;;) {
    const rows = await database.withWorkspace(ctx, (tx) =>
      tx
        .select()
        .from(importRows)
        .where(and(eq(importRows.batchId, batchId), gt(importRows.rowNo, after)))
        .orderBy(asc(importRows.rowNo))
        .limit(1000),
    );
    const last = rows.at(-1);
    if (!last) return;
    after = last.rowNo;
    yield* rows;
  }
}

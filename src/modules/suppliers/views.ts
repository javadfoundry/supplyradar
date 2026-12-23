import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { savedViews } from "@/db/schema/suppliers";
import { assertCan } from "@/platform/authz";
import type { Ctx } from "@/platform/context";
import type { Database } from "@/platform/db";
import { uuidv7 } from "@/platform/ids";
import { supplierFilter } from "./contract";

export const savedViewInput = z.object({
  name: z.string().trim().min(1).max(60),
  query: z.string().max(1000),
});

/** Keeps only known filter keys, so a stored view is always a safe query string. */
function cleanQuery(query: string): string {
  const raw = Object.fromEntries([...new URLSearchParams(query)].filter(([, v]) => v !== ""));
  const { page: _, ...filter } = supplierFilter.parse(raw);
  const out = new URLSearchParams();
  for (const [k, v] of Object.entries(filter)) if (v !== undefined) out.set(k, String(v));
  return out.toString();
}

/** Views are personal: every query is limited to the viewer. */
export async function listSavedViews(database: Database, ctx: Ctx) {
  assertCan(ctx, "supplier:read");
  return database.withWorkspace(ctx, (tx) =>
    tx
      .select({ id: savedViews.id, name: savedViews.name, query: savedViews.query })
      .from(savedViews)
      .where(eq(savedViews.userId, ctx.userId))
      .orderBy(asc(savedViews.name)),
  );
}

/** Saving under an existing name replaces that view. */
export async function saveView(
  database: Database,
  ctx: Ctx,
  input: z.input<typeof savedViewInput>,
) {
  assertCan(ctx, "supplier:read");
  const data = savedViewInput.parse(input);
  const query = cleanQuery(data.query);
  await database.withWorkspace(ctx, async (tx) => {
    await tx
      .insert(savedViews)
      .values({
        id: uuidv7(),
        workspaceId: ctx.workspaceId,
        userId: ctx.userId,
        name: data.name,
        query,
      })
      .onConflictDoUpdate({
        target: [savedViews.workspaceId, savedViews.userId, savedViews.name],
        set: { query },
      });
  });
}

export async function deleteView(database: Database, ctx: Ctx, id: string) {
  assertCan(ctx, "supplier:read");
  await database.withWorkspace(ctx, async (tx) => {
    await tx
      .delete(savedViews)
      .where(and(eq(savedViews.id, id), eq(savedViews.userId, ctx.userId)));
  });
}

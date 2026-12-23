import { eq } from "drizzle-orm";
import { workspaceSettings } from "@/db/schema/workspace";
import { recordAudit } from "@/modules/audit";
import { getOrganizationName, renameOrganization } from "@/platform/auth/members";
import { assertCan } from "@/platform/authz";
import type { Ctx } from "@/platform/context";
import type { Database, Tx } from "@/platform/db";
import { NotFound } from "@/platform/errors";
import { type SettingsInput, settingsInput } from "./contract";

async function read(tx: Tx, workspaceId: string) {
  const [row] = await tx
    .select()
    .from(workspaceSettings)
    .where(eq(workspaceSettings.workspaceId, workspaceId));
  const name = await getOrganizationName(tx, workspaceId);
  if (!row || name === null) throw new NotFound("Workspace settings not found");
  return { name, currencyDisplay: row.currencyDisplay, retentionDays: row.retentionDays };
}

/** Readable by every member; only `workspace:manage` may change them. */
export async function getSettings(database: Database, ctx: Ctx) {
  return database.withWorkspace(ctx, (tx) => read(tx, ctx.workspaceId));
}

export async function updateSettings(database: Database, ctx: Ctx, input: SettingsInput) {
  assertCan(ctx, "workspace:manage");
  const next = settingsInput.parse(input);
  await database.withWorkspace(ctx, async (tx) => {
    const before = await read(tx, ctx.workspaceId);
    const changed = (Object.keys(next) as (keyof typeof next)[]).filter(
      (k) => next[k] !== before[k],
    );
    if (changed.length === 0) return;
    await renameOrganization(tx, ctx.workspaceId, next.name);
    await tx
      .update(workspaceSettings)
      .set({
        currencyDisplay: next.currencyDisplay,
        retentionDays: next.retentionDays,
        updatedAt: new Date(),
      })
      .where(eq(workspaceSettings.workspaceId, ctx.workspaceId));
    await recordAudit(tx, ctx, {
      action: "workspace.settings_update",
      entityType: "workspace",
      entityId: ctx.workspaceId,
      diff: {
        before: Object.fromEntries(changed.map((k) => [k, before[k]])),
        after: Object.fromEntries(changed.map((k) => [k, next[k]])),
      },
    });
  });
}

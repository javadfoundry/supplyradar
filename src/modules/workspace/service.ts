import { pipelineStages, workspaceSettings } from "@/db/schema/workspace";
import { recordAudit } from "@/modules/audit";
import { insertOrganizationWithOwner } from "@/platform/auth/members";
import type { Database } from "@/platform/db";
import { uuidv7 } from "@/platform/ids";
import { type CreateWorkspaceInput, createWorkspaceInput } from "./contract";
import { DEFAULT_PIPELINE_STAGES } from "./defaults";

/**
 * Creates a workspace with its owner, settings and default pipeline in one transaction.
 * No `assertCan`: there is no role yet; any signed-in user may create a workspace.
 */
export async function createWorkspace(
  database: Database,
  userId: string,
  input: CreateWorkspaceInput,
  meta: { requestId?: string; ip?: string; userAgent?: string } = {},
): Promise<{ workspaceId: string }> {
  const { name } = createWorkspaceInput.parse(input);
  const workspaceId = uuidv7();
  await database.withWorkspace({ workspaceId }, async (tx) => {
    await insertOrganizationWithOwner(tx, {
      id: workspaceId,
      name,
      // Names are often Persian; the slug is an opaque unique id.
      slug: workspaceId,
      ownerId: userId,
    });
    await tx.insert(workspaceSettings).values({ workspaceId });
    await tx.insert(pipelineStages).values(
      DEFAULT_PIPELINE_STAGES.map((stage, position) => ({
        ...stage,
        id: uuidv7(),
        workspaceId,
        position,
      })),
    );
    await recordAudit(
      tx,
      { workspaceId, userId, ...meta, requestId: meta.requestId ?? uuidv7() },
      {
        action: "workspace.create",
        entityType: "workspace",
        entityId: workspaceId,
        diff: { name },
      },
    );
  });
  return { workspaceId };
}

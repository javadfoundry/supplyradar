import { pipelineStages, workspaceSettings } from "@/db/schema/workspace";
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
  });
  return { workspaceId };
}

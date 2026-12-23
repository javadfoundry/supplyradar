import { z } from "zod";

export const createWorkspaceInput = z.object({ name: z.string().trim().min(2).max(60) });
export const workspaceIdInput = z.object({ workspaceId: z.uuid() });
export type CreateWorkspaceInput = z.infer<typeof createWorkspaceInput>;

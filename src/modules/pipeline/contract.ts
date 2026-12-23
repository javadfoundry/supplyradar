import { z } from "zod";

export const addToPipelineInput = z.object({ projectId: z.uuid(), supplierId: z.uuid() });
export const moveStageInput = z.object({ id: z.uuid(), stageId: z.uuid() });
export const removeFromPipelineInput = z.object({ id: z.uuid() });

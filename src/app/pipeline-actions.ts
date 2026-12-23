"use server";

import {
  addToPipeline,
  addToPipelineInput,
  moveStage,
  moveStageInput,
  removeFromPipeline,
  removeFromPipelineInput,
} from "@/modules/pipeline";
import { addQuote, deleteQuote, quoteIdInput, quoteInput } from "@/modules/quotes";
import type { FormState } from "./form-state";
import { runAction } from "./run-action";

const fields = (data: FormData) => Object.fromEntries(data);
const options = { revalidate: "/projects" };

export async function addToPipelineAction(_: FormState, data: FormData): Promise<FormState> {
  return runAction(addToPipelineInput.safeParse(fields(data)), addToPipeline, options);
}

/** Called directly by the board, not through a form. */
export async function moveStageAction(input: { id: string; stageId: string }): Promise<FormState> {
  return runAction(moveStageInput.safeParse(input), moveStage, options);
}

export async function removeFromPipelineAction(_: FormState, data: FormData): Promise<FormState> {
  return runAction(
    removeFromPipelineInput.safeParse(fields(data)),
    (database, ctx, { id }) => removeFromPipeline(database, ctx, id),
    options,
  );
}

export async function addQuoteAction(_: FormState, data: FormData): Promise<FormState> {
  const raw = fields(data) as unknown as Parameters<typeof addQuote>[2];
  const input = quoteInput.safeParse(raw).success
    ? ({ success: true, data: raw } as const)
    : ({ success: false } as const);
  return runAction(input, addQuote, options);
}

export async function deleteQuoteAction(_: FormState, data: FormData): Promise<FormState> {
  return runAction(
    quoteIdInput.safeParse(fields(data)),
    (database, ctx, { id }) => deleteQuote(database, ctx, id),
    options,
  );
}

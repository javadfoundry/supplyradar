"use server";

import {
  addNote,
  createFollowUp,
  followUpInput,
  followUpStatusInput,
  interactionInput,
  logInteraction,
  noteInput,
  ratingInput,
  saveRating,
  setFollowUpStatus,
} from "@/modules/interactions";
import type { FormState } from "./form-state";
import { runAction } from "./run-action";

const options = { revalidate: "/suppliers" };

/** Validated here for the message; the service parses the raw values itself. */
function raw<R>(schema: { safeParse(v: unknown): { success: boolean } }, data: FormData) {
  const value = Object.fromEntries(data) as unknown as R;
  return schema.safeParse(value).success
    ? ({ success: true, data: value } as const)
    : ({ success: false } as const);
}

export async function addNoteAction(_: FormState, data: FormData): Promise<FormState> {
  return runAction(raw<Parameters<typeof addNote>[2]>(noteInput, data), addNote, options);
}
export async function logInteractionAction(_: FormState, data: FormData): Promise<FormState> {
  const input = raw<Parameters<typeof logInteraction>[2]>(interactionInput, data);
  return runAction(input, logInteraction, options);
}
export async function createFollowUpAction(_: FormState, data: FormData): Promise<FormState> {
  const input = raw<Parameters<typeof createFollowUp>[2]>(followUpInput, data);
  return runAction(input, createFollowUp, options);
}
export async function followUpStatusAction(_: FormState, data: FormData): Promise<FormState> {
  const input = raw<Parameters<typeof setFollowUpStatus>[2]>(followUpStatusInput, data);
  return runAction(input, setFollowUpStatus, { revalidate: "/" });
}
export async function saveRatingAction(_: FormState, data: FormData): Promise<FormState> {
  return runAction(raw<Parameters<typeof saveRating>[2]>(ratingInput, data), saveRating, options);
}

"use server";

import {
  batchIdInput,
  bulkActionInput,
  cancelImport,
  confirmImport,
  mappingInput,
  rowActionInput,
  saveMapping,
  setAllDuplicates,
  setRowAction,
} from "@/modules/io";
import { getBoss } from "@/modules/jobs";
import { getEnv } from "@/platform/env";
import type { FormState } from "./form-state";
import { runAction } from "./run-action";

const options = { revalidate: "/imports" };
const fields = (data: FormData) => Object.fromEntries(data);
const boss = () => getBoss(getEnv().DATABASE_URL);

export async function saveMappingAction(_: FormState, data: FormData): Promise<FormState> {
  // Fields are named "map.<field>"; an empty value leaves the field out.
  const mapping = Object.fromEntries(
    [...data]
      .filter(([k, v]) => k.startsWith("map.") && v !== "")
      .map(([k, v]) => [k.slice(4), Number(v)]),
  );
  return runAction(
    mappingInput.safeParse({ batchId: data.get("batchId"), mapping }),
    async (database, ctx, input) =>
      saveMapping(database, await boss(), ctx, input.batchId, input.mapping),
    options,
  );
}

export async function rowActionAction(_: FormState, data: FormData): Promise<FormState> {
  return runAction(
    rowActionInput.safeParse(fields(data)),
    (database, ctx, i) => setRowAction(database, ctx, i.batchId, i.rowId, i.action),
    options,
  );
}

export async function bulkActionAction(_: FormState, data: FormData): Promise<FormState> {
  return runAction(
    bulkActionInput.safeParse(fields(data)),
    (database, ctx, i) => setAllDuplicates(database, ctx, i.batchId, i.action),
    options,
  );
}

export async function confirmImportAction(_: FormState, data: FormData): Promise<FormState> {
  return runAction(
    batchIdInput.safeParse(fields(data)),
    async (database, ctx, i) => confirmImport(database, await boss(), ctx, i.batchId),
    options,
  );
}

export async function cancelImportAction(_: FormState, data: FormData): Promise<FormState> {
  return runAction(
    batchIdInput.safeParse(fields(data)),
    (database, ctx, i) => cancelImport(database, ctx, i.batchId),
    options,
  );
}

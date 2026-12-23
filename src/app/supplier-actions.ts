"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { t } from "@/i18n";
import {
  addAddress,
  addContact,
  addOffering,
  addressInput,
  archiveSupplier,
  contactInput,
  createSupplier,
  type DuplicateMatch,
  deleteView,
  mergeSuppliers,
  offeringInput,
  removeAddress,
  removeContact,
  removeOffering,
  restoreSupplier,
  savedViewInput,
  saveView,
  supplierCreateInput,
  supplierIdInput,
  supplierItemInput,
  supplierUpdateInput,
  updateSupplier,
} from "@/modules/suppliers";
import type { Ctx } from "@/platform/context";
import type { Database } from "@/platform/db";
import { Conflict } from "@/platform/errors";
import type { FormState } from "./form-state";
import { runAction } from "./run-action";

export type CreateSupplierState = FormState & { matches?: DuplicateMatch[] };

const fields = (data: FormData) => Object.fromEntries(data);
const options = { revalidate: "/suppliers" };

/** Validated here for the message, and again by the service, which gets the raw values. */
function checked<R>(schema: { safeParse(v: unknown): { success: boolean } }, raw: R) {
  return schema.safeParse(raw).success
    ? ({ success: true, data: raw } as const)
    : ({ success: false } as const);
}

/** Runs a use case that may hit a contact already recorded, and names its owner. */
async function withContactConflict<T>(
  input: { success: true; data: T } | { success: false },
  use: (database: Database, ctx: Ctx, data: T) => Promise<unknown>,
): Promise<FormState> {
  let owner: unknown;
  const result = await runAction(
    input,
    async (database, ctx, data) => {
      try {
        await use(database, ctx, data);
      } catch (e) {
        if (e instanceof Conflict) owner = e.details?.supplierName;
        throw e;
      }
    },
    options,
  );
  return typeof owner === "string"
    ? { error: t("suppliers.contactTaken", { name: owner }) }
    : result;
}

export async function createSupplierAction(
  _: CreateSupplierState,
  data: FormData,
): Promise<CreateSupplierState> {
  const raw = {
    ...fields(data),
    allowDuplicates: data.get("allowDuplicates") === "true",
  } as unknown as Parameters<typeof createSupplier>[2];
  let id: string | undefined;
  let matches: DuplicateMatch[] | undefined;
  const result = await withContactConflict(
    checked(supplierCreateInput, raw),
    async (database, ctx, input) => {
      const created = await createSupplier(database, ctx, input);
      if (created.status === "created") id = created.id;
      else matches = created.matches;
    },
  );
  if (id) redirect(`/suppliers/${id}`);
  return matches ? { matches } : result;
}

export async function updateSupplierAction(_: FormState, data: FormData): Promise<FormState> {
  const raw = {
    ...fields(data),
    doNotContact: data.has("doNotContact"),
    categoryIds: data.getAll("categoryIds"),
    tags: String(data.get("tags") ?? "")
      .split(/[,،]/)
      .map((x) => x.trim())
      .filter(Boolean),
  } as unknown as Parameters<typeof updateSupplier>[2];
  const result = await runAction(checked(supplierUpdateInput, raw), updateSupplier, options);
  if (!result.error) redirect(`/suppliers/${raw.id}`);
  return result;
}

export async function archiveSupplierAction(_: FormState, data: FormData): Promise<FormState> {
  return runAction(
    supplierIdInput.safeParse(fields(data)),
    (database, ctx, { supplierId }) => archiveSupplier(database, ctx, supplierId),
    options,
  );
}

export async function restoreSupplierAction(_: FormState, data: FormData): Promise<FormState> {
  return runAction(
    supplierIdInput.safeParse(fields(data)),
    (database, ctx, { supplierId }) => restoreSupplier(database, ctx, supplierId),
    options,
  );
}

export async function addContactAction(_: FormState, data: FormData): Promise<FormState> {
  const raw = fields(data) as unknown as Parameters<typeof addContact>[2];
  return withContactConflict(checked(contactInput, raw), addContact);
}

export async function addAddressAction(_: FormState, data: FormData): Promise<FormState> {
  const raw = fields(data) as unknown as Parameters<typeof addAddress>[2];
  return runAction(checked(addressInput, raw), addAddress, options);
}

export async function addOfferingAction(_: FormState, data: FormData): Promise<FormState> {
  const raw = fields(data) as unknown as Parameters<typeof addOffering>[2];
  return runAction(checked(offeringInput, raw), addOffering, options);
}

type Remove = (database: Database, ctx: Ctx, supplierId: string, itemId: string) => Promise<void>;
const remove = (use: Remove, data: FormData) =>
  runAction(
    supplierItemInput.safeParse(fields(data)),
    (database, ctx, { supplierId, itemId }) => use(database, ctx, supplierId, itemId),
    options,
  );

export async function removeContactAction(_: FormState, data: FormData): Promise<FormState> {
  return remove(removeContact, data);
}
export async function removeAddressAction(_: FormState, data: FormData): Promise<FormState> {
  return remove(removeAddress, data);
}
export async function removeOfferingAction(_: FormState, data: FormData): Promise<FormState> {
  return remove(removeOffering, data);
}

const mergeInput = z.object({ winnerId: z.uuid(), loserId: z.uuid() });
const viewIdInput = z.object({ id: z.uuid() });

export async function mergeSuppliersAction(_: FormState, data: FormData): Promise<FormState> {
  return runAction(mergeInput.safeParse(fields(data)), mergeSuppliers, options);
}

export async function saveViewAction(_: FormState, data: FormData): Promise<FormState> {
  return runAction(savedViewInput.safeParse(fields(data)), saveView, options);
}

export async function deleteViewAction(_: FormState, data: FormData): Promise<FormState> {
  return runAction(
    viewIdInput.safeParse(fields(data)),
    (database, ctx, { id }) => deleteView(database, ctx, id),
    options,
  );
}

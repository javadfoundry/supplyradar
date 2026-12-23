"use server";

import { redirect } from "next/navigation";
import {
  addProjectCity,
  addProjectProduct,
  archiveProject,
  createProject,
  projectCityInput,
  projectIdInput,
  projectInput,
  projectItemInput,
  projectProductInput,
  projectUpdateInput,
  removeProjectCity,
  removeProjectProduct,
  restoreProject,
  updateProject,
} from "@/modules/projects";
import type { FormState } from "./form-state";
import { runAction } from "./run-action";

const fields = (data: FormData) => Object.fromEntries(data);
const options = { revalidate: "/projects" };

/** The services validate again, so they receive the raw values, not the parsed ones. */
function rawProject(data: FormData) {
  return {
    ...fields(data),
    criteria: {
      notes: data.get("notes"),
      supplierTypes: data.getAll("supplierTypes"),
      shipsToOtherCities: data.has("shipsToOtherCities"),
      maxMinimumOrder: data.get("maxMinimumOrder"),
    },
  };
}

function checked<S>(schema: { safeParse(v: unknown): { success: boolean } }, raw: S) {
  return schema.safeParse(raw).success
    ? ({ success: true, data: raw } as const)
    : ({ success: false } as const);
}

export async function createProjectAction(_: FormState, data: FormData): Promise<FormState> {
  let id: string | undefined;
  const raw = rawProject(data) as Parameters<typeof createProject>[2];
  const result = await runAction(
    checked(projectInput, raw),
    async (database, ctx, input) => {
      id = (await createProject(database, ctx, input)).id;
    },
    options,
  );
  if (id) redirect(`/projects/${id}`);
  return result;
}

export async function updateProjectAction(_: FormState, data: FormData): Promise<FormState> {
  const raw = rawProject(data) as Parameters<typeof updateProject>[2];
  const result = await runAction(checked(projectUpdateInput, raw), updateProject, options);
  if (!result.error) redirect(`/projects/${raw.id}`);
  return result;
}

export async function archiveProjectAction(_: FormState, data: FormData): Promise<FormState> {
  return runAction(
    projectIdInput.safeParse(fields(data)),
    (database, ctx, { projectId }) => archiveProject(database, ctx, projectId),
    options,
  );
}

export async function restoreProjectAction(_: FormState, data: FormData): Promise<FormState> {
  return runAction(
    projectIdInput.safeParse(fields(data)),
    (database, ctx, { projectId }) => restoreProject(database, ctx, projectId),
    options,
  );
}

export async function addProjectProductAction(_: FormState, data: FormData): Promise<FormState> {
  const raw = fields(data) as Parameters<typeof addProjectProduct>[2];
  return runAction(checked(projectProductInput, raw), addProjectProduct, options);
}

export async function removeProjectProductAction(_: FormState, data: FormData): Promise<FormState> {
  return runAction(
    projectItemInput.safeParse(fields(data)),
    (database, ctx, { projectId, itemId }) =>
      removeProjectProduct(database, ctx, projectId, itemId),
    options,
  );
}

export async function addProjectCityAction(_: FormState, data: FormData): Promise<FormState> {
  return runAction(
    projectCityInput.safeParse(fields(data)),
    (database, ctx, { projectId, cityCode }) => addProjectCity(database, ctx, projectId, cityCode),
    options,
  );
}

export async function removeProjectCityAction(_: FormState, data: FormData): Promise<FormState> {
  return runAction(
    projectCityInput.safeParse(fields(data)),
    (database, ctx, { projectId, cityCode }) =>
      removeProjectCity(database, ctx, projectId, cityCode),
    options,
  );
}

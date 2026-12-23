"use server";

import { redirect } from "next/navigation";
import { t } from "@/i18n";
import { createWorkspace, createWorkspaceInput, workspaceIdInput } from "@/modules/workspace";
import { requestMeta, requireUser, setActiveWorkspace } from "@/platform/auth";
import { getDatabase } from "@/platform/db";
import { type FormState, formError } from "./form-state";

export async function createWorkspaceAction(_: FormState, data: FormData): Promise<FormState> {
  const { user } = await requireUser();
  const parsed = createWorkspaceInput.safeParse(Object.fromEntries(data));
  if (!parsed.success) return { error: t("error.code.validation_failed") };
  try {
    const { ip, headers } = await requestMeta();
    const { workspaceId } = await createWorkspace(getDatabase(), user.id, parsed.data, {
      ip,
      userAgent: headers.get("user-agent") ?? "",
    });
    await setActiveWorkspace(workspaceId);
  } catch (e) {
    return formError(e);
  }
  redirect("/");
}

export async function switchWorkspaceAction(data: FormData): Promise<void> {
  const parsed = workspaceIdInput.safeParse(Object.fromEntries(data));
  if (parsed.success) await setActiveWorkspace(parsed.data.workspaceId);
  redirect("/");
}

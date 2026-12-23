"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { type MessageKey, t } from "@/i18n";
import {
  acceptInvitation,
  changeRole,
  changeRoleInput,
  createInvitation,
  invitationIdInput,
  inviteInput,
  memberIdInput,
  removeMember,
  revokeInvitation,
  settingsInput,
  tokenInput,
  transferOwnership,
  updateSettings,
} from "@/modules/workspace";
import {
  limitInvitationAccept,
  requestMeta,
  requireUser,
  requireViewer,
  setActiveWorkspace,
} from "@/platform/auth";
import type { Ctx } from "@/platform/context";
import { type Database, getDatabase } from "@/platform/db";
import { uuidv7 } from "@/platform/ids";
import { type FormState, formError } from "./form-state";

export type InviteState = FormState & { link?: string };
export type SaveState = FormState & { saved?: boolean };

const invalid = () => ({ error: t("error.code.validation_failed") });

/** Parse, take `ctx` from the session, call the service (which authorizes), refresh. */
async function run<T>(
  input: { success: true; data: T } | { success: false },
  use: (database: Database, ctx: Ctx, data: T) => Promise<unknown>,
  conflict: MessageKey = "error.code.conflict",
): Promise<FormState> {
  const { ctx } = await requireViewer();
  if (!input.success) return invalid();
  try {
    await use(getDatabase(), ctx, input.data);
  } catch (e) {
    return formError(e, { conflict });
  }
  revalidatePath("/settings");
  return {};
}

const fields = (data: FormData) => Object.fromEntries(data);

export async function updateSettingsAction(_: SaveState, data: FormData): Promise<SaveState> {
  const result = await run(settingsInput.safeParse(fields(data)), updateSettings);
  if (!result.error) revalidatePath("/", "layout");
  return result.error ? result : { saved: true };
}

export async function inviteAction(_: InviteState, data: FormData): Promise<InviteState> {
  let token: string | undefined;
  const result = await run(inviteInput.safeParse(fields(data)), async (database, ctx, input) => {
    token = (await createInvitation(database, ctx, input)).token;
  });
  if (result.error || !token) return result;
  const base = process.env.APP_URL ?? "http://localhost:3000";
  return { link: new URL(`/invite/${token}`, base).toString() };
}

export async function revokeInvitationAction(_: FormState, data: FormData): Promise<FormState> {
  return run(invitationIdInput.safeParse(fields(data)), (database, ctx, input) =>
    revokeInvitation(database, ctx, input.invitationId),
  );
}

export async function changeRoleAction(_: FormState, data: FormData): Promise<FormState> {
  return run(changeRoleInput.safeParse(fields(data)), changeRole, "team.lastOwner");
}

export async function removeMemberAction(_: FormState, data: FormData): Promise<FormState> {
  return run(
    memberIdInput.safeParse(fields(data)),
    (database, ctx, input) => removeMember(database, ctx, input.memberId),
    "team.lastOwner",
  );
}

export async function transferOwnershipAction(_: FormState, data: FormData): Promise<FormState> {
  return run(memberIdInput.safeParse(fields(data)), (database, ctx, input) =>
    transferOwnership(database, ctx, input.memberId),
  );
}

export async function acceptInvitationAction(_: FormState, data: FormData): Promise<FormState> {
  const { user } = await requireUser();
  const parsed = tokenInput.safeParse(fields(data));
  if (!parsed.success) return { error: t("invite.invalid") };
  try {
    await limitInvitationAccept(user.id);
    const { ip, headers } = await requestMeta();
    const { workspaceId } = await acceptInvitation(
      getDatabase(),
      { userId: user.id, requestId: uuidv7(), ip, userAgent: headers.get("user-agent") ?? "" },
      parsed.data.token,
    );
    await setActiveWorkspace(workspaceId);
  } catch (e) {
    return formError(e, { conflict: "invite.alreadyMember", not_found: "invite.invalid" });
  }
  redirect("/");
}

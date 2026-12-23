// Members and invitations (E2-S1, E2-S2). Every use case: assertCan, then one transaction with audit.
import { recordAudit } from "@/modules/audit";
import {
  findUsableInvitation,
  insertInvitation,
  listPendingInvitations,
  setInvitationStatus,
} from "@/platform/auth/invitations";
import {
  addMember,
  deleteMember,
  listMembers,
  lockMembers,
  type Member,
  setMemberRole,
} from "@/platform/auth/members";
import { assertCan } from "@/platform/authz";
import type { Ctx, Role } from "@/platform/context";
import type { Database, Tx } from "@/platform/db";
import { Conflict, Forbidden, NotFound } from "@/platform/errors";
import { type ChangeRoleInput, changeRoleInput, type InviteInput, inviteInput } from "./contract";

/** Only an owner may grant, change or remove the admin and owner roles. */
const PRIVILEGED: readonly Role[] = ["owner", "admin"];

export function assignableRoles(actor: Role): Role[] {
  const basic: Role[] = ["researcher", "sales", "analyst", "viewer"];
  if (actor === "owner") return ["admin", ...basic];
  return actor === "admin" ? basic : [];
}

function assertMayTouch(actor: Role, target: Role): void {
  if (PRIVILEGED.includes(target) && actor !== "owner") {
    throw new Forbidden("Only an owner can manage admins and owners");
  }
}

/** Re-reads the actor under lock: the role in `ctx` may be stale by now. */
async function lockedMembers(tx: Tx, ctx: Ctx, memberId: string) {
  const members = await lockMembers(tx, ctx.workspaceId);
  const actor = members.find((m) => m.userId === ctx.userId);
  if (!actor) throw new Forbidden("Not a member");
  const target = members.find((m) => m.memberId === memberId);
  if (!target) throw new NotFound("Member not found");
  return { members, actor, target };
}

function assertNotLastOwner(members: Member[], target: Member): void {
  if (target.role === "owner" && members.filter((m) => m.role === "owner").length === 1) {
    throw new Conflict("The last owner cannot be removed or demoted");
  }
}

export async function getTeam(database: Database, ctx: Ctx) {
  assertCan(ctx, "member:invite");
  return database.withWorkspace(ctx, async (tx) => ({
    members: await listMembers(tx, ctx.workspaceId),
    invitations: await listPendingInvitations(tx, ctx.workspaceId),
  }));
}

export async function createInvitation(database: Database, ctx: Ctx, input: InviteInput) {
  assertCan(ctx, "member:invite");
  const { role, email } = inviteInput.parse(input);
  if (!assignableRoles(ctx.role).includes(role)) throw new Forbidden("Role not assignable");
  return database.withWorkspace(ctx, async (tx) => {
    const created = await insertInvitation(tx, {
      workspaceId: ctx.workspaceId,
      inviterId: ctx.userId,
      role,
      email,
    });
    await recordAudit(tx, ctx, {
      action: "member.invite",
      entityType: "invitation",
      entityId: created.id,
      diff: { role, email: email ?? null, expiresAt: created.expiresAt.toISOString() },
    });
    return { token: created.token, expiresAt: created.expiresAt };
  });
}

export async function revokeInvitation(database: Database, ctx: Ctx, invitationId: string) {
  assertCan(ctx, "member:invite");
  await database.withWorkspace(ctx, async (tx) => {
    if (!(await setInvitationStatus(tx, ctx.workspaceId, invitationId, "revoked"))) {
      throw new NotFound("Invitation not found");
    }
    await recordAudit(tx, ctx, {
      action: "member.invite_revoke",
      entityType: "invitation",
      entityId: invitationId,
    });
  });
}

/**
 * Accepts a link for a signed-in user. No `assertCan`: the single-use token is the authorization.
 */
export async function acceptInvitation(
  database: Database,
  actor: { userId: string; requestId: string; ip?: string; userAgent?: string },
  token: string,
): Promise<{ workspaceId: string }> {
  const found = await findUsableInvitation(database.db, token);
  if (!found) throw new NotFound("Invitation is invalid or expired");
  const { workspaceId } = found;
  await database.withWorkspace({ workspaceId }, async (tx) => {
    const invitation = await findUsableInvitation(tx, token, { lock: true });
    if (!invitation) throw new NotFound("Invitation is invalid or expired");
    const memberId = await addMember(tx, {
      workspaceId,
      userId: actor.userId,
      role: invitation.role,
    });
    // Already a member: keep the link usable for the person it was meant for.
    if (!memberId) throw new Conflict("Already a member");
    await setInvitationStatus(tx, workspaceId, invitation.id, "accepted");
    await recordAudit(
      tx,
      { ...actor, workspaceId },
      {
        action: "member.join",
        entityType: "member",
        entityId: memberId,
        diff: { role: invitation.role, invitationId: invitation.id },
      },
    );
  });
  return { workspaceId };
}

export async function changeRole(database: Database, ctx: Ctx, input: ChangeRoleInput) {
  assertCan(ctx, "role:change");
  const { memberId, role } = changeRoleInput.parse(input);
  await database.withWorkspace(ctx, async (tx) => {
    const { members, actor, target } = await lockedMembers(tx, ctx, memberId);
    assertCan(actor, "role:change");
    assertMayTouch(actor.role, target.role);
    if (!assignableRoles(actor.role).includes(role)) throw new Forbidden("Role not assignable");
    assertNotLastOwner(members, target);
    if (target.role === role) return;
    await setMemberRole(tx, ctx.workspaceId, memberId, role);
    await recordAudit(tx, ctx, {
      action: "member.role_change",
      entityType: "member",
      entityId: memberId,
      diff: { userId: target.userId, before: { role: target.role }, after: { role } },
    });
  });
}

export async function removeMember(database: Database, ctx: Ctx, memberId: string) {
  assertCan(ctx, "member:remove");
  await database.withWorkspace(ctx, async (tx) => {
    const { members, actor, target } = await lockedMembers(tx, ctx, memberId);
    assertCan(actor, "member:remove");
    assertMayTouch(actor.role, target.role);
    assertNotLastOwner(members, target);
    await deleteMember(tx, ctx.workspaceId, memberId);
    await recordAudit(tx, ctx, {
      action: "member.remove",
      entityType: "member",
      entityId: memberId,
      diff: { userId: target.userId, before: { role: target.role } },
    });
  });
}

/** The target becomes owner and the acting owner becomes admin, atomically. */
export async function transferOwnership(database: Database, ctx: Ctx, memberId: string) {
  assertCan(ctx, "workspace:manage");
  await database.withWorkspace(ctx, async (tx) => {
    const { actor, target } = await lockedMembers(tx, ctx, memberId);
    assertCan(actor, "workspace:manage");
    if (actor.memberId === target.memberId) throw new Conflict("Already the owner");
    await setMemberRole(tx, ctx.workspaceId, target.memberId, "owner");
    await setMemberRole(tx, ctx.workspaceId, actor.memberId, "admin");
    await recordAudit(tx, ctx, {
      action: "member.ownership_transfer",
      entityType: "member",
      entityId: target.memberId,
      diff: { from: actor.userId, to: target.userId },
    });
  });
}

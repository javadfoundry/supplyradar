// Queries and writes on the identity tables (DATABASE.md §3.1: access limited to platform/auth).
import { and, asc, eq, inArray } from "drizzle-orm";
import { member, organization, user } from "@/db/schema/auth";
import { ROLES, type Role } from "../context";
import type { Db, Tx } from "../db";
import { uuidv7 } from "../ids";

export interface Membership {
  workspaceId: string;
  name: string;
  role: Role;
}

const isRole = (value: string): value is Role => (ROLES as readonly string[]).includes(value);

/** Unknown role strings are dropped: deny by default. */
export async function listMemberships(db: Db, userId: string): Promise<Membership[]> {
  const rows = await db
    .select({ workspaceId: organization.id, name: organization.name, role: member.role })
    .from(member)
    .innerJoin(organization, eq(member.organizationId, organization.id))
    .where(eq(member.userId, userId))
    .orderBy(asc(organization.createdAt), asc(organization.id));
  return rows.flatMap((r) => (isRole(r.role) ? [{ ...r, role: r.role }] : []));
}

export async function findMembership(
  db: Db,
  userId: string,
  workspaceId: string,
): Promise<Membership | null> {
  const [row] = await db
    .select({ workspaceId: organization.id, name: organization.name, role: member.role })
    .from(member)
    .innerJoin(organization, eq(member.organizationId, organization.id))
    .where(and(eq(member.userId, userId), eq(organization.id, workspaceId)));
  return row && isRole(row.role) ? { ...row, role: row.role } : null;
}

/** Creates the organization and its owner inside the caller's transaction. */
export async function insertOrganizationWithOwner(
  tx: Tx,
  input: { id: string; name: string; slug: string; ownerId: string },
): Promise<void> {
  await tx.insert(organization).values({ id: input.id, name: input.name, slug: input.slug });
  await tx
    .insert(member)
    .values({ id: uuidv7(), organizationId: input.id, userId: input.ownerId, role: "owner" });
}

export interface Member {
  memberId: string;
  userId: string;
  name: string;
  email: string;
  role: Role;
}

const memberColumns = {
  memberId: member.id,
  userId: member.userId,
  name: user.name,
  email: user.email,
  role: member.role,
};

/** `member` is an identity table without RLS: every call filters by the workspace explicitly. */
export async function listMembers(db: Db | Tx, workspaceId: string): Promise<Member[]> {
  const rows = await db
    .select(memberColumns)
    .from(member)
    .innerJoin(user, eq(member.userId, user.id))
    .where(eq(member.organizationId, workspaceId))
    .orderBy(asc(member.createdAt), asc(member.id));
  return rows.flatMap((r) => (isRole(r.role) ? [{ ...r, role: r.role }] : []));
}

/** Locks the workspace's member rows, so owner checks cannot race each other. */
export async function lockMembers(tx: Tx, workspaceId: string): Promise<Member[]> {
  await tx
    .select({ id: member.id })
    .from(member)
    .where(eq(member.organizationId, workspaceId))
    .for("update");
  return listMembers(tx, workspaceId);
}

export async function setMemberRole(
  tx: Tx,
  workspaceId: string,
  memberId: string,
  role: Role,
): Promise<void> {
  await tx
    .update(member)
    .set({ role })
    .where(and(eq(member.organizationId, workspaceId), eq(member.id, memberId)));
}

export async function deleteMember(tx: Tx, workspaceId: string, memberId: string): Promise<void> {
  await tx
    .delete(member)
    .where(and(eq(member.organizationId, workspaceId), eq(member.id, memberId)));
}

/** Returns the new member id, or null when the user already belongs to the workspace. */
export async function addMember(
  tx: Tx,
  input: { workspaceId: string; userId: string; role: Role },
): Promise<string | null> {
  const [row] = await tx
    .insert(member)
    .values({
      id: uuidv7(),
      organizationId: input.workspaceId,
      userId: input.userId,
      role: input.role,
    })
    .onConflictDoNothing()
    .returning({ id: member.id });
  return row?.id ?? null;
}

export async function renameOrganization(tx: Tx, workspaceId: string, name: string): Promise<void> {
  await tx.update(organization).set({ name }).where(eq(organization.id, workspaceId));
}

export async function getOrganizationName(
  db: Db | Tx,
  workspaceId: string,
): Promise<string | null> {
  const [row] = await db
    .select({ name: organization.name })
    .from(organization)
    .where(eq(organization.id, workspaceId));
  return row?.name ?? null;
}

export async function getUserNames(db: Db, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ id: user.id, name: user.name })
    .from(user)
    .where(inArray(user.id, ids));
  return new Map(rows.map((r) => [r.id, r.name]));
}

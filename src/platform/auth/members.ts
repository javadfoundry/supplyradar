// Queries and writes on the identity tables (DATABASE.md §3.1: access limited to platform/auth).
import { and, asc, eq } from "drizzle-orm";
import { member, organization } from "@/db/schema/auth";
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

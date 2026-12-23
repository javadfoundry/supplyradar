// Link invitations (SECURITY.md §2): random 256-bit token, stored hashed, single use, expiring.
import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, gt } from "drizzle-orm";
import { invitation } from "@/db/schema/auth";
import { ROLES, type Role } from "../context";
import type { Db, Tx } from "../db";
import { uuidv7 } from "../ids";

export const INVITATION_TTL_MS = 7 * 86_400_000;
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

const isRole = (value: string | null): value is Role =>
  value !== null && (ROLES as readonly string[]).includes(value);

export async function insertInvitation(
  tx: Tx,
  input: { workspaceId: string; inviterId: string; role: Role; email?: string | undefined },
): Promise<{ id: string; token: string; expiresAt: Date }> {
  const id = uuidv7();
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + INVITATION_TTL_MS);
  await tx.insert(invitation).values({
    id,
    organizationId: input.workspaceId,
    inviterId: input.inviterId,
    role: input.role,
    email: input.email ?? null,
    tokenHash: hashToken(token),
    status: "pending",
    expiresAt,
  });
  return { id, token, expiresAt };
}

export interface PendingInvitation {
  id: string;
  workspaceId: string;
  role: Role;
}

/** Only usable invitations (pending and unexpired). `lock` makes acceptance single-use. */
export async function findUsableInvitation(
  db: Db | Tx,
  token: string,
  options: { lock?: boolean } = {},
): Promise<PendingInvitation | null> {
  const query = db
    .select({ id: invitation.id, workspaceId: invitation.organizationId, role: invitation.role })
    .from(invitation)
    .where(
      and(
        eq(invitation.tokenHash, hashToken(token)),
        eq(invitation.status, "pending"),
        gt(invitation.expiresAt, new Date()),
      ),
    );
  const [row] = options.lock ? await query.for("update") : await query;
  return row && isRole(row.role) ? { ...row, role: row.role } : null;
}

export async function setInvitationStatus(
  tx: Tx,
  workspaceId: string,
  id: string,
  status: "accepted" | "revoked",
): Promise<boolean> {
  const rows = await tx
    .update(invitation)
    .set({ status })
    .where(
      and(
        eq(invitation.organizationId, workspaceId),
        eq(invitation.id, id),
        eq(invitation.status, "pending"),
      ),
    )
    .returning({ id: invitation.id });
  return rows.length > 0;
}

export async function listPendingInvitations(db: Db | Tx, workspaceId: string) {
  return db
    .select({
      id: invitation.id,
      role: invitation.role,
      email: invitation.email,
      expiresAt: invitation.expiresAt,
    })
    .from(invitation)
    .where(
      and(
        eq(invitation.organizationId, workspaceId),
        eq(invitation.status, "pending"),
        gt(invitation.expiresAt, new Date()),
      ),
    )
    .orderBy(desc(invitation.createdAt));
}

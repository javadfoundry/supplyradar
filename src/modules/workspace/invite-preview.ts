import { findUsableInvitation } from "@/platform/auth/invitations";
import { getOrganizationName } from "@/platform/auth/members";
import type { Database } from "@/platform/db";

/** What the holder of a valid link may see before accepting it. */
export async function previewInvitation(database: Database, token: string) {
  const invitation = await findUsableInvitation(database.db, token);
  if (!invitation) return null;
  const workspaceName = await getOrganizationName(database.db, invitation.workspaceId);
  return workspaceName ? { workspaceName, role: invitation.role } : null;
}

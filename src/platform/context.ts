/** Security context (ARCHITECTURE §3). Always derived from the session/job, never from user input. */
export const ROLES = ["owner", "admin", "researcher", "sales", "analyst", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export interface Ctx {
  userId: string;
  workspaceId: string;
  role: Role;
  requestId: string;
  source: "ui" | "worker" | "system";
  ip?: string;
  userAgent?: string;
}

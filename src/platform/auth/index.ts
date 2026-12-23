// Public facade for the delivery layer. Server-only.
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { Ctx } from "../context";
import { getDatabase } from "../db";
import { getEnv } from "../env";
import { uuidv7 } from "../ids";
import * as accounts from "./accounts";
import { type Auth, createAuth } from "./config";
import type { SignInInput, SignUpInput } from "./contract";
import { recordAuthEvent } from "./events";
import { findMembership, listMemberships, type Membership } from "./members";

export * from "./contract";
export type { Membership } from "./members";

let instance: Auth | undefined;
function getAuth(): Auth {
  instance ??= createAuth(getDatabase().db, getEnv());
  return instance;
}

export async function requestMeta() {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  return { headers: h, ip };
}

const deps = () => ({ auth: getAuth(), db: getDatabase().db });

export async function signIn(input: SignInInput): Promise<void> {
  const meta = await requestMeta();
  await accounts.signIn(deps(), input, meta);
}

export async function signUp(input: SignUpInput): Promise<void> {
  const meta = await requestMeta();
  await accounts.signUp(deps(), input, meta);
}

export async function signOut(): Promise<void> {
  const meta = await requestMeta();
  const session = await getAuth().api.getSession({ headers: meta.headers });
  await getAuth().api.signOut({ headers: meta.headers });
  if (session) {
    await recordAuthEvent(getDatabase().db, {
      kind: "sign_out",
      userId: session.user.id,
      ip: meta.ip,
      userAgent: meta.headers.get("user-agent"),
    });
  }
}

export async function getSession() {
  const h = await headers();
  return getAuth().api.getSession({ headers: h });
}

export async function requireUser() {
  const session = await getSession();
  if (!session) redirect("/login");
  return session;
}

export interface Viewer {
  ctx: Ctx;
  user: { id: string; name: string; email: string };
  workspace: Membership;
  workspaces: Membership[];
}

/** Security context from the session; membership is re-read on every request. */
export async function requireViewer(): Promise<Viewer> {
  const { user, session } = await requireUser();
  const workspaces = await listMemberships(getDatabase().db, user.id);
  const workspace =
    workspaces.find((w) => w.workspaceId === session.activeOrganizationId) ?? workspaces[0];
  if (!workspace) redirect("/onboarding");
  const meta = await requestMeta();
  return {
    ctx: {
      userId: user.id,
      workspaceId: workspace.workspaceId,
      role: workspace.role,
      requestId: uuidv7(),
      source: "ui",
      ip: meta.ip,
      userAgent: meta.headers.get("user-agent") ?? "",
    },
    user: { id: user.id, name: user.name, email: user.email },
    workspace,
    workspaces,
  };
}

/** Switches the active workspace; refuses workspaces the user does not belong to. */
export async function setActiveWorkspace(workspaceId: string): Promise<boolean> {
  const { user } = await requireUser();
  if (!(await findMembership(getDatabase().db, user.id, workspaceId))) return false;
  const h = await headers();
  await getAuth().api.setActiveOrganization({
    headers: h,
    body: { organizationId: workspaceId },
  });
  return true;
}

/** SECURITY.md §2: invitation acceptance is limited per IP and per account. */
export async function limitInvitationAccept(userId: string): Promise<void> {
  const { ip } = await requestMeta();
  const { db } = getDatabase();
  await accounts.guard(db, "invite-ip", ip, accounts.LIMITS.inviteIp);
  await accounts.guard(db, "invite-account", userId, accounts.LIMITS.inviteAccount);
}

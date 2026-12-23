/** The permission matrix (SECURITY.md §3.2). A test compares it with that table; change both. */
import { type Ctx, ROLES, type Role } from "./context";
import { Forbidden } from "./errors";

/** true = allowed, "own" = only on own/assigned records. Missing role = denied. */
type Grant = Partial<Record<Role, true | "own">>;

const roles = (...r: Role[]): Grant => Object.fromEntries(r.map((x) => [x, true]));
const everyone = roles(...ROLES);
const admins = roles("owner", "admin");
const editors = roles("owner", "admin", "researcher");
const relationship = roles("owner", "admin", "researcher", "sales");
const notViewer = roles("owner", "admin", "researcher", "sales", "analyst");

export const PERMISSIONS = {
  "workspace:manage": roles("owner"),
  "member:invite": admins,
  "role:change": admins,
  "member:remove": admins,
  "connector:configure": admins,
  "project:create": editors,
  "project:update": editors,
  "project:archive": editors,
  "project:read": everyone,
  "campaign:create": editors,
  "campaign:run": editors,
  "campaign:cancel": editors,
  "campaign:read": everyone,
  "lead:review": editors,
  "lead:read": everyone,
  "supplier:create": relationship,
  "supplier:update": relationship,
  "supplier:delete": editors,
  "supplier:archive": editors,
  "supplier:merge": editors,
  "supplier:read": everyone,
  "contact:read": notViewer,
  "interaction:create": relationship,
  "follow_up:create": relationship,
  "follow_up:update": { ...editors, sales: "own" },
  "pipeline:move": relationship,
  "quote:create": relationship,
  "quote:update": relationship,
  "rating:create": notViewer,
  "import:run": editors,
  "export:run": notViewer,
  "report:read": everyone,
  "report:export": everyone,
  "audit:read": roles("owner", "admin", "analyst"),
  "ai:use": notViewer,
  "ai:configure": admins,
  "backup:run": admins,
  "workspace:export": admins,
} as const satisfies Record<string, Grant>;

export type Permission = keyof typeof PERMISSIONS;

export function can(
  ctx: Pick<Ctx, "role">,
  permission: Permission,
  record: { isOwn?: boolean } = {},
): boolean {
  const grant = (PERMISSIONS[permission] as Grant)[ctx.role];
  if (grant === "own") return record.isOwn === true;
  return grant === true;
}

/** First line of every use case. */
export function assertCan(
  ctx: Pick<Ctx, "role">,
  permission: Permission,
  record: { isOwn?: boolean } = {},
): void {
  if (!can(ctx, permission, record)) throw new Forbidden(`Missing permission: ${permission}`);
}

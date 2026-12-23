import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AUDIT_ACTIONS, auditFilter, listAuditEvents, redact } from "@/modules/audit";
import {
  acceptInvitation,
  assignableRoles,
  changeRole,
  createInvitation,
  createWorkspace,
  getSettings,
  getTeam,
  removeMember,
  revokeInvitation,
  transferOwnership,
  updateSettings,
} from "@/modules/workspace";
import { type Ctx, ROLES, type Role } from "@/platform/context";
import type { Database } from "@/platform/db";
import { Conflict, Forbidden, NotFound } from "@/platform/errors";
import { uuidv7 } from "@/platform/ids";
import { appDatabase, migrateTestDb, ownerPool } from "../helpers/db";

let owner: Pool;
let database: Database;

async function newUser() {
  const id = uuidv7();
  await owner.query('INSERT INTO "user" (id, name, email) VALUES ($1, $2, $3)', [
    id,
    "کاربر",
    `m-${id}@example.com`,
  ]);
  return id;
}

const ctxFor = (workspaceId: string, userId: string, role: Role): Ctx => ({
  workspaceId,
  userId,
  role,
  requestId: randomUUID(),
  source: "ui",
  ip: "198.51.100.1",
});
const actor = (userId: string) => ({ userId, requestId: randomUUID() });

async function setup() {
  const userId = await newUser();
  const { workspaceId } = await createWorkspace(database, userId, { name: "تیم" });
  return ctxFor(workspaceId, userId, "owner");
}

/** Joins through the real invitation flow. */
async function join(boss: Ctx, role: Role) {
  const userId = await newUser();
  const { token } = await createInvitation(database, boss, { role });
  await acceptInvitation(database, actor(userId), token);
  const { members } = await getTeam(database, boss);
  const memberId = members.find((m) => m.userId === userId)?.memberId ?? "";
  return { ctx: ctxFor(boss.workspaceId, userId, role), memberId, userId };
}

const roleOf = async (boss: Ctx, userId: string) =>
  (await getTeam(database, boss)).members.find((m) => m.userId === userId)?.role;

beforeAll(async () => {
  await migrateTestDb();
  owner = ownerPool();
  database = appDatabase();
});
afterAll(async () => {
  await owner.end();
  await database.close();
});

describe("invitations (E2-S1)", () => {
  it("creates a membership with the invited role and stores only the token hash", async () => {
    const boss = await setup();
    const { token } = await createInvitation(database, boss, { role: "sales" });
    const stored = await owner.query("SELECT * FROM invitation WHERE organization_id = $1", [
      boss.workspaceId,
    ]);
    expect(JSON.stringify(stored.rows)).not.toContain(token);
    const userId = await newUser();
    await acceptInvitation(database, actor(userId), token);
    expect(await roleOf(boss, userId)).toBe("sales");
  });

  it("is single use", async () => {
    const boss = await setup();
    const { token } = await createInvitation(database, boss, { role: "viewer" });
    await acceptInvitation(database, actor(await newUser()), token);
    await expect(acceptInvitation(database, actor(await newUser()), token)).rejects.toThrow(
      NotFound,
    );
  });

  it("lets exactly one of two simultaneous accepts win", async () => {
    const boss = await setup();
    const { token } = await createInvitation(database, boss, { role: "viewer" });
    const users = [await newUser(), await newUser()];
    const results = await Promise.allSettled(
      users.map((u) => acceptInvitation(database, actor(u), token)),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await getTeam(database, boss)).members).toHaveLength(2);
  });

  it("rejects expired, revoked and made-up links", async () => {
    const boss = await setup();
    const expired = await createInvitation(database, boss, { role: "viewer" });
    await owner.query(
      "UPDATE invitation SET expires_at = now() - interval '1 second' WHERE organization_id = $1",
      [boss.workspaceId],
    );
    const revoked = await createInvitation(database, boss, { role: "viewer" });
    const [pending] = (await getTeam(database, boss)).invitations;
    await revokeInvitation(database, boss, pending?.id ?? "");
    for (const token of [expired.token, revoked.token, "x".repeat(43)]) {
      await expect(acceptInvitation(database, actor(await newUser()), token)).rejects.toThrow(
        NotFound,
      );
    }
  });

  it("keeps the link usable when an existing member opens it", async () => {
    const boss = await setup();
    const { token } = await createInvitation(database, boss, { role: "viewer" });
    await expect(acceptInvitation(database, actor(boss.userId), token)).rejects.toThrow(Conflict);
    await acceptInvitation(database, actor(await newUser()), token);
  });

  it("cannot revoke another workspace's invitation", async () => {
    const a = await setup();
    const b = await setup();
    await createInvitation(database, b, { role: "viewer" });
    const [theirs] = (await getTeam(database, b)).invitations;
    await expect(revokeInvitation(database, a, theirs?.id ?? "")).rejects.toThrow(NotFound);
  });
});

describe("member management (E2-S2)", () => {
  it("never removes or demotes the last owner", async () => {
    const boss = await setup();
    const me = (await getTeam(database, boss)).members[0]?.memberId ?? "";
    await expect(removeMember(database, boss, me)).rejects.toThrow(Conflict);
    await expect(changeRole(database, boss, { memberId: me, role: "admin" })).rejects.toThrow(
      Conflict,
    );
  });

  it("transfers ownership atomically", async () => {
    const boss = await setup();
    const sales = await join(boss, "sales");
    await transferOwnership(database, boss, sales.memberId);
    const asNewOwner = { ...sales.ctx, role: "owner" as const };
    expect(await roleOf(asNewOwner, sales.userId)).toBe("owner");
    expect(await roleOf(asNewOwner, boss.userId)).toBe("admin");
    // The old owner's stale ctx no longer works.
    await expect(transferOwnership(database, boss, sales.memberId)).rejects.toThrow(Forbidden);
  });

  it("lets an admin manage ordinary members but not admins or the owner", async () => {
    const boss = await setup();
    const admin = await join(boss, "admin");
    const other = await join(boss, "admin");
    const viewer = await join(boss, "viewer");
    const ownerMember = (await getTeam(database, boss)).members[0]?.memberId ?? "";
    await changeRole(database, admin.ctx, { memberId: viewer.memberId, role: "analyst" });
    await expect(
      changeRole(database, admin.ctx, { memberId: viewer.memberId, role: "admin" }),
    ).rejects.toThrow(Forbidden);
    await expect(removeMember(database, admin.ctx, other.memberId)).rejects.toThrow(Forbidden);
    await expect(removeMember(database, admin.ctx, ownerMember)).rejects.toThrow(Forbidden);
    await expect(createInvitation(database, admin.ctx, { role: "admin" })).rejects.toThrow(
      Forbidden,
    );
    await removeMember(database, admin.ctx, viewer.memberId);
    expect(await roleOf(boss, viewer.userId)).toBeUndefined();
  });

  it("nobody can invite an owner", async () => {
    for (const role of ROLES) expect(assignableRoles(role)).not.toContain("owner");
    await expect(createInvitation(database, await setup(), { role: "owner" })).rejects.toThrow(
      Forbidden,
    );
  });

  it("cannot touch a member of another workspace", async () => {
    const a = await setup();
    const b = await setup();
    const theirs = await join(b, "sales");
    await expect(removeMember(database, a, theirs.memberId)).rejects.toThrow(NotFound);
    await expect(
      changeRole(database, a, { memberId: theirs.memberId, role: "viewer" }),
    ).rejects.toThrow(NotFound);
    expect(await roleOf(b, theirs.userId)).toBe("sales");
  });
});

describe("role × action against the real services (E2-S5)", () => {
  const actions: Record<string, { allowed: Role[]; run: (ctx: Ctx, target: string) => unknown }> = {
    invite: {
      allowed: ["owner", "admin"],
      run: (ctx) => createInvitation(database, ctx, { role: "viewer" }),
    },
    team: { allowed: ["owner", "admin"], run: (ctx) => getTeam(database, ctx) },
    changeRole: {
      allowed: ["owner", "admin"],
      run: (ctx, memberId) => changeRole(database, ctx, { memberId, role: "analyst" }),
    },
    remove: {
      allowed: ["owner", "admin"],
      run: (ctx, memberId) => removeMember(database, ctx, memberId),
    },
    transfer: {
      allowed: ["owner"],
      run: (ctx, memberId) => transferOwnership(database, ctx, memberId),
    },
    settings: {
      allowed: ["owner"],
      run: (ctx) =>
        updateSettings(database, ctx, {
          name: "نام نو",
          currencyDisplay: "rial",
          retentionDays: 90,
        }),
    },
    audit: {
      allowed: ["owner", "admin", "analyst"],
      run: (ctx) => listAuditEvents(database, ctx, auditFilter.parse({})),
    },
  };

  for (const [name, { allowed, run }] of Object.entries(actions)) {
    it(name, async () => {
      for (const role of ROLES) {
        const boss = await setup();
        const acting = role === "owner" ? boss : (await join(boss, role)).ctx;
        const target = await join(boss, "viewer");
        const attempt = Promise.resolve(run(acting, target.memberId));
        if (allowed.includes(role)) await expect(attempt, role).resolves.not.toThrow();
        else await expect(attempt, role).rejects.toThrow(Forbidden);
      }
    }, 30_000);
  }
});

describe("audit log (E2-S3)", () => {
  it("records every workspace mutation with actor, request id and ip", async () => {
    const boss = await setup();
    const sales = await join(boss, "sales"); // invite + join
    await changeRole(database, boss, { memberId: sales.memberId, role: "analyst" });
    await createInvitation(database, boss, { role: "viewer" });
    const [pending] = (await getTeam(database, boss)).invitations;
    await revokeInvitation(database, boss, pending?.id ?? "");
    await updateSettings(database, boss, {
      name: "تیم جدید",
      currencyDisplay: "rial",
      retentionDays: 100,
    });
    const viewer = await join(boss, "viewer");
    await removeMember(database, boss, viewer.memberId);
    await transferOwnership(database, boss, sales.memberId);

    const asOwner = { ...sales.ctx, role: "owner" as const };
    const { events } = await listAuditEvents(database, asOwner, auditFilter.parse({}));
    expect(new Set(events.map((e) => e.action))).toEqual(
      // Catalog and project actions are covered in projects.test.ts.
      new Set(
        AUDIT_ACTIONS.filter((a) => /^(workspace|member)\./.test(a) && a !== "workspace.export"),
      ),
    );
    for (const e of events) {
      expect(e.actorId, e.action).toBeTruthy();
      expect(e.requestId, e.action).toBeTruthy();
    }
    const change = events.find((e) => e.action === "member.role_change");
    expect(change?.ip).toBe("198.51.100.1");
    expect(change?.diff).toMatchObject({ before: { role: "sales" }, after: { role: "analyst" } });
    const settings = events.find((e) => e.action === "workspace.settings_update");
    expect(settings?.diff).toMatchObject({ after: { retentionDays: 100 } });
  });

  it("records nothing when the change fails or changes nothing", async () => {
    const boss = await setup();
    const count = async () => (await listAuditEvents(database, boss, auditFilter.parse({}))).total;
    const before = await count();
    const me = (await getTeam(database, boss)).members[0]?.memberId ?? "";
    await expect(removeMember(database, boss, me)).rejects.toThrow(Conflict);
    const current = await getSettings(database, boss);
    await updateSettings(database, boss, {
      name: current.name,
      currencyDisplay: current.currencyDisplay as "rial" | "toman",
      retentionDays: current.retentionDays,
    });
    expect(await count()).toBe(before);
  });

  it("filters by action, actor and date", async () => {
    const boss = await setup();
    await join(boss, "viewer");
    const total = async (query: Record<string, string>) =>
      (await listAuditEvents(database, boss, auditFilter.parse(query))).total;
    expect(await total({ action: "member.join" })).toBe(1);
    expect(await total({ actorId: boss.userId })).toBe(2);
    expect(await total({ from: "2000-01-01", to: "2000-01-02" })).toBe(0);
  });

  it("is append-only for wf_app and invisible to other workspaces", async () => {
    const a = await setup();
    const b = await setup();
    for (const statement of [
      sql`UPDATE audit_events SET action = 'x'`,
      sql`DELETE FROM audit_events`,
      sql`TRUNCATE audit_events`,
    ]) {
      const err = await database
        .withWorkspace(a, (tx) => tx.execute(statement))
        .then(
          () => null,
          (e: Error) => e,
        );
      expect((err?.cause as Error | undefined)?.message).toMatch(/permission denied/);
    }
    const foreign = await database.withWorkspace(a, (tx) =>
      tx.execute(sql`SELECT 1 FROM audit_events WHERE workspace_id = ${b.workspaceId}`),
    );
    expect(foreign.rows).toEqual([]);
    await expect(database.pool.query("SELECT * FROM auth_events")).rejects.toThrow(
      /permission denied/,
    );
  });

  it("redacts sensitive keys", () => {
    expect(
      redact({ a: { password: "p", tokenHash: "t" }, list: [{ apiKey: "k" }], ok: 1 }),
    ).toEqual({
      a: { password: "[REDACTED]", tokenHash: "[REDACTED]" },
      list: [{ apiKey: "[REDACTED]" }],
      ok: 1,
    });
  });
});

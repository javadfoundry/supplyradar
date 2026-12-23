import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AUDIT_ACTIONS, auditFilter, listAuditEvents } from "@/modules/audit";
import {
  addNote,
  createFollowUp,
  getActivity,
  listMyFollowUps,
  logInteraction,
  saveRating,
  setFollowUpStatus,
} from "@/modules/interactions";
import { createSupplier } from "@/modules/suppliers";
import { createWorkspace } from "@/modules/workspace";
import { type Ctx, ROLES, type Role } from "@/platform/context";
import type { Database } from "@/platform/db";
import { Forbidden, NotFound } from "@/platform/errors";
import { uuidv7 } from "@/platform/ids";
import { appDatabase, migrateTestDb, ownerPool } from "../helpers/db";

let owner: Pool;
let database: Database;

async function setup() {
  const userId = uuidv7();
  await owner.query('INSERT INTO "user" (id, name, email) VALUES ($1, $2, $3)', [
    userId,
    "کاربر",
    `c-${userId}@example.com`,
  ]);
  const { workspaceId } = await createWorkspace(database, userId, { name: "تیم" });
  const ctx: Ctx = { workspaceId, userId, role: "owner", requestId: randomUUID(), source: "ui" };
  const made = await createSupplier(database, ctx, { name: "تأمین", type: "wholesaler" });
  if (made.status !== "created") throw new Error("not created");
  return { ctx, supplierId: made.id };
}
const as = (ctx: Ctx, role: Role): Ctx => ({ ...ctx, role });
const scores = { price: 4, reliability: 5, speed: 3, quality: 4, shipping: 2 };

beforeAll(async () => {
  await migrateTestDb();
  owner = ownerPool();
  database = appDatabase();
});
afterAll(async () => {
  await owner.end();
  await database.close();
});

describe("timeline and follow-ups (E4-S4)", () => {
  it("merges notes and interactions, newest first, reading local time as Tehran", async () => {
    const { ctx, supplierId } = await setup();
    await logInteraction(database, ctx, {
      supplierId,
      kind: "call",
      direction: "outbound",
      summary: "قیمت گرفتیم",
      occurredAt: "2026-01-05T10:00",
    });
    await addNote(database, ctx, { supplierId, body: "یادداشت" });
    const { timeline } = await getActivity(database, ctx, supplierId);
    expect(timeline.map((e) => e.type)).toEqual(["note", "interaction"]);
    expect(timeline[1]?.at.toISOString()).toBe("2026-01-05T06:30:00.000Z");
  });

  it("flags overdue open follow-ups until they are done", async () => {
    const { ctx, supplierId } = await setup();
    await createFollowUp(database, ctx, { supplierId, title: "قدیمی", dueAt: "2020-01-01T09:00" });
    await createFollowUp(database, ctx, { supplierId, title: "آینده", dueAt: "2090-01-01T09:00" });
    const mine = await listMyFollowUps(database, ctx);
    expect(mine.map((f) => [f.title, f.overdue])).toEqual([
      ["قدیمی", true],
      ["آینده", false],
    ]);
    await setFollowUpStatus(database, ctx, { id: mine[0]?.id ?? "", status: "done" });
    expect(await listMyFollowUps(database, ctx)).toHaveLength(1);
    expect((await getActivity(database, ctx, supplierId)).followUps[0]?.overdue).toBe(false);
  });

  it("lets sales update only a follow-up assigned to them", async () => {
    const { ctx, supplierId } = await setup();
    await createFollowUp(database, ctx, { supplierId, title: "کار", dueAt: "2090-01-01T09:00" });
    const id = (await listMyFollowUps(database, ctx))[0]?.id ?? "";
    const stranger = { ...as(ctx, "sales"), userId: uuidv7() };
    await expect(setFollowUpStatus(database, stranger, { id, status: "done" })).rejects.toThrow(
      Forbidden,
    );
    await setFollowUpStatus(database, as(ctx, "sales"), { id, status: "done" });
  });
});

describe("ratings (E4-S7)", () => {
  it("keeps one rating per person and averages across people", async () => {
    const { ctx, supplierId } = await setup();
    await saveRating(database, ctx, { supplierId, ...scores });
    await saveRating(database, ctx, { supplierId, ...scores, price: 2 });
    const second = uuidv7();
    await owner.query('INSERT INTO "user" (id, name, email) VALUES ($1, $2, $3)', [
      second,
      "دوم",
      `r-${second}@example.com`,
    ]);
    await saveRating(database, { ...ctx, userId: second }, { supplierId, ...scores, price: 4 });
    const { ratings } = await getActivity(database, ctx, supplierId);
    expect(ratings.count).toBe(2);
    expect(ratings.averages.price).toBe(3);
    await expect(saveRating(database, ctx, { supplierId, ...scores, price: 6 })).rejects.toThrow();
  });
});

describe("isolation, permissions, audit", () => {
  it("cannot write to another workspace's supplier", async () => {
    const mine = await setup();
    const theirs = await setup();
    const { supplierId } = theirs;
    await expect(addNote(database, mine.ctx, { supplierId, body: "x" })).rejects.toThrow(NotFound);
    await expect(saveRating(database, mine.ctx, { supplierId, ...scores })).rejects.toThrow(
      NotFound,
    );
    expect((await getActivity(database, mine.ctx, supplierId)).timeline).toEqual([]);
  });

  it.each(ROLES)("role %s follows the matrix", async (role) => {
    const { ctx: boss, supplierId } = await setup();
    const ctx = as(boss, role);
    const may = async (allowed: boolean, run: () => Promise<unknown>) => {
      if (allowed) await run();
      else await expect(run()).rejects.toThrow(Forbidden);
    };
    const writer = ["owner", "admin", "researcher", "sales"].includes(role);
    await may(writer, () => addNote(database, ctx, { supplierId, body: "x" }));
    await may(writer, () =>
      createFollowUp(database, ctx, { supplierId, title: "کار", dueAt: "2090-01-01T09:00" }),
    );
    await may(role !== "viewer", () => saveRating(database, ctx, { supplierId, ...scores }));
  });

  it("audits every activity action", async () => {
    const { ctx, supplierId } = await setup();
    await addNote(database, ctx, { supplierId, body: "x" });
    await logInteraction(database, ctx, {
      supplierId,
      kind: "call",
      direction: "inbound",
      summary: "x",
    });
    await createFollowUp(database, ctx, { supplierId, title: "کار", dueAt: "2090-01-01T09:00" });
    const id = (await listMyFollowUps(database, ctx))[0]?.id ?? "";
    await setFollowUpStatus(database, ctx, { id, status: "cancelled" });
    await saveRating(database, ctx, { supplierId, ...scores });
    const { events } = await listAuditEvents(database, ctx, auditFilter.parse({}));
    const expected = AUDIT_ACTIONS.filter((a) => /^(note|interaction|follow_up|rating)\./.test(a));
    for (const action of expected) expect(events.map((e) => e.action)).toContain(action);
  });
});

import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { supplierMerges } from "@/db/schema/suppliers";
import { AUDIT_ACTIONS, auditFilter, listAuditEvents } from "@/modules/audit";
import { createCategory, listCities } from "@/modules/catalog";
import { addNote, getActivity, saveRating } from "@/modules/interactions";
import { addToPipeline, getBoard } from "@/modules/pipeline";
import { createProject } from "@/modules/projects";
import { addQuote, compareQuotes } from "@/modules/quotes";
import {
  addAddress,
  addContact,
  addOffering,
  archiveSupplier,
  createSupplier,
  deleteView,
  getSupplier,
  listMergeCandidates,
  listSavedViews,
  listSuppliers,
  mergeSuppliers,
  removeContact,
  restoreSupplier,
  type SupplierCreateInput,
  saveView,
  supplierFilter,
  updateSupplier,
} from "@/modules/suppliers";
import { createWorkspace } from "@/modules/workspace";
import { type Ctx, ROLES, type Role } from "@/platform/context";
import type { Database } from "@/platform/db";
import { Conflict, Forbidden, NotFound } from "@/platform/errors";
import { uuidv7 } from "@/platform/ids";
import { appDatabase, migrateTestDb, ownerPool } from "../helpers/db";

let owner: Pool;
let database: Database;

async function setup(): Promise<Ctx> {
  const userId = uuidv7();
  await owner.query('INSERT INTO "user" (id, name, email) VALUES ($1, $2, $3)', [
    userId,
    "کاربر",
    `s-${userId}@example.com`,
  ]);
  const { workspaceId } = await createWorkspace(database, userId, { name: "تیم" });
  return { workspaceId, userId, role: "owner", requestId: randomUUID(), source: "ui" };
}
const as = (ctx: Ctx, role: Role): Ctx => ({ ...ctx, role });

async function make(ctx: Ctx, input: Partial<SupplierCreateInput> & { name: string }) {
  const result = await createSupplier(database, ctx, { type: "wholesaler", ...input });
  if (result.status !== "created") throw new Error("unexpected duplicate warning");
  return result.id;
}
const search = async (ctx: Ctx, query: Record<string, string>) =>
  (await listSuppliers(database, ctx, supplierFilter.parse(query))).rows.map((r) => r.name);
const base = (id: string) => ({ id, name: "نام", type: "wholesaler", status: "active" }) as const;

beforeAll(async () => {
  await migrateTestDb();
  owner = ownerPool();
  database = appDatabase();
});
afterAll(async () => {
  await owner.end();
  await database.close();
});

describe("duplicate detection (E4-S9)", () => {
  it("warns on a similar name, ignoring legal words, and allows an explicit override", async () => {
    const ctx = await setup();
    const id = await make(ctx, { name: "شرکت بازرگانی كاوه نساجی" });
    const again = await createSupplier(database, ctx, { name: "کاوه نساجی", type: "wholesaler" });
    expect(again).toEqual({
      status: "duplicates",
      matches: [{ id, name: "شرکت بازرگانی كاوه نساجی", reasons: ["name"] }],
    });
    await make(ctx, { name: "کاوه نساجی", allowDuplicates: true });
  });

  it("never records the same number on two suppliers, however it is written", async () => {
    const ctx = await setup();
    await make(ctx, { name: "الف تجارت", mobile: "09121234567" });
    const input = { name: "ب دیگر", type: "wholesaler", mobile: "+98 912 123 4567" } as const;
    expect(await createSupplier(database, ctx, input)).toMatchObject({ status: "duplicates" });
    await expect(
      createSupplier(database, ctx, { ...input, allowDuplicates: true }),
    ).rejects.toThrow(Conflict);
    // The rejected create left nothing behind.
    expect(await search(ctx, {})).toEqual(["الف تجارت"]);
  });
});

describe("contacts, addresses, offerings (E4-S2, E4-S3)", () => {
  it("keeps one primary contact and the raw value of an unreadable number", async () => {
    const ctx = await setup();
    const id = await make(ctx, { name: "تأمین", mobile: "09121234567" });
    await addContact(database, ctx, {
      supplierId: id,
      kind: "phone",
      value: "داخلی ۱۲",
      isPrimary: true,
    });
    const { contacts } = await getSupplier(database, ctx, id);
    expect(contacts?.map((c) => [c.kind, c.isPrimary, c.valueNorm])).toEqual([
      ["phone", true, null],
      ["mobile", false, "+989121234567"],
    ]);
    await removeContact(database, ctx, id, contacts?.[0]?.id ?? "");
    expect((await getSupplier(database, ctx, id)).contacts).toHaveLength(1);
  });
});

describe("search and filters (E4-S8)", () => {
  it("finds Persian text across letter variants, offerings, tags, typos and phones", async () => {
    const ctx = await setup();
    const id = await make(ctx, { name: "پارچه‌سرای كيان", mobile: "09351112233" });
    await make(ctx, { name: "لوازم خانگی نور" });
    await addOffering(database, ctx, { supplierId: id, text: "مخمل ترک" });
    await updateSupplier(database, ctx, { ...base(id), name: "پارچه‌سرای كيان", tags: ["ویژه"] });

    for (const q of ["کیان", "پارچه سرای", "مخمل", "ویژه", "مخمل كيان", "۰۹۳۵۱۱۱۲۲۳۳", "1112233"]) {
      expect(await search(ctx, { q }), q).toEqual(["پارچه‌سرای كيان"]);
    }
    expect(await search(ctx, { q: "پارچه سرایی" })).toEqual(["پارچه‌سرای كيان"]);
    expect(await search(ctx, { q: "یخچال" })).toEqual([]);
    expect(await search(ctx, { q: "100%" })).toEqual([]);
    // A viewer must not be able to probe for numbers.
    expect(await search(as(ctx, "viewer"), { q: "09351112233" })).toEqual([]);
  });

  it("filters by city, category subtree, type and archive", async () => {
    const ctx = await setup();
    const city = (await listCities(database)).find((c) => c.name === "کاشان")?.code ?? "";
    const parent = await createCategory(database, ctx, { name: "پوشاک" });
    const child = await createCategory(database, ctx, { name: "فرش", parentId: parent.id });
    const id = await make(ctx, { name: "فرش کاشان", type: "manufacturer" });
    await make(ctx, { name: "دیگری" });
    await addAddress(database, ctx, { supplierId: id, cityCode: city });
    await updateSupplier(database, ctx, {
      ...base(id),
      name: "فرش کاشان",
      type: "manufacturer",
      categoryIds: [child.id],
    });
    for (const q of [{ cityCode: city }, { categoryId: parent.id }, { type: "manufacturer" }]) {
      expect(await search(ctx, q)).toEqual(["فرش کاشان"]);
    }
    await archiveSupplier(database, ctx, id);
    expect(await search(ctx, {})).toEqual(["دیگری"]);
    expect(await search(ctx, { archived: "1" })).toEqual(["فرش کاشان"]);
    await expect(addOffering(database, ctx, { supplierId: id, text: "گلیم" })).rejects.toThrow(
      Conflict,
    );
    await restoreSupplier(database, ctx, id);
  });
});

describe("do-not-contact (E4-S10)", () => {
  it("requires a reason and is listed", async () => {
    const ctx = await setup();
    const id = await make(ctx, { name: "تأمین" });
    await expect(
      updateSupplier(database, ctx, { ...base(id), doNotContact: true }),
    ).rejects.toThrow();
    await updateSupplier(database, ctx, {
      ...base(id),
      doNotContact: true,
      doNotContactReason: "درخواست خودشان",
    });
    const rows = (await listSuppliers(database, ctx, supplierFilter.parse({}))).rows;
    expect(rows[0]?.doNotContact).toBe(true);
  });
});

describe("isolation, permissions, audit (E4-S1)", () => {
  it("cannot reach another workspace's supplier", async () => {
    const mine = await setup();
    const theirs = await setup();
    const id = await make(theirs, { name: "آن‌ها", mobile: "09121234567" });
    await expect(getSupplier(database, mine, id)).rejects.toThrow(NotFound);
    await expect(
      addContact(database, mine, {
        supplierId: id,
        kind: "email",
        value: "a@b.ir",
        isPrimary: false,
      }),
    ).rejects.toThrow(NotFound);
    await expect(archiveSupplier(database, mine, id)).rejects.toThrow(NotFound);
    // The same number and name are free in another workspace.
    await make(mine, { name: "آن‌ها", mobile: "09121234567" });
  });

  it.each(ROLES)("role %s follows the matrix", async (role) => {
    const boss = await setup();
    const id = await make(boss, { name: "تأمین", mobile: "09121234567" });
    const ctx = as(boss, role);
    const { contacts } = await getSupplier(database, ctx, id);
    expect(contacts === null).toBe(role === "viewer");

    const may = async (allowed: boolean, run: () => Promise<unknown>) => {
      if (allowed) await run();
      else await expect(run()).rejects.toThrow(Forbidden);
    };
    const writer = ["owner", "admin", "researcher", "sales"].includes(role);
    await may(writer, () => make(ctx, { name: "کاملا متفاوت" }));
    await may(writer, () => updateSupplier(database, ctx, base(id)));
    await may(["owner", "admin", "researcher"].includes(role), () =>
      archiveSupplier(database, ctx, id),
    );
  });

  it("audits every supplier action", async () => {
    const ctx = await setup();
    const id = await make(ctx, { name: "تأمین" });
    await updateSupplier(database, ctx, base(id));
    await archiveSupplier(database, ctx, id);
    await restoreSupplier(database, ctx, id);
    const { events } = await listAuditEvents(database, ctx, auditFilter.parse({}));
    const mine = AUDIT_ACTIONS.filter((a) => /^supplier\.(?!merge)/.test(a));
    expect(new Set(events.map((e) => e.action))).toEqual(new Set([...mine, "workspace.create"]));
  });
});

describe("merge (E4-S9)", () => {
  it("moves history, contacts and quotes to the winner and keeps a snapshot", async () => {
    const ctx = await setup();
    const winner = await make(ctx, { name: "کاوه", mobile: "09121111111" });
    const loser = await make(ctx, {
      name: "شرکت کاوه",
      mobile: "09122222222",
      allowDuplicates: true,
    });
    const { id: projectId } = await createProject(database, ctx, { title: "پ۱", criteria: {} });
    const { id: shared } = await createProject(database, ctx, { title: "پ۲", criteria: {} });
    await addToPipeline(database, ctx, { projectId: shared, supplierId: winner });
    await addToPipeline(database, ctx, { projectId: shared, supplierId: loser });
    const quote = { supplierId: loser, productName: "x", unit: "y", unitPrice: 10 };
    await addQuote(database, ctx, { ...quote, projectId });
    await addNote(database, ctx, { supplierId: loser, body: "یادداشت" });
    const scores = { price: 3, reliability: 3, speed: 3, quality: 3, shipping: 3 };
    await saveRating(database, ctx, { supplierId: winner, ...scores });
    await saveRating(database, ctx, { supplierId: loser, ...scores, price: 1 });

    expect((await listMergeCandidates(database, ctx, winner))[0]).toMatchObject({
      id: loser,
      likely: true,
    });
    await mergeSuppliers(database, ctx, { winnerId: winner, loserId: loser });

    const data = await getSupplier(database, ctx, winner);
    expect(data.contacts?.map((c) => c.valueNorm).sort()).toEqual([
      "+989121111111",
      "+989122222222",
    ]);
    expect(data.contacts?.filter((c) => c.isPrimary)).toHaveLength(1);
    const activity = await getActivity(database, ctx, winner);
    expect(activity.timeline).toHaveLength(1);
    expect(activity.ratings).toMatchObject({ count: 1, averages: { price: 3 } });
    expect((await compareQuotes(database, ctx, projectId))[0]?.rows[0]?.supplierId).toBe(winner);
    for (const p of [projectId, shared]) {
      expect((await getBoard(database, ctx, p)).cards.map((c) => c.supplierId)).toEqual([winner]);
    }
    const snapshot = await database.withWorkspace(ctx, (tx) => tx.select().from(supplierMerges));
    expect(JSON.stringify(snapshot[0]?.snapshot)).toContain("شرکت کاوه");
    await expect(restoreSupplier(database, ctx, loser)).rejects.toThrow(Conflict);
    await expect(
      mergeSuppliers(database, ctx, { winnerId: winner, loserId: loser }),
    ).rejects.toThrow(Conflict);
    await expect(database.pool.query("DELETE FROM supplier_merges")).rejects.toThrow(
      /permission denied/,
    );
  });

  it("needs merge permission and both records in the workspace", async () => {
    const ctx = await setup();
    const a = await make(ctx, { name: "الف تجارت" });
    const b = await make(await setup(), { name: "ب تجارت" });
    await expect(mergeSuppliers(database, ctx, { winnerId: a, loserId: b })).rejects.toThrow(
      NotFound,
    );
    await expect(
      mergeSuppliers(database, as(ctx, "sales"), { winnerId: a, loserId: b }),
    ).rejects.toThrow(Forbidden);
  });
});

describe("saved views (E4-S8)", () => {
  it("are personal and keep only known filter keys", async () => {
    const ctx = await setup();
    await saveView(database, ctx, { name: "عمده", query: "type=wholesaler&page=3&evil=1&q=" });
    await saveView(database, ctx, { name: "عمده", query: "type=importer" });
    expect((await listSavedViews(database, ctx)).map((v) => v.query)).toEqual([
      "type=importer&sort=updated",
    ]);
    const other = { ...ctx, userId: uuidv7() };
    expect(await listSavedViews(database, other)).toEqual([]);
    const id = (await listSavedViews(database, ctx))[0]?.id ?? "";
    await deleteView(database, other, id);
    expect(await listSavedViews(database, ctx)).toHaveLength(1);
  });
});

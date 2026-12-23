import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { stageTransitions } from "@/db/schema/pipeline";
import { AUDIT_ACTIONS, auditFilter, listAuditEvents } from "@/modules/audit";
import { addToPipeline, getBoard, moveStage, removeFromPipeline } from "@/modules/pipeline";
import { addProjectProduct, archiveProject, createProject, getProject } from "@/modules/projects";
import { addQuote, compareQuotes, deleteQuote } from "@/modules/quotes";
import { createSupplier } from "@/modules/suppliers";
import { createWorkspace, updateSettings } from "@/modules/workspace";
import { type Ctx, ROLES, type Role } from "@/platform/context";
import type { Database } from "@/platform/db";
import { Conflict, Forbidden, NotFound } from "@/platform/errors";
import { uuidv7 } from "@/platform/ids";
import { appDatabase, migrateTestDb, ownerPool } from "../helpers/db";

let owner: Pool;
let database: Database;

async function setup() {
  const userId = uuidv7();
  await owner.query('INSERT INTO "user" (id, name, email) VALUES ($1, $2, $3)', [
    userId,
    "کاربر",
    `k-${userId}@example.com`,
  ]);
  const { workspaceId } = await createWorkspace(database, userId, { name: "تیم" });
  const ctx: Ctx = { workspaceId, userId, role: "owner", requestId: randomUUID(), source: "ui" };
  const { id: projectId } = await createProject(database, ctx, { title: "پروژه", criteria: {} });
  const supplier = async (name: string) => {
    const made = await createSupplier(database, ctx, {
      name,
      type: "wholesaler",
      allowDuplicates: true,
    });
    if (made.status !== "created") throw new Error("not created");
    return made.id;
  };
  return { ctx, projectId, supplier, supplierId: await supplier("الف") };
}
const as = (ctx: Ctx, role: Role): Ctx => ({ ...ctx, role });

beforeAll(async () => {
  await migrateTestDb();
  owner = ownerPool();
  database = appDatabase();
});
afterAll(async () => {
  await owner.end();
  await database.close();
});

describe("pipeline (E4-S5)", () => {
  it("adds to the first stage once, moves, and keeps history", async () => {
    const { ctx, projectId, supplierId } = await setup();
    const { id } = await addToPipeline(database, ctx, { projectId, supplierId });
    expect((await addToPipeline(database, ctx, { projectId, supplierId })).id).toBe(id);
    const board = await getBoard(database, ctx, projectId);
    expect(board.cards.map((c) => c.stageId)).toEqual([board.stages[0]?.id]);

    const to = board.stages[2]?.id ?? "";
    await moveStage(database, ctx, { id, stageId: to });
    await moveStage(database, ctx, { id, stageId: to });
    expect((await getBoard(database, ctx, projectId)).cards[0]?.stageId).toBe(to);
    const history = await database.withWorkspace(ctx, (tx) =>
      tx.select().from(stageTransitions).where(eq(stageTransitions.projectSupplierId, id)),
    );
    expect(history).toHaveLength(2);
    // The history cannot be rewritten by the app role.
    await expect(database.pool.query("DELETE FROM stage_transitions")).rejects.toThrow(
      /permission denied/,
    );
  });

  it("refuses foreign stages, suppliers and boards, and archived projects", async () => {
    const mine = await setup();
    const theirs = await setup();
    const { id } = await addToPipeline(database, mine.ctx, mine);
    const foreign = (await getBoard(database, theirs.ctx, theirs.projectId)).stages[1]?.id ?? "";
    await expect(moveStage(database, mine.ctx, { id, stageId: foreign })).rejects.toThrow(NotFound);
    await expect(moveStage(database, theirs.ctx, { id, stageId: foreign })).rejects.toThrow(
      NotFound,
    );
    await expect(
      addToPipeline(database, mine.ctx, { ...mine, supplierId: theirs.supplierId }),
    ).rejects.toThrow(NotFound);
    await archiveProject(database, mine.ctx, mine.projectId);
    await expect(removeFromPipeline(database, mine.ctx, id)).rejects.toThrow(Conflict);
  });
});

describe("quotes (E4-S6)", () => {
  it("stores Rial, shows the latest per supplier cheapest first, never mixes units", async () => {
    const { ctx, projectId, supplierId, supplier } = await setup();
    await addProjectProduct(database, ctx, { projectId, name: "پارچه", unit: "متر" });
    const item = (await getProject(database, ctx, projectId)).products[0]?.id;
    const other = await supplier("بهار");
    const quote = (s: string, price: string, receivedAt: string, unit?: string) =>
      addQuote(database, ctx, {
        projectId,
        supplierId: s,
        projectProductId: item,
        unitPrice: price,
        receivedAt,
        unit,
      });
    await quote(supplierId, "۱۲۰,۰۰۰", "2026-01-01");
    await quote(supplierId, "90000", "2026-02-01");
    await quote(other, "95000", "2026-01-15");
    await quote(other, "5000", "2026-01-15", "یارد");

    const groups = await compareQuotes(database, ctx, projectId);
    expect(groups.map((g) => g.unit).sort()).toEqual(["متر", "یارد"].sort());
    const metre = groups.find((g) => g.unit === "متر");
    // Toman is the default display currency, so Rial is ten times the input.
    expect(metre?.rows.map((r) => [r.supplierName, r.unitPriceRial])).toEqual([
      ["الف", 900_000],
      ["بهار", 950_000],
    ]);
    expect(metre?.rows[0]?.history.map((h) => h.unitPriceRial)).toEqual([1_200_000]);
    // Quoting puts the supplier on the board.
    expect((await getBoard(database, ctx, projectId)).cards).toHaveLength(2);
  });

  it("takes the price as Rial when the workspace shows Rial", async () => {
    const { ctx, projectId, supplierId } = await setup();
    await updateSettings(database, ctx, {
      name: "تیم",
      currencyDisplay: "rial",
      retentionDays: 365,
    });
    await addQuote(database, ctx, {
      projectId,
      supplierId,
      productName: "نخ",
      unit: "کیلو",
      unitPrice: 5000,
    });
    expect((await compareQuotes(database, ctx, projectId))[0]?.rows[0]?.unitPriceRial).toBe(5000);
  });
});

describe("permissions and audit", () => {
  it.each(ROLES)("role %s follows the matrix", async (role) => {
    const { ctx: boss, projectId, supplierId } = await setup();
    const ctx = as(boss, role);
    await getBoard(database, ctx, projectId);
    await compareQuotes(database, ctx, projectId);
    const input = { projectId, supplierId, productName: "x", unit: "y", unitPrice: 10 };
    if (["owner", "admin", "researcher", "sales"].includes(role)) {
      await addQuote(database, ctx, input);
    } else {
      await expect(addQuote(database, ctx, input)).rejects.toThrow(Forbidden);
      await expect(addToPipeline(database, ctx, input)).rejects.toThrow(Forbidden);
    }
  });

  it("audits every pipeline and quote action", async () => {
    const { ctx, projectId, supplierId } = await setup();
    const { id } = await addQuote(database, ctx, {
      projectId,
      supplierId,
      productName: "x",
      unit: "y",
      unitPrice: 10,
    });
    const board = await getBoard(database, ctx, projectId);
    const card = board.cards[0]?.id ?? "";
    await moveStage(database, ctx, { id: card, stageId: board.stages[1]?.id ?? "" });
    await deleteQuote(database, ctx, id);
    await removeFromPipeline(database, ctx, card);
    const { events } = await listAuditEvents(database, ctx, auditFilter.parse({}));
    for (const action of AUDIT_ACTIONS.filter((a) => /^(pipeline|quote)\./.test(a))) {
      expect(events.map((e) => e.action)).toContain(action);
    }
  });
});

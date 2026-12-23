import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AUDIT_ACTIONS, auditFilter, listAuditEvents } from "@/modules/audit";
import {
  createCategory,
  createProduct,
  deleteCategory,
  deleteProduct,
  listCategories,
  listCities,
  listProducts,
  updateCategory,
  updateProduct,
} from "@/modules/catalog";
import {
  addProjectCity,
  addProjectProduct,
  archiveProject,
  createProject,
  getProject,
  listProjects,
  removeProjectCity,
  removeProjectProduct,
  restoreProject,
  updateProject,
} from "@/modules/projects";
import { createWorkspace } from "@/modules/workspace";
import { type Ctx, ROLES, type Role } from "@/platform/context";
import type { Database } from "@/platform/db";
import { Conflict, Forbidden, NotFound, ValidationFailed } from "@/platform/errors";
import { uuidv7 } from "@/platform/ids";
import { normalizeName } from "@/platform/text";
import { appDatabase, migrateTestDb, ownerPool } from "../helpers/db";

let owner: Pool;
let database: Database;
const TEHRAN = () => cityCode("تهران");

async function cityCode(name: string) {
  const city = (await listCities(database)).find((c) => c.name === name);
  if (!city) throw new Error(`missing city ${name}`);
  return city.code;
}

async function setup(): Promise<Ctx> {
  const userId = uuidv7();
  await owner.query('INSERT INTO "user" (id, name, email) VALUES ($1, $2, $3)', [
    userId,
    "کاربر",
    `p-${userId}@example.com`,
  ]);
  const { workspaceId } = await createWorkspace(database, userId, { name: "تیم" });
  return { workspaceId, userId, role: "owner", requestId: randomUUID(), source: "ui" };
}
/** Services authorize from `ctx.role`, so the role can be swapped without a second member. */
const as = (ctx: Ctx, role: Role): Ctx => ({ ...ctx, role });

const project = (title: string) => ({ title, criteria: {} });

beforeAll(async () => {
  await migrateTestDb();
  owner = ownerPool();
  database = appDatabase();
});
afterAll(async () => {
  await owner.end();
  await database.close();
});

describe("cities reference (E3-S1)", () => {
  it("is seeded with every province and normalized names", async () => {
    const r = await owner.query(
      "SELECT count(*)::int AS n, count(DISTINCT province)::int AS p FROM cities",
    );
    expect(r.rows[0]).toEqual({ n: 1354, p: 31 });
    const all = await owner.query("SELECT name_fa, name_norm FROM cities");
    for (const c of all.rows) expect(c.name_norm).toBe(normalizeName(c.name_fa));
  });

  it("is read-only for the app role", async () => {
    await expect(database.pool.query("UPDATE cities SET name_fa = 'x'")).rejects.toThrow(
      /permission denied/,
    );
    await expect(database.pool.query("DELETE FROM cities")).rejects.toThrow(/permission denied/);
  });
});

describe("categories (E3-S2)", () => {
  async function tree(ctx: Ctx) {
    const a = await createCategory(database, ctx, { name: "پوشاک" });
    const b = await createCategory(database, ctx, { name: "پارچه", parentId: a.id });
    const c = await createCategory(database, ctx, { name: "کتان", parentId: b.id });
    return { a: a.id, b: b.id, c: c.id };
  }

  it("rejects a sibling with the same normalized name, at root and below", async () => {
    const ctx = await setup();
    const { a } = await tree(ctx);
    await expect(createCategory(database, ctx, { name: " پوشاک " })).rejects.toThrow(Conflict);
    await createCategory(database, ctx, { name: "كيف", parentId: a });
    await expect(createCategory(database, ctx, { name: "کیف", parentId: a })).rejects.toThrow(
      Conflict,
    );
    await createCategory(database, ctx, { name: "کیف" });
  });

  it("moves a whole subtree and refuses cycles", async () => {
    const ctx = await setup();
    const { a, b, c } = await tree(ctx);
    await expect(
      updateCategory(database, ctx, { id: a, name: "پوشاک", parentId: c }),
    ).rejects.toThrow(Conflict);
    await expect(
      updateCategory(database, ctx, { id: b, name: "پارچه", parentId: b }),
    ).rejects.toThrow(Conflict);

    await createProduct(database, ctx, { name: "پارچه کتان", categoryId: c });
    const d = await createCategory(database, ctx, { name: "مواد اولیه" });
    await updateCategory(database, ctx, { id: b, name: "پارچه", parentId: d.id });

    const nodes = await listCategories(database, ctx);
    expect(nodes.find((n) => n.id === c)?.depth).toBe(2);
    expect(await listProducts(database, ctx, { categoryId: d.id })).toHaveLength(1);
    expect(await listProducts(database, ctx, { categoryId: a })).toHaveLength(0);
  });

  it("limits depth, also when moving a subtree", async () => {
    const ctx = await setup();
    let parentId: string | undefined;
    for (let i = 0; i < 8; i++) {
      parentId = (await createCategory(database, ctx, { name: `n${i}`, parentId })).id;
    }
    await expect(createCategory(database, ctx, { name: "n8", parentId })).rejects.toThrow(
      ValidationFailed,
    );
    const { a } = await tree(ctx);
    await expect(updateCategory(database, ctx, { id: a, name: "پوشاک", parentId })).rejects.toThrow(
      ValidationFailed,
    );
  });

  it("deletes only an empty category", async () => {
    const ctx = await setup();
    const { a, b, c } = await tree(ctx);
    await expect(deleteCategory(database, ctx, b)).rejects.toThrow(Conflict);
    const p = await createProduct(database, ctx, { name: "x", categoryId: c });
    await expect(deleteCategory(database, ctx, c)).rejects.toThrow(Conflict);
    await deleteProduct(database, ctx, p.id);
    for (const id of [c, b, a]) await deleteCategory(database, ctx, id);
    expect(await listCategories(database, ctx)).toEqual([]);
  });
});

describe("products (E3-S3)", () => {
  it("has unique normalized names per workspace", async () => {
    const ctx = await setup();
    await createProduct(database, ctx, { name: "پارچه‌ی كتان" });
    await expect(createProduct(database, ctx, { name: "پارچه ی کتان" })).rejects.toThrow(Conflict);
    await createProduct(database, await setup(), { name: "پارچه ی کتان" });
  });
});

describe("projects (E3-S4)", () => {
  it("keeps criteria, products and cities", async () => {
    const ctx = await setup();
    const { id } = await createProject(database, ctx, {
      title: "عمده‌فروشان پارچه",
      targetSupplierCount: "۲۰",
      dueAt: "2027-03-01",
      criteria: { supplierTypes: ["wholesaler"], shipsToOtherCities: true },
    });
    const product = await createProduct(database, ctx, { name: "کتان", defaultUnit: "متر" });
    await addProjectProduct(database, ctx, {
      projectId: id,
      productId: product.id,
      estQuantity: "۱۵۰۰",
    });
    await addProjectProduct(database, ctx, { projectId: id, name: "نخ" });
    await addProjectCity(database, ctx, id, await TEHRAN());
    await addProjectCity(database, ctx, id, await TEHRAN());

    const data = await getProject(database, ctx, id);
    expect(data.project).toMatchObject({
      status: "draft",
      targetSupplierCount: 20,
      ownerId: ctx.userId,
      criteria: { supplierTypes: ["wholesaler"], shipsToOtherCities: true },
    });
    expect(data.products.map((p) => [p.name, p.unit, p.estQuantity])).toEqual([
      ["کتان", "متر", 1500],
      ["نخ", null, null],
    ]);
    expect(data.cities.map((c) => c.name)).toEqual(["تهران"]);
    expect((await listProjects(database, ctx))[0]?.cityCount).toBe(1);
    await expect(deleteProduct(database, ctx, product.id)).rejects.toThrow(Conflict);
  });

  it("requires the owner to be a member", async () => {
    const ctx = await setup();
    const other = await setup();
    await expect(
      createProject(database, ctx, { ...project("پروژه"), ownerId: other.userId }),
    ).rejects.toThrow(ValidationFailed);
  });

  it("freezes an archived project until restored", async () => {
    const ctx = await setup();
    const { id } = await createProject(database, ctx, project("پروژه"));
    await archiveProject(database, ctx, id);
    expect(await listProjects(database, ctx)).toEqual([]);
    expect(await listProjects(database, ctx, { status: "archived" })).toHaveLength(1);
    await expect(
      updateProject(database, ctx, { ...project("نو"), id, status: "active" }),
    ).rejects.toThrow(Conflict);
    await expect(addProjectCity(database, ctx, id, await TEHRAN())).rejects.toThrow(Conflict);
    await restoreProject(database, ctx, id);
    await updateProject(database, ctx, { ...project("نو"), id, status: "active" });
    expect((await getProject(database, ctx, id)).project.status).toBe("active");
  });

  it("writes no audit row for an update that changes nothing", async () => {
    const ctx = await setup();
    const input = { title: "پروژه", criteria: { supplierTypes: [], notes: "x" } };
    const { id } = await createProject(database, ctx, input);
    await updateProject(database, ctx, { ...input, id, status: "draft" });
    const updates = auditFilter.parse({ action: "project.update" });
    expect((await listAuditEvents(database, ctx, updates)).total).toBe(0);
  });
});

describe("isolation and permissions", () => {
  it("cannot reach another workspace's rows, directly or by reference", async () => {
    const mine = await setup();
    const theirs = await setup();
    const category = await createCategory(database, theirs, { name: "آن‌ها" });
    const product = await createProduct(database, theirs, { name: "کالا" });
    const other = await createProject(database, theirs, project("آن‌ها"));
    const { id } = await createProject(database, mine, project("من"));

    expect(await listCategories(database, mine)).toEqual([]);
    expect(await listProducts(database, mine)).toEqual([]);
    await expect(getProject(database, mine, other.id)).rejects.toThrow(NotFound);
    await expect(deleteCategory(database, mine, category.id)).rejects.toThrow(NotFound);
    await expect(deleteProduct(database, mine, product.id)).rejects.toThrow(NotFound);
    await expect(archiveProject(database, mine, other.id)).rejects.toThrow(NotFound);
    await expect(addProjectCity(database, mine, other.id, await TEHRAN())).rejects.toThrow(
      NotFound,
    );
    await expect(
      createCategory(database, mine, { name: "x", parentId: category.id }),
    ).rejects.toThrow(NotFound);
    await expect(
      createProduct(database, mine, { name: "x", categoryId: category.id }),
    ).rejects.toThrow(NotFound);
    await expect(
      addProjectProduct(database, mine, { projectId: id, productId: product.id }),
    ).rejects.toThrow(NotFound);
  });

  it.each(ROLES)("role %s: everyone reads, only editors write", async (role) => {
    const boss = await setup();
    const { id } = await createProject(database, boss, project("پروژه"));
    const ctx = as(boss, role);
    await listProjects(database, ctx);
    await listCategories(database, ctx);
    await listProducts(database, ctx);
    await getProject(database, ctx, id);

    const writes = [
      () => createCategory(database, ctx, { name: "دسته" }),
      () => createProduct(database, ctx, { name: "کالا" }),
      () => createProject(database, ctx, project("دوم")),
      () => updateProject(database, ctx, { ...project("نو"), id, status: "active" }),
      () => archiveProject(database, ctx, id),
    ];
    const editor = ["owner", "admin", "researcher"].includes(role);
    for (const write of writes) {
      if (editor) await write();
      else await expect(write()).rejects.toThrow(Forbidden);
    }
  });

  it("audits every catalog and project action", async () => {
    const ctx = await setup();
    const cat = await createCategory(database, ctx, { name: "a" });
    await updateCategory(database, ctx, { id: cat.id, name: "b" });
    await deleteCategory(database, ctx, cat.id);
    const product = await createProduct(database, ctx, { name: "a" });
    await updateProduct(database, ctx, { id: product.id, name: "b" });
    await deleteProduct(database, ctx, product.id);
    const { id } = await createProject(database, ctx, project("پروژه"));
    await addProjectProduct(database, ctx, { projectId: id, name: "نخ" });
    const item = (await getProject(database, ctx, id)).products[0]?.id ?? "";
    await removeProjectProduct(database, ctx, id, item);
    await addProjectCity(database, ctx, id, await TEHRAN());
    await removeProjectCity(database, ctx, id, await TEHRAN());
    await archiveProject(database, ctx, id);
    await restoreProject(database, ctx, id);

    const { events } = await listAuditEvents(database, ctx, auditFilter.parse({}));
    const mine = AUDIT_ACTIONS.filter((a) => /^(category|product|project)\./.test(a));
    expect(new Set(events.map((e) => e.action))).toEqual(new Set([...mine, "workspace.create"]));
  });
});

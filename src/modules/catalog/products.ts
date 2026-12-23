import { asc, eq, inArray } from "drizzle-orm";
import { categories, cities, products } from "@/db/schema/catalog";
import { recordAudit } from "@/modules/audit";
import { assertCan } from "@/platform/authz";
import type { Ctx } from "@/platform/context";
import type { Database } from "@/platform/db";
import { isForeignKeyViolation, isUniqueViolation } from "@/platform/db-errors";
import { Conflict, NotFound } from "@/platform/errors";
import { uuidv7 } from "@/platform/ids";
import { normalizeName } from "@/platform/text";
import { subtreeIds } from "./categories";
import {
  type ProductInput,
  type ProductUpdateInput,
  productInput,
  productUpdateInput,
} from "./contract";

/** `categoryId` includes the category's whole subtree. */
export async function listProducts(
  database: Database,
  ctx: Ctx,
  filter: { categoryId?: string } = {},
) {
  assertCan(ctx, "project:read");
  return database.withWorkspace(ctx, async (tx) => {
    const ids = filter.categoryId ? await subtreeIds(tx, filter.categoryId) : undefined;
    return tx
      .select({
        id: products.id,
        name: products.name,
        categoryId: products.categoryId,
        categoryName: categories.name,
        defaultUnit: products.defaultUnit,
        description: products.description,
      })
      .from(products)
      .leftJoin(categories, eq(categories.id, products.categoryId))
      .where(ids ? inArray(products.categoryId, ids) : undefined)
      .orderBy(asc(products.nameNorm));
  });
}

const values = (p: ProductInput) => ({
  name: p.name,
  nameNorm: normalizeName(p.name),
  categoryId: p.categoryId ?? null,
  defaultUnit: p.defaultUnit ?? null,
  description: p.description ?? null,
});

const translate = (e: unknown) => {
  if (isUniqueViolation(e)) throw new Conflict("A product has this name");
  // The composite key rejects a category of another workspace as if it did not exist.
  if (isForeignKeyViolation(e)) throw new NotFound("Category not found");
  throw e;
};

export async function createProduct(database: Database, ctx: Ctx, input: ProductInput) {
  assertCan(ctx, "project:update");
  const row = values(productInput.parse(input));
  const id = uuidv7();
  await database
    .withWorkspace(ctx, async (tx) => {
      await tx.insert(products).values({ id, workspaceId: ctx.workspaceId, ...row });
      await recordAudit(tx, ctx, {
        action: "product.create",
        entityType: "product",
        entityId: id,
        diff: { name: row.name, categoryId: row.categoryId },
      });
    })
    .catch(translate);
  return { id };
}

export async function updateProduct(database: Database, ctx: Ctx, input: ProductUpdateInput) {
  assertCan(ctx, "project:update");
  const { id, ...rest } = productUpdateInput.parse(input);
  const row = values(rest);
  await database
    .withWorkspace(ctx, async (tx) => {
      const [before] = await tx.select().from(products).where(eq(products.id, id)).for("update");
      if (!before) throw new NotFound("Product not found");
      const changed = (Object.keys(row) as (keyof typeof row)[]).filter(
        (k) => row[k] !== before[k],
      );
      if (changed.length === 0) return;
      await tx
        .update(products)
        .set({ ...row, updatedAt: new Date() })
        .where(eq(products.id, id));
      await recordAudit(tx, ctx, {
        action: "product.update",
        entityType: "product",
        entityId: id,
        diff: {
          before: Object.fromEntries(changed.map((k) => [k, before[k]])),
          after: Object.fromEntries(changed.map((k) => [k, row[k]])),
        },
      });
    })
    .catch(translate);
}

export async function deleteProduct(database: Database, ctx: Ctx, id: string) {
  assertCan(ctx, "project:update");
  await database
    .withWorkspace(ctx, async (tx) => {
      const [row] = await tx
        .delete(products)
        .where(eq(products.id, id))
        .returning({ name: products.name });
      if (!row) throw new NotFound("Product not found");
      await recordAudit(tx, ctx, {
        action: "product.delete",
        entityType: "product",
        entityId: id,
        diff: { name: row.name },
      });
    })
    .catch((e) => {
      if (isForeignKeyViolation(e)) throw new Conflict("The product is used by a project");
      throw e;
    });
}

/** Global reference data: no workspace involved. */
export async function listCities(database: Database) {
  return database.db
    .select({ code: cities.code, province: cities.province, name: cities.nameFa })
    .from(cities)
    .orderBy(asc(cities.province), asc(cities.nameNorm));
}

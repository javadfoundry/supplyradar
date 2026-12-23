import { eq, like, sql } from "drizzle-orm";
import { categories } from "@/db/schema/catalog";
import { recordAudit } from "@/modules/audit";
import { assertCan } from "@/platform/authz";
import type { Ctx } from "@/platform/context";
import type { Database, Tx } from "@/platform/db";
import { isForeignKeyViolation, isUniqueViolation } from "@/platform/db-errors";
import { Conflict, NotFound, ValidationFailed } from "@/platform/errors";
import { uuidv7 } from "@/platform/ids";
import { normalizeName } from "@/platform/text";
import {
  type CategoryInput,
  type CategoryUpdateInput,
  categoryInput,
  categoryUpdateInput,
  MAX_CATEGORY_DEPTH,
} from "./contract";

export interface CategoryNode {
  id: string;
  parentId: string | null;
  name: string;
  /** 0 for a root category. */
  depth: number;
}

const depthOf = (path: string) => path.split("/").length - 3;

/** Depth-first tree order, siblings sorted by name. */
export async function listCategories(database: Database, ctx: Ctx): Promise<CategoryNode[]> {
  assertCan(ctx, "project:read");
  const rows = await database.withWorkspace(ctx, (tx) => tx.select().from(categories));
  rows.sort((a, b) => a.name.localeCompare(b.name, "fa"));
  const out: CategoryNode[] = [];
  const walk = (parentId: string | null) => {
    for (const r of rows.filter((x) => x.parentId === parentId)) {
      out.push({ id: r.id, parentId, name: r.name, depth: depthOf(r.path) });
      walk(r.id);
    }
  };
  walk(null);
  return out;
}

/** Ids of a category and everything below it. */
export async function subtreeIds(tx: Tx, id: string): Promise<string[]> {
  const root = await find(tx, id);
  const rows = await tx
    .select({ id: categories.id })
    .from(categories)
    .where(like(categories.path, `${root.path}%`));
  return rows.map((r) => r.id);
}

async function find(tx: Tx, id: string) {
  const [row] = await tx.select().from(categories).where(eq(categories.id, id));
  if (!row) throw new NotFound("Category not found");
  return row;
}

/** Serializes tree changes in one workspace, so two moves cannot form a cycle. */
const lockTree = (tx: Tx, workspaceId: string) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`categories:${workspaceId}`}))`);

const duplicate = (e: unknown) => {
  if (isUniqueViolation(e)) throw new Conflict("A sibling category has this name");
  throw e;
};

export async function createCategory(database: Database, ctx: Ctx, input: CategoryInput) {
  assertCan(ctx, "project:update");
  const { name, parentId } = categoryInput.parse(input);
  const id = uuidv7();
  await database
    .withWorkspace(ctx, async (tx) => {
      await lockTree(tx, ctx.workspaceId);
      const path = `${parentId ? (await find(tx, parentId)).path : "/"}${id}/`;
      if (depthOf(path) >= MAX_CATEGORY_DEPTH) throw new ValidationFailed("Tree is too deep");
      await tx.insert(categories).values({
        id,
        workspaceId: ctx.workspaceId,
        parentId: parentId ?? null,
        name,
        nameNorm: normalizeName(name),
        path,
      });
      await recordAudit(tx, ctx, {
        action: "category.create",
        entityType: "category",
        entityId: id,
        diff: { name, parentId: parentId ?? null },
      });
    })
    .catch(duplicate);
  return { id };
}

/** Rename and/or move. A move rewrites the paths of the whole subtree. */
export async function updateCategory(database: Database, ctx: Ctx, input: CategoryUpdateInput) {
  assertCan(ctx, "project:update");
  const { id, name, parentId = null } = categoryUpdateInput.parse(input);
  await database
    .withWorkspace(ctx, async (tx) => {
      await lockTree(tx, ctx.workspaceId);
      const before = await find(tx, id);
      if (before.name === name && before.parentId === parentId) return;
      const parent = parentId ? await find(tx, parentId) : null;
      if (parent?.path.startsWith(before.path)) {
        throw new Conflict("A category cannot move under itself");
      }
      const path = `${parent?.path ?? "/"}${id}/`;
      if (path !== before.path) {
        const subtree = await tx
          .select({ path: categories.path })
          .from(categories)
          .where(like(categories.path, `${before.path}%`));
        const height = Math.max(...subtree.map((r) => depthOf(r.path))) - depthOf(before.path);
        if (depthOf(path) + height >= MAX_CATEGORY_DEPTH) {
          throw new ValidationFailed("Tree is too deep");
        }
        await tx
          .update(categories)
          .set({ path: sql`${path} || substr(${categories.path}, ${before.path.length + 1}::int)` })
          .where(like(categories.path, `${before.path}%`));
      }
      await tx
        .update(categories)
        .set({ name, nameNorm: normalizeName(name), parentId, updatedAt: new Date() })
        .where(eq(categories.id, id));
      await recordAudit(tx, ctx, {
        action: "category.update",
        entityType: "category",
        entityId: id,
        diff: {
          before: { name: before.name, parentId: before.parentId },
          after: { name, parentId },
        },
      });
    })
    .catch(duplicate);
}

/** Only an empty category (no subcategories, no products) can be deleted. */
export async function deleteCategory(database: Database, ctx: Ctx, id: string) {
  assertCan(ctx, "project:update");
  await database
    .withWorkspace(ctx, async (tx) => {
      await lockTree(tx, ctx.workspaceId);
      const [row] = await tx
        .delete(categories)
        .where(eq(categories.id, id))
        .returning({ name: categories.name });
      if (!row) throw new NotFound("Category not found");
      await recordAudit(tx, ctx, {
        action: "category.delete",
        entityType: "category",
        entityId: id,
        diff: { name: row.name },
      });
    })
    .catch((e) => {
      if (isForeignKeyViolation(e)) throw new Conflict("The category is in use");
      throw e;
    });
}

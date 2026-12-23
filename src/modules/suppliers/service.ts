import { and, asc, count, desc, eq, inArray, isNotNull, isNull, type SQL, sql } from "drizzle-orm";
import { categories, cities } from "@/db/schema/catalog";
import {
  addresses,
  contactPoints,
  supplierCategories,
  supplierMerges,
  supplierOfferings,
  suppliers,
  supplierTags,
  tags,
} from "@/db/schema/suppliers";
import { recordAudit } from "@/modules/audit";
import { getUserNames, listMembers } from "@/platform/auth/members";
import { assertCan, can } from "@/platform/authz";
import { type ContactKind, normalizeContact, normalizePhone } from "@/platform/contact";
import type { Ctx } from "@/platform/context";
import type { Database, Tx } from "@/platform/db";
import { isForeignKeyViolation, isUniqueViolation } from "@/platform/db-errors";
import { Conflict, NotFound, ValidationFailed } from "@/platform/errors";
import { uuidv7 } from "@/platform/ids";
import { matchName, normalizeName, toAsciiDigits } from "@/platform/text";
import {
  type AddressInput,
  addressInput,
  type ContactInput,
  contactInput,
  type OfferingInput,
  offeringInput,
  SUPPLIER_PAGE_SIZE,
  type SupplierCreateInput,
  type SupplierFilter,
  type SupplierUpdateInput,
  supplierCreateInput,
  supplierUpdateInput,
} from "./contract";
import { type DuplicateMatch, findDuplicates } from "./duplicates";

const escapeLike = (s: string) => s.replace(/[\\%_]/g, "\\$&");

/**
 * Three strategies, cheapest first. RLS keeps Postgres from using the trigram index for `like`
 * and `<%` (they are not leakproof), so each one scans the workspace: run only what is needed.
 */
function searchCondition(q: string, contacts: boolean, fuzzy: boolean): SQL | undefined {
  const norm = normalizeName(q);
  if (!norm) return undefined;
  // A number is looked up in the contacts only.
  const digits = toAsciiDigits(q).replace(/[\s\-()+]/g, "");
  if (contacts && /^\d{4,}$/.test(digits)) {
    const exact = normalizePhone(q);
    // A partial number is matched without its leading zero, which E.164 does not keep.
    const match = exact
      ? sql`${contactPoints.valueNorm} = ${exact}`
      : sql`${contactPoints.valueNorm} like ${`%${digits.replace(/^0+/, "")}%`}`;
    return sql`${suppliers.id} in (select ${contactPoints.supplierId} from ${contactPoints} where ${match})`;
  }
  if (fuzzy) return sql`${norm} <% ${suppliers.searchText}`;
  const words = sql.join(
    norm.split(" ").map((w) => sql`${suppliers.searchText} like ${`%${escapeLike(w)}%`}`),
    sql` and `,
  );
  // An address or site typed as it is.
  return contacts && /[@.]/.test(q)
    ? sql`((${words}) or ${suppliers.id} in (select ${contactPoints.supplierId} from ${contactPoints} where ${contactPoints.valueNorm} = ${q.trim().toLowerCase()}))`
    : sql`(${words})`;
}

/** The WHERE clause of a list filter, shared with the export. */
export function supplierWhere(ctx: Ctx, filter: SupplierFilter) {
  const conditions: (SQL | undefined)[] = [
    filter.archived ? isNotNull(suppliers.archivedAt) : isNull(suppliers.archivedAt),
    filter.status ? eq(suppliers.status, filter.status) : undefined,
    filter.type ? eq(suppliers.type, filter.type) : undefined,
    filter.assigneeId ? eq(suppliers.assigneeId, filter.assigneeId) : undefined,
    filter.cityCode
      ? sql`exists (select 1 from ${addresses} where ${addresses.supplierId} = ${suppliers.id} and ${addresses.cityCode} = ${filter.cityCode})`
      : undefined,
    // A category includes its subtree.
    filter.categoryId
      ? sql`exists (select 1 from ${supplierCategories} sc join ${categories} c on c.id = sc.category_id where sc.supplier_id = ${suppliers.id} and c.path like (select path || '%' from ${categories} where id = ${filter.categoryId}))`
      : undefined,
  ];
  return (fuzzy: boolean) =>
    and(
      ...conditions,
      filter.q ? searchCondition(filter.q, can(ctx, "contact:read"), fuzzy) : undefined,
    );
}

export async function listSuppliers(database: Database, ctx: Ctx, filter: SupplierFilter) {
  assertCan(ctx, "supplier:read");
  const where = supplierWhere(ctx, filter);
  const order = {
    updated: [desc(suppliers.updatedAt), desc(suppliers.id)],
    created: [desc(suppliers.createdAt), desc(suppliers.id)],
    name: [asc(suppliers.nameNorm), asc(suppliers.id)],
  }[filter.sort];
  const columns = {
    id: suppliers.id,
    name: suppliers.name,
    type: suppliers.type,
    status: suppliers.status,
    doNotContact: suppliers.doNotContact,
    city: sql<
      string | null
    >`(select c.name_fa from ${addresses} a join ${cities} c on c.code = a.city_code where a.supplier_id = "suppliers"."id" order by a.created_at limit 1)`,
  };
  const offset = (filter.page - 1) * SUPPLIER_PAGE_SIZE;
  return database.withWorkspace(ctx, async (tx) => {
    const [exact] = await tx.select({ n: count() }).from(suppliers).where(where(false));
    const total = exact?.n ?? 0;
    if (total > 0 || !filter.q) {
      const rows = await tx
        .select(columns)
        .from(suppliers)
        .where(where(false))
        .orderBy(...order)
        .limit(SUPPLIER_PAGE_SIZE)
        .offset(offset);
      return { rows, total };
    }
    // Typo tolerance, only when the words as typed match nothing. Counted in the same pass:
    // computing similarity for every row twice would double its cost.
    const rows = await tx
      .select({ ...columns, matches: sql<number>`count(*) over ()`.mapWith(Number) })
      .from(suppliers)
      .where(where(true))
      .orderBy(...order)
      .limit(SUPPLIER_PAGE_SIZE)
      .offset(offset);
    return { rows: rows.map(({ matches: _, ...r }) => r), total: rows[0]?.matches ?? 0 };
  });
}

export async function getSupplier(database: Database, ctx: Ctx, id: string) {
  assertCan(ctx, "supplier:read");
  const data = await database.withWorkspace(ctx, async (tx) => {
    const [supplier] = await tx.select().from(suppliers).where(eq(suppliers.id, id));
    if (!supplier) throw new NotFound("Supplier not found");
    const contacts = can(ctx, "contact:read")
      ? await tx
          .select()
          .from(contactPoints)
          .where(eq(contactPoints.supplierId, id))
          .orderBy(desc(contactPoints.isPrimary), asc(contactPoints.id))
      : null;
    const places = await tx
      .select({
        id: addresses.id,
        addressText: addresses.addressText,
        postalCode: addresses.postalCode,
        city: cities.nameFa,
        province: cities.province,
      })
      .from(addresses)
      .leftJoin(cities, eq(cities.code, addresses.cityCode))
      .where(eq(addresses.supplierId, id))
      .orderBy(asc(addresses.id));
    const offerings = await tx
      .select()
      .from(supplierOfferings)
      .where(eq(supplierOfferings.supplierId, id))
      .orderBy(asc(supplierOfferings.id));
    const tagRows = await tx
      .select({ name: tags.name })
      .from(supplierTags)
      .innerJoin(tags, eq(tags.id, supplierTags.tagId))
      .where(eq(supplierTags.supplierId, id))
      .orderBy(asc(tags.nameNorm));
    const cats = await tx
      .select({ id: categories.id, name: categories.name })
      .from(supplierCategories)
      .innerJoin(categories, eq(categories.id, supplierCategories.categoryId))
      .where(eq(supplierCategories.supplierId, id));
    return {
      supplier,
      contacts,
      addresses: places,
      offerings,
      tags: tagRows.map((t) => t.name),
      categories: cats,
    };
  });
  const { assigneeId } = data.supplier;
  const names = await getUserNames(database.db, assigneeId ? [assigneeId] : []);
  return { ...data, assigneeName: assigneeId ? (names.get(assigneeId) ?? null) : null };
}

async function assertMember(database: Database, ctx: Ctx, userId: string) {
  const members = await listMembers(database.db, ctx.workspaceId);
  if (!members.some((m) => m.userId === userId)) {
    throw new ValidationFailed("The assignee must be a member of the workspace");
  }
}

/** Rebuilds the searchable text after anything it covers has changed. */
export async function refreshSearch(tx: Tx, supplierId: string): Promise<void> {
  const [s] = await tx.select().from(suppliers).where(eq(suppliers.id, supplierId));
  if (!s) return;
  const offerings = await tx
    .select({ text: supplierOfferings.textNorm })
    .from(supplierOfferings)
    .where(eq(supplierOfferings.supplierId, supplierId));
  const tagRows = await tx
    .select({ text: tags.nameNorm })
    .from(supplierTags)
    .innerJoin(tags, eq(tags.id, supplierTags.tagId))
    .where(eq(supplierTags.supplierId, supplierId));
  const parts = [s.name, s.legalName, s.description].map((p) => normalizeName(p ?? ""));
  await tx
    .update(suppliers)
    .set({
      searchText: [...parts, ...offerings.map((o) => o.text), ...tagRows.map((t) => t.text)]
        .filter(Boolean)
        .join(" "),
      updatedAt: new Date(),
    })
    .where(eq(suppliers.id, supplierId));
}

/** Locks the row; an archived supplier cannot be changed until it is restored. */
export async function lockSupplier(tx: Tx, id: string) {
  const [row] = await tx.select().from(suppliers).where(eq(suppliers.id, id)).for("update");
  if (!row) throw new NotFound("Supplier not found");
  if (row.archivedAt) throw new Conflict("The supplier is archived");
  return row;
}

async function insertContact(
  tx: Tx,
  ctx: Ctx,
  supplierId: string,
  contact: { kind: ContactKind; value: string; label?: string | undefined; isPrimary: boolean },
) {
  const valueNorm = normalizeContact(contact.kind, contact.value);
  if (valueNorm) {
    const [taken] = await tx
      .select({ id: suppliers.id, name: suppliers.name })
      .from(contactPoints)
      .innerJoin(suppliers, eq(suppliers.id, contactPoints.supplierId))
      .where(and(eq(contactPoints.kind, contact.kind), eq(contactPoints.valueNorm, valueNorm)))
      .limit(1);
    const unique = ["phone", "mobile", "email", "website"].includes(contact.kind);
    if (taken && (unique || taken.id === supplierId)) {
      throw new Conflict("Contact already recorded", {
        supplierId: taken.id,
        supplierName: taken.name,
      });
    }
  }
  if (contact.isPrimary) {
    await tx
      .update(contactPoints)
      .set({ isPrimary: false })
      .where(eq(contactPoints.supplierId, supplierId));
  }
  await tx.insert(contactPoints).values({
    id: uuidv7(),
    workspaceId: ctx.workspaceId,
    supplierId,
    kind: contact.kind,
    valueRaw: contact.value,
    valueNorm,
    label: contact.label ?? null,
    isPrimary: contact.isPrimary,
  });
}

const contactRace = (e: unknown) => {
  if (isUniqueViolation(e)) throw new Conflict("Contact already recorded");
  throw e;
};

const audit = (tx: Tx, ctx: Ctx, id: string, diff: Record<string, unknown>) =>
  recordAudit(tx, ctx, {
    action: "supplier.update",
    entityType: "supplier",
    entityId: id,
    diff,
  });

export type CreateSupplierResult =
  { status: "created"; id: string } | { status: "duplicates"; matches: DuplicateMatch[] };

/** Warns about probable duplicates first; a shared phone, email or site is never allowed. */
export async function createSupplier(
  database: Database,
  ctx: Ctx,
  input: SupplierCreateInput,
): Promise<CreateSupplierResult> {
  assertCan(ctx, "supplier:create");
  const data = supplierCreateInput.parse(input);
  const assigneeId = data.assigneeId ?? ctx.userId;
  await assertMember(database, ctx, assigneeId);
  const contacts = (["mobile", "phone", "website"] as const).flatMap((kind) => {
    const value = data[kind];
    return value ? [{ kind, value }] : [];
  });
  const id = uuidv7();
  return database
    .withWorkspace(ctx, async (tx): Promise<CreateSupplierResult> => {
      if (!data.allowDuplicates) {
        const matches = await findDuplicates(tx, {
          nameMatch: matchName(data.name),
          contactKeys: contacts.flatMap((c) => normalizeContact(c.kind, c.value) ?? []),
        });
        if (matches.length > 0) return { status: "duplicates", matches };
      }
      await tx.insert(suppliers).values({
        id,
        workspaceId: ctx.workspaceId,
        name: data.name,
        nameNorm: normalizeName(data.name),
        nameMatch: matchName(data.name),
        legalName: data.legalName ?? null,
        type: data.type,
        description: data.description ?? null,
        assigneeId,
        createdBy: ctx.userId,
      });
      for (const [i, c] of contacts.entries()) {
        await insertContact(tx, ctx, id, { ...c, isPrimary: i === 0 });
      }
      if (data.cityCode) {
        await tx.insert(addresses).values({
          id: uuidv7(),
          workspaceId: ctx.workspaceId,
          supplierId: id,
          cityCode: data.cityCode,
        });
      }
      await refreshSearch(tx, id);
      await recordAudit(tx, ctx, {
        action: "supplier.create",
        entityType: "supplier",
        entityId: id,
        diff: { name: data.name, type: data.type, duplicatesAccepted: data.allowDuplicates },
      });
      return { status: "created", id };
    })
    .catch(contactRace);
}

export async function updateSupplier(database: Database, ctx: Ctx, input: SupplierUpdateInput) {
  assertCan(ctx, "supplier:update");
  const { id, categoryIds, tags: tagNames, ...data } = supplierUpdateInput.parse(input);
  if (data.assigneeId) await assertMember(database, ctx, data.assigneeId);
  await database
    .withWorkspace(ctx, async (tx) => {
      const before = await lockSupplier(tx, id);
      const next = {
        name: data.name,
        legalName: data.legalName ?? null,
        type: data.type,
        description: data.description ?? null,
        assigneeId: data.assigneeId ?? before.assigneeId,
        status: data.status,
        doNotContact: data.doNotContact,
        doNotContactReason: data.doNotContact ? (data.doNotContactReason ?? null) : null,
      };
      const changed = (Object.keys(next) as (keyof typeof next)[]).filter(
        (k) => next[k] !== before[k],
      );

      const wantedTags = new Map(tagNames.map((n) => [normalizeName(n), n]));
      const oldTags = await tx
        .select({ norm: tags.nameNorm })
        .from(supplierTags)
        .innerJoin(tags, eq(tags.id, supplierTags.tagId))
        .where(eq(supplierTags.supplierId, id));
      const oldCategories = await tx
        .select({ id: supplierCategories.categoryId })
        .from(supplierCategories)
        .where(eq(supplierCategories.supplierId, id));
      const same = (a: string[], b: string[]) => a.sort().join("|") === b.sort().join("|");
      const tagsChanged = !same(
        oldTags.map((t) => t.norm),
        [...wantedTags.keys()],
      );
      const categoriesChanged = !same(
        oldCategories.map((c) => c.id),
        [...new Set(categoryIds)],
      );
      if (changed.length === 0 && !tagsChanged && !categoriesChanged) return;

      if (changed.length > 0) {
        await tx
          .update(suppliers)
          .set({ ...next, nameNorm: normalizeName(next.name), nameMatch: matchName(next.name) })
          .where(eq(suppliers.id, id));
      }
      if (tagsChanged) {
        await tx.delete(supplierTags).where(eq(supplierTags.supplierId, id));
        if (wantedTags.size > 0) {
          await tx
            .insert(tags)
            .values(
              [...wantedTags].map(([nameNorm, name]) => ({
                id: uuidv7(),
                workspaceId: ctx.workspaceId,
                name,
                nameNorm,
              })),
            )
            .onConflictDoNothing();
          const ids = await tx
            .select({ id: tags.id })
            .from(tags)
            .where(inArray(tags.nameNorm, [...wantedTags.keys()]));
          await tx
            .insert(supplierTags)
            .values(
              ids.map((t) => ({ workspaceId: ctx.workspaceId, supplierId: id, tagId: t.id })),
            );
        }
      }
      if (categoriesChanged) {
        await tx.delete(supplierCategories).where(eq(supplierCategories.supplierId, id));
        if (categoryIds.length > 0) {
          await tx.insert(supplierCategories).values(
            [...new Set(categoryIds)].map((categoryId) => ({
              workspaceId: ctx.workspaceId,
              supplierId: id,
              categoryId,
            })),
          );
        }
      }
      await refreshSearch(tx, id);
      await audit(tx, ctx, id, {
        before: Object.fromEntries(changed.map((k) => [k, before[k]])),
        after: Object.fromEntries(changed.map((k) => [k, next[k]])),
        ...(tagsChanged ? { tags: [...wantedTags.values()] } : {}),
        ...(categoriesChanged ? { categoryIds } : {}),
      });
    })
    .catch((e) => {
      if (isForeignKeyViolation(e)) throw new NotFound("Category not found");
      throw e;
    });
}

async function setArchived(database: Database, ctx: Ctx, id: string, archived: boolean) {
  assertCan(ctx, "supplier:archive");
  await database.withWorkspace(ctx, async (tx) => {
    const [row] = await tx.select().from(suppliers).where(eq(suppliers.id, id)).for("update");
    if (!row) throw new NotFound("Supplier not found");
    if (Boolean(row.archivedAt) === archived) return;
    const [merged] = await tx.select().from(supplierMerges).where(eq(supplierMerges.loserId, id));
    if (merged) throw new Conflict("The supplier was merged into another record");
    await tx
      .update(suppliers)
      .set({ archivedAt: archived ? new Date() : null, updatedAt: new Date() })
      .where(eq(suppliers.id, id));
    await recordAudit(tx, ctx, {
      action: archived ? "supplier.archive" : "supplier.restore",
      entityType: "supplier",
      entityId: id,
      diff: { name: row.name },
    });
  });
}

export const archiveSupplier = (database: Database, ctx: Ctx, id: string) =>
  setArchived(database, ctx, id, true);
export const restoreSupplier = (database: Database, ctx: Ctx, id: string) =>
  setArchived(database, ctx, id, false);

export async function addContact(database: Database, ctx: Ctx, input: ContactInput) {
  assertCan(ctx, "supplier:update");
  const data = contactInput.parse(input);
  await database
    .withWorkspace(ctx, async (tx) => {
      await lockSupplier(tx, data.supplierId);
      await insertContact(tx, ctx, data.supplierId, data);
      await audit(tx, ctx, data.supplierId, {
        contactAdded: { kind: data.kind, value: data.value },
      });
    })
    .catch(contactRace);
}

export async function removeContact(
  database: Database,
  ctx: Ctx,
  supplierId: string,
  itemId: string,
) {
  assertCan(ctx, "supplier:update");
  await database.withWorkspace(ctx, async (tx) => {
    await lockSupplier(tx, supplierId);
    const [row] = await tx
      .delete(contactPoints)
      .where(and(eq(contactPoints.supplierId, supplierId), eq(contactPoints.id, itemId)))
      .returning();
    if (!row) throw new NotFound("Contact not found");
    await audit(tx, ctx, supplierId, {
      contactRemoved: { kind: row.kind, value: row.valueRaw },
    });
  });
}

export async function addAddress(database: Database, ctx: Ctx, input: AddressInput) {
  assertCan(ctx, "supplier:update");
  const data = addressInput.parse(input);
  await database
    .withWorkspace(ctx, async (tx) => {
      await lockSupplier(tx, data.supplierId);
      await tx.insert(addresses).values({
        id: uuidv7(),
        workspaceId: ctx.workspaceId,
        supplierId: data.supplierId,
        cityCode: data.cityCode ?? null,
        addressText: data.addressText ?? null,
        postalCode: data.postalCode ?? null,
      });
      await audit(tx, ctx, data.supplierId, {
        addressAdded: { cityCode: data.cityCode, address: data.addressText },
      });
    })
    .catch((e) => {
      if (isForeignKeyViolation(e)) throw new NotFound("City not found");
      throw e;
    });
}

export async function removeAddress(
  database: Database,
  ctx: Ctx,
  supplierId: string,
  itemId: string,
) {
  assertCan(ctx, "supplier:update");
  await database.withWorkspace(ctx, async (tx) => {
    await lockSupplier(tx, supplierId);
    const [row] = await tx
      .delete(addresses)
      .where(and(eq(addresses.supplierId, supplierId), eq(addresses.id, itemId)))
      .returning();
    if (!row) throw new NotFound("Address not found");
    await audit(tx, ctx, supplierId, { addressRemoved: row.addressText ?? row.cityCode });
  });
}

export async function addOffering(database: Database, ctx: Ctx, input: OfferingInput) {
  assertCan(ctx, "supplier:update");
  const data = offeringInput.parse(input);
  await database
    .withWorkspace(ctx, async (tx) => {
      await lockSupplier(tx, data.supplierId);
      await tx.insert(supplierOfferings).values({
        id: uuidv7(),
        workspaceId: ctx.workspaceId,
        supplierId: data.supplierId,
        productId: data.productId ?? null,
        text: data.text,
        textNorm: normalizeName(data.text),
        notes: data.notes ?? null,
      });
      await refreshSearch(tx, data.supplierId);
      await audit(tx, ctx, data.supplierId, { offeringAdded: data.text });
    })
    .catch((e) => {
      if (isForeignKeyViolation(e)) throw new NotFound("Product not found");
      throw e;
    });
}

export async function removeOffering(
  database: Database,
  ctx: Ctx,
  supplierId: string,
  itemId: string,
) {
  assertCan(ctx, "supplier:update");
  await database.withWorkspace(ctx, async (tx) => {
    await lockSupplier(tx, supplierId);
    const [row] = await tx
      .delete(supplierOfferings)
      .where(and(eq(supplierOfferings.supplierId, supplierId), eq(supplierOfferings.id, itemId)))
      .returning();
    if (!row) throw new NotFound("Offering not found");
    await refreshSearch(tx, supplierId);
    await audit(tx, ctx, supplierId, { offeringRemoved: row.text });
  });
}

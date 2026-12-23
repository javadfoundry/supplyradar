// The `import.process` job: parse into staging, validate, commit. Every phase can be re-run.
import { and, asc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { categories, cities, products } from "@/db/schema/catalog";
import { files, importBatches, importRows } from "@/db/schema/io";
import { addresses, contactPoints, suppliers, supplierTags, tags } from "@/db/schema/suppliers";
import { ingest } from "@/modules/discovery/ingest";
import { refreshSearch } from "@/modules/suppliers";
import { assertCan } from "@/platform/authz";
import type { Ctx } from "@/platform/context";
import type { Database, Tx } from "@/platform/db";
import { uuidv7 } from "@/platform/ids";
import type { StoragePort } from "@/platform/storage";
import { normalizeName } from "@/platform/text";
import { MAX_ROWS } from "./contract";
import {
  autoMap,
  type ImportContact,
  isBlocking,
  type ProductRow,
  parseProductRow,
  parseSupplierRow,
  type RowIssue,
  type SupplierRow,
  UNIQUE_KINDS,
} from "./fields";
import { BadFile, readRows } from "./sheet";

const CHUNK = 500;

export interface ProcessDeps {
  database: Database;
  storage: StoragePort;
  signal?: AbortSignal;
}

async function load(database: Database, ctx: Ctx, batchId: string) {
  return database.withWorkspace(ctx, async (tx) => {
    const [found] = await tx
      .select({ batch: importBatches, file: files })
      .from(importBatches)
      .innerJoin(files, eq(files.id, importBatches.fileId))
      .where(eq(importBatches.id, batchId));
    return found;
  });
}

const setBatch = (tx: Tx, id: string, values: Partial<typeof importBatches.$inferInsert>) =>
  tx
    .update(importBatches)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(importBatches.id, id));

export async function failImport(database: Database, ctx: Ctx, batchId: string, error: string) {
  await database.withWorkspace(ctx, (tx) => setBatch(tx, batchId, { status: "failed", error }));
}

export async function parseImport(deps: ProcessDeps, ctx: Ctx, batchId: string) {
  assertCan(ctx, "import:run");
  const { database, storage, signal } = deps;
  const found = await load(database, ctx, batchId);
  if (found?.batch.status !== "parsing") return;
  await database.withWorkspace(ctx, (tx) =>
    tx.delete(importRows).where(eq(importRows.batchId, batchId)),
  );

  let headers: string[] | undefined;
  let count = 0;
  let pending: (typeof importRows.$inferInsert)[] = [];
  const flush = async () => {
    if (pending.length === 0) return;
    const rows = pending;
    pending = [];
    signal?.throwIfAborted();
    await database.withWorkspace(ctx, async (tx) => {
      await tx.insert(importRows).values(rows);
    });
  };
  try {
    const path = await storage.localPath(found.file.storageKey);
    for await (const cells of readRows(path, found.file.format)) {
      if (!headers) {
        headers = cells;
        continue;
      }
      if (++count > MAX_ROWS) throw new BadFile("rows");
      pending.push({
        id: uuidv7(),
        workspaceId: ctx.workspaceId,
        batchId,
        rowNo: count,
        raw: cells,
      });
      if (pending.length >= CHUNK * 2) await flush();
    }
    await flush();
    if (!headers || count === 0) throw new BadFile("empty");
  } catch (e) {
    if (signal?.aborted) throw e;
    const code = e instanceof BadFile ? e.code : "read";
    await failImport(database, ctx, batchId, code);
    return;
  }

  const columns = headers;
  await database.withWorkspace(ctx, async (tx) => {
    // The same columns as an earlier finished import keep that import's mapping.
    const [previous] = await tx
      .select({ mapping: importBatches.mapping })
      .from(importBatches)
      .where(
        and(
          eq(importBatches.kind, found.batch.kind),
          eq(importBatches.status, "completed"),
          sql`${importBatches.headers} = ${JSON.stringify(columns)}::jsonb`,
        ),
      )
      .orderBy(sql`${importBatches.createdAt} desc`)
      .limit(1);
    await setBatch(tx, batchId, {
      status: "awaiting_mapping",
      headers: columns,
      mapping: previous?.mapping ?? autoMap(found.batch.kind, columns),
      stats: { total: count },
    });
  });
}

async function cityIndex(database: Database) {
  const all = await database.db
    .select({ code: cities.code, name: cities.nameNorm, province: cities.province })
    .from(cities);
  const byName = new Map<string, { code: string; province: string }[]>();
  for (const c of all) {
    const list = byName.get(c.name) ?? [];
    list.push({ code: c.code, province: normalizeName(c.province) });
    byName.set(c.name, list);
  }
  return (city: string, province?: string): string | null => {
    let list = byName.get(normalizeName(city)) ?? [];
    if (province) list = list.filter((c) => c.province === normalizeName(province));
    return list.length === 1 ? (list[0]?.code ?? null) : null;
  };
}

interface Verdict {
  id: string;
  status: "ok" | "error" | "duplicate";
  action: "create" | "skip";
  normalized: SupplierRow | ProductRow;
  errors: RowIssue[] | null;
  match_reason: "contact" | "name" | "file" | null;
  matched: string | null;
}

async function saveVerdicts(tx: Tx, verdicts: Verdict[]) {
  await tx.execute(sql`
    update import_rows r set status = v.status, action = v.action, normalized = v.normalized,
      errors = v.errors, match_reason = v.match_reason, matched_supplier_id = v.matched
    from jsonb_to_recordset(${JSON.stringify(verdicts)}::jsonb) as v(
      id uuid, status text, action text, normalized jsonb, errors jsonb, match_reason text, matched uuid)
    where r.id = v.id`);
}

const uniqueKeys = (contacts: ImportContact[]) =>
  contacts.flatMap((c) => (c.norm && UNIQUE_KINDS.includes(c.kind) ? [c.norm] : []));

/** Existing records sharing a contact key, keyed by it. */
async function contactOwners(tx: Tx, keys: string[]) {
  if (keys.length === 0) return new Map<string, string>();
  const rows = await tx
    .select({ key: contactPoints.valueNorm, id: contactPoints.supplierId })
    .from(contactPoints)
    .where(
      and(inArray(contactPoints.valueNorm, keys), inArray(contactPoints.kind, [...UNIQUE_KINDS])),
    );
  return new Map(rows.map((r) => [r.key ?? "", r.id]));
}

export async function validateImport(deps: ProcessDeps, ctx: Ctx, batchId: string) {
  assertCan(ctx, "import:run");
  const { database, signal } = deps;
  const found = await load(database, ctx, batchId);
  if (found?.batch.status !== "validating" || !found.batch.mapping) return;
  const { kind, mapping } = found.batch;
  const findCity = kind === "products" ? null : await cityIndex(database);
  // Keys already used by an earlier row of this file.
  const seen = new Set<string>();
  const counts = { ok: 0, error: 0, duplicate: 0 };
  let after = 0;

  for (;;) {
    signal?.throwIfAborted();
    const done = await database.withWorkspace(ctx, async (tx) => {
      const rows = await tx
        .select({ id: importRows.id, rowNo: importRows.rowNo, raw: importRows.raw })
        .from(importRows)
        .where(and(eq(importRows.batchId, batchId), gt(importRows.rowNo, after)))
        .orderBy(asc(importRows.rowNo))
        .limit(CHUNK);
      const last = rows.at(-1);
      if (!last) return true;
      after = last.rowNo;

      const parsed = rows.map((r) => ({
        id: r.id,
        ...(kind === "products"
          ? parseProductRow(mapping, r.raw)
          : parseSupplierRow(mapping, r.raw)),
      }));
      const verdict = (
        p: (typeof parsed)[number],
        status: Verdict["status"],
        match_reason: Verdict["match_reason"] = null,
        matched: string | null = null,
      ): Verdict => {
        counts[status]++;
        return {
          id: p.id,
          status,
          action: status === "ok" ? "create" : "skip",
          normalized: p.row,
          errors: p.issues.length ? p.issues : null,
          match_reason,
          matched,
        };
      };
      const verdicts: Verdict[] = [];

      if (kind === "leads") {
        // Duplicates of leads and suppliers are resolved by the discovery engine on commit.
        const list = parsed as { id: string; row: SupplierRow; issues: RowIssue[] }[];
        for (const p of list) {
          verdicts.push(verdict(p, p.issues.some(isBlocking) ? "error" : "ok"));
        }
      } else if (kind === "suppliers") {
        const list = parsed as { id: string; row: SupplierRow; issues: RowIssue[] }[];
        const valid = list.filter((p) => !p.issues.some(isBlocking));
        const owners = await contactOwners(
          tx,
          valid.flatMap((p) => uniqueKeys(p.row.contacts)),
        );
        const names = valid.map((p) => p.row.nameMatch);
        const named = names.length
          ? await tx
              .select({ id: suppliers.id, key: suppliers.nameMatch })
              .from(suppliers)
              .where(and(inArray(suppliers.nameMatch, names), isNull(suppliers.archivedAt)))
          : [];
        const byName = new Map(named.map((s) => [s.key, s.id]));
        for (const p of list) {
          if (p.issues.some(isBlocking)) {
            verdicts.push(verdict(p, "error"));
            continue;
          }
          if (p.row.city && !findCity?.(p.row.city, p.row.province)) {
            p.issues.push({ field: "city", code: "unknown_city" });
          }
          const keys = uniqueKeys(p.row.contacts);
          const contact = keys.map((k) => owners.get(k)).find(Boolean);
          // Without a contact key, the name is all that identifies a row within the file.
          const own = keys.length ? keys : [`name:${p.row.nameMatch}`];
          if (contact) verdicts.push(verdict(p, "duplicate", "contact", contact));
          else if (own.some((k) => seen.has(k))) verdicts.push(verdict(p, "duplicate", "file"));
          else if (byName.has(p.row.nameMatch)) {
            verdicts.push(verdict(p, "duplicate", "name", byName.get(p.row.nameMatch)));
          } else verdicts.push(verdict(p, "ok"));
          for (const k of own) seen.add(k);
        }
      } else {
        const list = parsed as { id: string; row: ProductRow; issues: RowIssue[] }[];
        const names = list.map((p) => p.row.nameNorm).filter(Boolean);
        const existing = new Set(
          (
            await tx
              .select({ key: products.nameNorm })
              .from(products)
              .where(inArray(products.nameNorm, names.length ? names : [""]))
          ).map((r) => r.key),
        );
        const known = new Set(
          (await tx.select({ key: categories.nameNorm }).from(categories)).map((r) => r.key),
        );
        for (const p of list) {
          if (p.issues.some(isBlocking)) {
            verdicts.push(verdict(p, "error"));
            continue;
          }
          if (p.row.category && !known.has(normalizeName(p.row.category))) {
            p.issues.push({ field: "category", code: "unknown_category" });
          }
          if (existing.has(p.row.nameNorm)) verdicts.push(verdict(p, "duplicate", "name"));
          else if (seen.has(p.row.nameNorm)) verdicts.push(verdict(p, "duplicate", "file"));
          else verdicts.push(verdict(p, "ok"));
          seen.add(p.row.nameNorm);
        }
      }
      await saveVerdicts(tx, verdicts);
      return false;
    });
    if (done) break;
  }
  await database.withWorkspace(ctx, (tx) =>
    setBatch(tx, batchId, {
      status: "awaiting_confirmation",
      stats: { total: found.batch.stats.total ?? 0, ...counts },
    }),
  );
}

type Pending = { id: string; action: string | null; normalized: unknown; matched: string | null };

interface Outcome {
  imported: string[];
  /** Rows whose contact was taken after validation. */
  conflicts: string[];
  created: number;
  merged: number;
}

async function commitSuppliers(
  tx: Tx,
  ctx: Ctx,
  rows: Pending[],
  findCity: (city: string, province?: string) => string | null,
): Promise<Outcome> {
  const out: Outcome = { imported: [], conflicts: [], created: 0, merged: 0 };
  const data = rows.map((r) => ({ ...r, row: r.normalized as SupplierRow }));
  const taken = await contactOwners(
    tx,
    data.flatMap((r) => uniqueKeys(r.row.contacts)),
  );
  const newSuppliers: (typeof suppliers.$inferInsert)[] = [];
  const newContacts: (typeof contactPoints.$inferInsert)[] = [];
  const newAddresses: (typeof addresses.$inferInsert)[] = [];
  const tagLinks: { supplierId: string; norm: string }[] = [];
  const tagNames = new Map<string, string>();
  const touched: string[] = [];

  const contact = (supplierId: string, c: ImportContact, isPrimary: boolean) => ({
    id: uuidv7(),
    workspaceId: ctx.workspaceId,
    supplierId,
    kind: c.kind,
    valueRaw: c.value,
    valueNorm: c.norm,
    isPrimary,
  });
  const address = (supplierId: string, row: SupplierRow) => {
    const cityCode = row.city ? findCity(row.city, row.province) : null;
    // An unrecognized city is not lost: it stays in the address text.
    const addressText = [cityCode ? "" : row.province, cityCode ? "" : row.city, row.address]
      .filter(Boolean)
      .join("، ");
    return cityCode || addressText
      ? {
          id: uuidv7(),
          workspaceId: ctx.workspaceId,
          supplierId,
          cityCode,
          addressText: addressText || null,
        }
      : null;
  };
  const addTags = (supplierId: string, names: string[]) => {
    for (const name of names) {
      const norm = normalizeName(name);
      if (!norm) continue;
      tagNames.set(norm, name);
      tagLinks.push({ supplierId, norm });
    }
  };

  for (const r of data) {
    const { row } = r;
    if (r.action === "create") {
      const keys = uniqueKeys(row.contacts);
      if (keys.some((k) => taken.has(k))) {
        out.conflicts.push(r.id);
        continue;
      }
      const id = uuidv7();
      for (const k of keys) taken.set(k, id);
      newSuppliers.push({
        id,
        workspaceId: ctx.workspaceId,
        name: row.name,
        nameNorm: row.nameNorm,
        nameMatch: row.nameMatch,
        legalName: row.legalName ?? null,
        type: row.type,
        description: row.description ?? null,
        assigneeId: ctx.userId,
        createdBy: ctx.userId,
        searchText: [row.name, row.legalName, row.description, ...row.tags]
          .map((p) => normalizeName(p ?? ""))
          .filter(Boolean)
          .join(" "),
      });
      newContacts.push(...row.contacts.map((c, i) => contact(id, c, i === 0)));
      const place = address(id, row);
      if (place) newAddresses.push(place);
      addTags(id, row.tags);
      out.created++;
    } else {
      const id = r.matched;
      if (!id) {
        out.conflicts.push(r.id);
        continue;
      }
      // Merging only adds: nothing already recorded is overwritten.
      const [current] = await tx.select().from(suppliers).where(eq(suppliers.id, id)).for("update");
      if (!current || current.archivedAt) {
        out.conflicts.push(r.id);
        continue;
      }
      const have = await tx.select().from(contactPoints).where(eq(contactPoints.supplierId, id));
      for (const c of row.contacts) {
        const value = c.norm ?? c.value;
        if (have.some((h) => h.kind === c.kind && (h.valueNorm ?? h.valueRaw) === value)) continue;
        const key = c.norm && UNIQUE_KINDS.includes(c.kind) ? c.norm : null;
        if (key && taken.has(key) && taken.get(key) !== id) continue;
        if (key) taken.set(key, id);
        newContacts.push(contact(id, c, false));
      }
      const [anyAddress] = await tx
        .select({ id: addresses.id })
        .from(addresses)
        .where(eq(addresses.supplierId, id))
        .limit(1);
      const place = anyAddress ? null : address(id, row);
      if (place) newAddresses.push(place);
      await tx
        .update(suppliers)
        .set({
          legalName: current.legalName ?? row.legalName ?? null,
          description: current.description ?? row.description ?? null,
          updatedAt: new Date(),
        })
        .where(eq(suppliers.id, id));
      addTags(id, row.tags);
      touched.push(id);
      out.merged++;
    }
    out.imported.push(r.id);
  }

  if (newSuppliers.length) await tx.insert(suppliers).values(newSuppliers);
  if (newContacts.length) await tx.insert(contactPoints).values(newContacts);
  if (newAddresses.length) await tx.insert(addresses).values(newAddresses);
  if (tagLinks.length) {
    await tx
      .insert(tags)
      .values(
        [...tagNames].map(([nameNorm, name]) => ({
          id: uuidv7(),
          workspaceId: ctx.workspaceId,
          name,
          nameNorm,
        })),
      )
      .onConflictDoNothing();
    const ids = new Map(
      (
        await tx
          .select({ id: tags.id, norm: tags.nameNorm })
          .from(tags)
          .where(inArray(tags.nameNorm, [...tagNames.keys()]))
      ).map((x) => [x.norm, x.id]),
    );
    await tx
      .insert(supplierTags)
      .values(
        tagLinks.map((l) => ({
          workspaceId: ctx.workspaceId,
          supplierId: l.supplierId,
          tagId: ids.get(l.norm) ?? "",
        })),
      )
      .onConflictDoNothing();
  }
  for (const id of touched) await refreshSearch(tx, id);
  return out;
}

async function commitProducts(tx: Tx, ctx: Ctx, rows: Pending[]): Promise<Outcome> {
  const all = await tx.select({ id: categories.id, key: categories.nameNorm }).from(categories);
  const byName = new Map(all.map((c) => [c.key, c.id]));
  const inserted = await tx
    .insert(products)
    .values(
      rows.map((r) => {
        const row = r.normalized as ProductRow;
        return {
          id: uuidv7(),
          workspaceId: ctx.workspaceId,
          name: row.name,
          nameNorm: row.nameNorm,
          categoryId: row.category ? (byName.get(normalizeName(row.category)) ?? null) : null,
          defaultUnit: row.unit ?? null,
          description: row.description ?? null,
        };
      }),
    )
    .onConflictDoNothing()
    .returning({ key: products.nameNorm });
  const done = new Set(inserted.map((p) => p.key));
  const imported = rows.filter((r) => done.has((r.normalized as ProductRow).nameNorm));
  return {
    imported: imported.map((r) => r.id),
    conflicts: rows.filter((r) => !imported.includes(r)).map((r) => r.id),
    created: inserted.length,
    merged: 0,
  };
}

/** `file-import` connector: each row goes through the same pipeline as any other source. */
async function commitLeads(
  tx: Tx,
  ctx: Ctx,
  rows: Pending[],
  findCity: (city: string, province?: string) => string | null,
): Promise<Outcome> {
  const out: Outcome = { imported: [], conflicts: [], created: 0, merged: 0 };
  for (const r of rows) {
    const row = r.normalized as SupplierRow;
    const cityCode = row.city ? findCity(row.city, row.province) : null;
    const contacts = row.contacts.flatMap((c) =>
      c.norm ? [{ kind: c.kind, value: c.value, norm: c.norm }] : [],
    );
    const payload = JSON.stringify(row);
    // The mapped cells are the evidence.
    const evidence = [
      { field: "name", value: row.name },
      ...contacts.map((c) => ({ field: c.kind, value: c.value })),
      ...(row.address ? [{ field: "address", value: row.address }] : []),
    ].map((e) => ({ ...e, start: 0, end: 0, snippet: e.value }));
    const { outcome } = await ingest(
      tx,
      ctx,
      {
        connectorId: "file-import",
        contentType: "text/plain",
        payload,
        extracted: {
          name: row.name,
          type: row.type,
          cityCode,
          address: row.address ?? null,
          contacts,
          products: [],
          evidence,
        },
      },
      { cities: [], terms: [] },
    );
    if (outcome === "new" || outcome === "review") out.created++;
    else if (outcome === "attached" || outcome === "known_supplier") out.merged++;
    out.imported.push(r.id);
  }
  return out;
}

/** Batched and resumable: a row is marked in the transaction that writes its record. */
export async function commitImport(deps: ProcessDeps, ctx: Ctx, batchId: string) {
  assertCan(ctx, "import:run");
  const { database, signal } = deps;
  const found = await load(database, ctx, batchId);
  if (found?.batch.status !== "importing") return;
  const { kind } = found.batch;
  const findCity = await cityIndex(database);

  for (;;) {
    signal?.throwIfAborted();
    const done = await database.withWorkspace(ctx, async (tx) => {
      const [batch] = await tx
        .select()
        .from(importBatches)
        .where(eq(importBatches.id, batchId))
        .for("update");
      if (batch?.status !== "importing") return true;
      const rows = await tx
        .select({
          id: importRows.id,
          action: importRows.action,
          normalized: importRows.normalized,
          matched: importRows.matchedSupplierId,
        })
        .from(importRows)
        .where(
          and(
            eq(importRows.batchId, batchId),
            inArray(importRows.status, ["ok", "duplicate"]),
            inArray(importRows.action, ["create", "merge"]),
          ),
        )
        .orderBy(asc(importRows.rowNo))
        .limit(CHUNK);
      if (rows.length === 0) {
        await tx
          .update(importRows)
          .set({ status: "skipped" })
          .where(
            and(eq(importRows.batchId, batchId), inArray(importRows.status, ["ok", "duplicate"])),
          );
        await setBatch(tx, batchId, { status: "completed" });
        return true;
      }
      const out =
        kind === "suppliers"
          ? await commitSuppliers(tx, ctx, rows, findCity)
          : kind === "leads"
            ? await commitLeads(tx, ctx, rows, findCity)
            : await commitProducts(tx, ctx, rows);
      if (out.imported.length) {
        await tx
          .update(importRows)
          .set({ status: "imported" })
          .where(inArray(importRows.id, out.imported));
      }
      if (out.conflicts.length) {
        await tx
          .update(importRows)
          .set({ status: "skipped" })
          .where(inArray(importRows.id, out.conflicts));
      }
      await setBatch(tx, batchId, {
        stats: {
          ...batch.stats,
          created: (batch.stats.created ?? 0) + out.created,
          merged: (batch.stats.merged ?? 0) + out.merged,
          conflicts: (batch.stats.conflicts ?? 0) + out.conflicts.length,
        },
      });
      return false;
    });
    if (done) return;
  }
}

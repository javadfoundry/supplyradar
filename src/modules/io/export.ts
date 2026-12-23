// Every export is written to a temporary file (memory stays flat), audited, then downloaded.
import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import archiver from "archiver";
import { stringify } from "csv-stringify";
import { and, asc, count, desc, eq, gt, inArray, sql } from "drizzle-orm";
import ExcelJS from "exceljs";
import { cities } from "@/db/schema/catalog";
import { quotes } from "@/db/schema/pipeline";
import { addresses, contactPoints, suppliers, supplierTags, tags } from "@/db/schema/suppliers";
import { t } from "@/i18n";
import { recordAudit } from "@/modules/audit";
import { supplierFilter, supplierWhere } from "@/modules/suppliers";
import { listMembers } from "@/platform/auth/members";
import { assertCan, can } from "@/platform/authz";
import type { Ctx } from "@/platform/context";
import type { Database, Tx } from "@/platform/db";
import { escapeCell } from "./cells";
import type { ExportFormat, ImportKind } from "./contract";
import { CONTACT_FIELDS, fieldLabel, fieldsOf, SUPPLIER_FIELDS } from "./fields";
import { reportRows } from "./service";

type Rows = AsyncIterable<string[]> | Iterable<string[]>;

async function* escaped(header: string[], rows: Rows) {
  yield header.map(escapeCell);
  for await (const row of rows) yield row.map(escapeCell);
}

async function writeSheet(file: string, format: ExportFormat, header: string[], rows: Rows) {
  if (format === "csv") {
    // The BOM makes Excel read the file as UTF-8.
    await pipeline(
      Readable.from(escaped(header, rows)),
      stringify({ bom: true }),
      createWriteStream(file),
    );
    return;
  }
  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({ filename: file });
  const sheet = workbook.addWorksheet("data", { views: [{ rightToLeft: true }] });
  for await (const row of escaped(header, rows)) sheet.addRow(row).commit();
  sheet.commit();
  await workbook.commit();
}

export interface Download {
  stream: ReadableStream;
  name: string;
  type: string;
}

const TYPES = {
  csv: "text/csv; charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  zip: "application/zip",
};

/** Builds the file, then hands out a stream that deletes it once read. */
async function download(
  name: string,
  extension: keyof typeof TYPES,
  build: (file: string) => Promise<void>,
): Promise<Download> {
  const dir = await mkdtemp(path.join(tmpdir(), "export-"));
  const remove = () => void rm(dir, { recursive: true, force: true });
  const file = path.join(dir, `data.${extension}`);
  try {
    await build(file);
  } catch (e) {
    remove();
    throw e;
  }
  const source = createReadStream(file);
  source.on("close", remove);
  return {
    stream: Readable.toWeb(source) as ReadableStream,
    name: `${name}-${new Date().toISOString().slice(0, 10)}.${extension}`,
    type: TYPES[extension],
  };
}

const audit = (database: Database, ctx: Ctx, diff: Record<string, unknown>) =>
  database.withWorkspace(ctx, (tx) =>
    recordAudit(tx, ctx, {
      action: "export.run",
      entityType: "export",
      entityId: ctx.workspaceId,
      diff,
    }),
  );

export function templateFile(kind: ImportKind, format: ExportFormat) {
  return download(`template-${kind}`, format, (file) =>
    writeSheet(file, format, fieldsOf(kind).map(fieldLabel), []),
  );
}

const PAGE = 1000;
const JOIN = "، ";

async function supplierPage(tx: Tx, ids: string[]) {
  const contacts = await tx
    .select()
    .from(contactPoints)
    .where(inArray(contactPoints.supplierId, ids))
    .orderBy(desc(contactPoints.isPrimary), asc(contactPoints.id));
  const places = await tx
    .select({
      supplierId: addresses.supplierId,
      text: addresses.addressText,
      city: cities.nameFa,
      province: cities.province,
    })
    .from(addresses)
    .leftJoin(cities, eq(cities.code, addresses.cityCode))
    .where(inArray(addresses.supplierId, ids))
    .orderBy(asc(addresses.id));
  const tagRows = await tx
    .select({ supplierId: supplierTags.supplierId, name: tags.name })
    .from(supplierTags)
    .innerJoin(tags, eq(tags.id, supplierTags.tagId))
    .where(inArray(supplierTags.supplierId, ids))
    .orderBy(asc(tags.nameNorm));
  return { contacts, places, tagRows };
}

function group<T extends { supplierId: string }>(rows: T[]) {
  const map = new Map<string, T[]>();
  for (const r of rows) {
    const list = map.get(r.supplierId);
    if (list) list.push(r);
    else map.set(r.supplierId, [r]);
  }
  return map;
}

/** The suppliers the list page shows for this query string. Columns match the import template. */
export async function exportSuppliers(
  database: Database,
  ctx: Ctx,
  query: Record<string, string>,
  format: ExportFormat,
): Promise<Download> {
  assertCan(ctx, "export:run");
  const filter = supplierFilter.parse(query);
  const where = supplierWhere(ctx, filter);
  // Same rule as the list: typo tolerance only when the words as typed match nothing.
  const fuzzy =
    Boolean(filter.q) &&
    (await database.withWorkspace(ctx, async (tx) => {
      const [exact] = await tx.select({ n: count() }).from(suppliers).where(where(false));
      return (exact?.n ?? 0) === 0;
    }));
  let total = 0;

  async function* rows() {
    let after = "00000000-0000-0000-0000-000000000000";
    for (;;) {
      const page = await database.withWorkspace(ctx, async (tx) => {
        const list = await tx
          .select()
          .from(suppliers)
          .where(and(where(fuzzy), gt(suppliers.id, after)))
          .orderBy(asc(suppliers.id))
          .limit(PAGE);
        return {
          list,
          ...(list.length
            ? await supplierPage(
                tx,
                list.map((s) => s.id),
              )
            : null),
        };
      });
      const last = page.list.at(-1);
      if (!last) return;
      after = last.id;
      total += page.list.length;
      const contacts = group(page.contacts ?? []);
      const places = group(page.places ?? []);
      const tagRows = group(page.tagRows ?? []);
      for (const s of page.list) {
        const place = places.get(s.id)?.[0];
        const values: Record<string, string> = {
          name: s.name,
          legalName: s.legalName ?? "",
          type: t(`supplierType.${s.type}` as Parameters<typeof t>[0]),
          province: place?.province ?? "",
          city: place?.city ?? "",
          address: place?.text ?? "",
          tags: (tagRows.get(s.id) ?? []).map((x) => x.name).join(JOIN),
          description: s.description ?? "",
        };
        for (const kind of CONTACT_FIELDS) {
          values[kind] = (contacts.get(s.id) ?? [])
            .filter((c) => c.kind === kind)
            .map((c) => c.valueRaw)
            .join(JOIN);
        }
        // Whoever receives the file must see who is not to be contacted.
        const blocked = s.doNotContact ? (s.doNotContactReason ?? t("suppliers.dnc")) : "";
        yield [...SUPPLIER_FIELDS.map((f) => values[f] ?? ""), blocked];
      }
    }
  }

  const fields = SUPPLIER_FIELDS.filter(
    (f) => can(ctx, "contact:read") || !(CONTACT_FIELDS as readonly string[]).includes(f),
  );
  const keep = [...SUPPLIER_FIELDS.map((f) => fields.includes(f)), true];
  async function* visible() {
    for await (const row of rows()) yield row.filter((_, i) => keep[i]);
  }
  const file = await download("suppliers", format, (to) =>
    writeSheet(to, format, [...fields.map(fieldLabel), t("io.field.doNotContact")], visible()),
  );
  await audit(database, ctx, { kind: "suppliers", format, filter, rows: total });
  return file;
}

export async function exportQuotes(
  database: Database,
  ctx: Ctx,
  projectId: string,
  format: ExportFormat,
): Promise<Download> {
  assertCan(ctx, "export:run");
  const rows = await database.withWorkspace(ctx, (tx) =>
    tx
      .select({ quote: quotes, supplier: suppliers.name })
      .from(quotes)
      .innerJoin(suppliers, eq(suppliers.id, quotes.supplierId))
      .where(eq(quotes.projectId, projectId))
      .orderBy(asc(quotes.productName), asc(quotes.unit), asc(quotes.unitPriceRial)),
  );
  const header = [
    "supplier",
    "product",
    "unit",
    "price",
    "minOrder",
    "leadTime",
    "received",
    "validUntil",
    "paymentTerms",
    "notes",
  ].map((k) => t(`io.quote.${k}` as Parameters<typeof t>[0]));
  const file = await download("quotes", format, (to) =>
    writeSheet(
      to,
      format,
      header,
      rows.map(({ quote: q, supplier }) => [
        supplier,
        q.productName,
        q.unit,
        String(q.unitPriceRial),
        q.minOrderQty === null ? "" : String(q.minOrderQty),
        q.leadTimeDays === null ? "" : String(q.leadTimeDays),
        q.receivedAt,
        q.validUntil ?? "",
        q.paymentTerms ?? "",
        q.notes ?? "",
      ]),
    ),
  );
  await audit(database, ctx, { kind: "quotes", format, projectId, rows: rows.length });
  return file;
}

/** The result of an import: every row with what happened to it. */
export async function importReport(
  database: Database,
  ctx: Ctx,
  batchId: string,
  headers: string[],
): Promise<Download> {
  assertCan(ctx, "import:run");
  const key = (prefix: string, value: string) => t(`${prefix}.${value}` as Parameters<typeof t>[0]);
  async function* rows() {
    for await (const r of reportRows(database, ctx, batchId)) {
      yield [
        String(r.rowNo),
        key("io.status", r.status),
        (r.errors ?? [])
          .map((e) => `${fieldLabel(e.field)}: ${key("io.issue", e.code)}`)
          .join(JOIN),
        r.matchReason ? key("io.match", r.matchReason) : "",
        ...headers.map((_, i) => r.raw[i] ?? ""),
      ];
    }
  }
  const header = [t("io.report.row"), t("io.report.result"), t("io.report.issues")];
  return download("import-report", "csv", (to) =>
    writeSheet(to, "csv", [...header, t("io.report.match"), ...headers], rows()),
  );
}

/** Not business data: secrets of the system, or staging that is deleted anyway. */
const NOT_EXPORTED = new Set(["files", "import_rows", "import_batches", "job_runs"]);

const text = (v: unknown) =>
  v === null || v === undefined
    ? ""
    : v instanceof Date
      ? v.toISOString()
      : typeof v === "object"
        ? JSON.stringify(v)
        : String(v);

/** One CSV per tenant table, in a zip, read in one transaction so they agree with each other. */
export async function exportWorkspace(database: Database, ctx: Ctx): Promise<Download> {
  assertCan(ctx, "workspace:export");
  const members = await listMembers(database.db, ctx.workspaceId);
  const tables: Record<string, number> = {};
  const file = await download("workspace", "zip", async (to) => {
    const zip = archiver("zip");
    const written = pipeline(zip, createWriteStream(to));
    const add = (name: string, header: string[], rows: Rows) => {
      const csv = stringify({ bom: true });
      zip.append(csv, { name: `${name}.csv` });
      return pipeline(Readable.from(escaped(header, rows)), csv);
    };
    await add(
      "members",
      ["userId", "name", "email", "role"],
      members.map((m) => [m.userId, m.name, m.email, m.role]),
    );
    await database.withWorkspace(ctx, async (tx) => {
      const found = await tx.execute<{ name: string }>(sql`
        select c.relname as name from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        join pg_attribute a on a.attrelid = c.oid and a.attname = 'workspace_id' and not a.attisdropped
        where n.nspname = 'public' and c.relkind = 'r' order by c.relname`);
      for (const { name } of found.rows) {
        if (NOT_EXPORTED.has(name)) continue;
        const cursor = sql.identifier(`c_${name}`);
        await tx.execute(
          sql`declare ${cursor} no scroll cursor for select * from ${sql.identifier(name)}`,
        );
        const fetch = async () =>
          (await tx.execute<Record<string, unknown>>(sql`fetch 1000 from ${cursor}`)).rows;
        const first = await fetch();
        const header = Object.keys(first[0] ?? {});
        tables[name] = 0;
        async function* rows() {
          for (let page = first; page.length; page = await fetch()) {
            tables[name] = (tables[name] ?? 0) + page.length;
            for (const r of page) yield header.map((h) => text(r[h]));
          }
        }
        if (first.length) await add(name, header, rows());
        await tx.execute(sql`close ${cursor}`);
      }
    });
    await zip.finalize();
    await written;
  });
  await database.withWorkspace(ctx, (tx) =>
    recordAudit(tx, ctx, {
      action: "workspace.export",
      entityType: "workspace",
      entityId: ctx.workspaceId,
      diff: { tables },
    }),
  );
  return file;
}

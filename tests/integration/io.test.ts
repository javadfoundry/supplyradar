import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import ExcelJS from "exceljs";
import type { Pool } from "pg";
import type { PgBoss } from "pg-boss";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditFilter, listAuditEvents } from "@/modules/audit";
import { createCategory, listProducts } from "@/modules/catalog";
import {
  confirmImport,
  type Download,
  exportSuppliers,
  exportWorkspace,
  getImport,
  importReport,
  listImports,
  saveMapping,
  setRowAction,
  summarize,
  uploadImport,
} from "@/modules/io";
import { registerImportHandler } from "@/modules/io/handler";
import { parseImport } from "@/modules/io/process";
import { readRows } from "@/modules/io/sheet";
import { createBoss } from "@/modules/jobs";
import {
  createSupplier,
  getSupplier,
  listSuppliers,
  supplierFilter,
  updateSupplier,
} from "@/modules/suppliers";
import { createWorkspace } from "@/modules/workspace";
import type { Ctx } from "@/platform/context";
import type { Database } from "@/platform/db";
import { Forbidden, NotFound, ValidationFailed } from "@/platform/errors";
import { uuidv7 } from "@/platform/ids";
import { createLogger } from "@/platform/logger";
import { localStorage, type StoragePort } from "@/platform/storage";
import { APP_URL, appDatabase, migrateTestDb, ownerPool } from "../helpers/db";

let owner: Pool;
let database: Database;
let boss: PgBoss;
let storage: StoragePort;
let dir: string;

async function setup(): Promise<Ctx> {
  const userId = uuidv7();
  await owner.query('INSERT INTO "user" (id, name, email) VALUES ($1, $2, $3)', [
    userId,
    "کاربر",
    `io-${userId}@example.com`,
  ]);
  const { workspaceId } = await createWorkspace(database, userId, { name: "تیم" });
  return { workspaceId, userId, role: "owner", requestId: randomUUID(), source: "ui" };
}

async function waitFor(ctx: Ctx, batchId: string, status: string) {
  for (let i = 0; i < 100; i++) {
    const { batch } = await getImport(database, ctx, batchId);
    if (batch.status === status) return batch;
    if (batch.status === "failed") throw new Error(`failed: ${batch.error}`);
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`timed out waiting for ${status}`);
}

const upload = (ctx: Ctx, name: string, content: string, kind = "suppliers" as const) =>
  uploadImport(database, boss, storage, ctx, { kind, name, data: Buffer.from(content) });

async function text(file: Download) {
  return Buffer.from(await new Response(file.stream).arrayBuffer());
}

beforeAll(async () => {
  await migrateTestDb();
  owner = ownerPool();
  database = appDatabase();
  dir = await mkdtemp(path.join(tmpdir(), "io-test-"));
  storage = localStorage(dir);
  // Jobs left by other runs would be processed against files that no longer exist.
  await owner.query("DELETE FROM pgboss.job WHERE name = 'import.process'");
  boss = createBoss(APP_URL);
  boss.on("error", () => {});
  await boss.start();
  await registerImportHandler(
    { boss, database, log: createLogger({ level: "silent" }), storage },
    { pollingIntervalSeconds: 0.5 },
  );
});
afterAll(async () => {
  await boss.stop({ graceful: true, timeout: 5000 });
  await owner.end();
  await database.close();
  await rm(dir, { recursive: true, force: true });
});

const CSV = [
  "نام,موبایل,شهر,برچسب‌ها,ایمیل",
  "پخش آرد سپید,09121111111,تبریز,آرد،عمده,a@sepid.ir",
  "روغن نوین,09122222222,شهر ناموجود,,",
  "پخش دیگر,0912 111 1111,,,",
  ",09123333333,,,",
  "شرکت قدیمی,09125555555,,,",
  "بازرگانی کهن,,,,",
  "=HYPERLINK(1),,,,",
].join("\n");

describe("supplier import through the queue", () => {
  it("parses, validates, lets duplicates be decided, commits and reports", async () => {
    const ctx = await setup();
    const existing = await createSupplier(database, ctx, {
      name: "نام قبلی",
      type: "wholesaler",
      mobile: "09125555555",
    });
    await createSupplier(database, ctx, { name: "کهن", type: "wholesaler" });
    if (existing.status !== "created") throw new Error("setup");

    const { batchId } = await upload(ctx, "s.csv", CSV);
    const parsed = await waitFor(ctx, batchId, "awaiting_mapping");
    expect(parsed.stats.total).toBe(7);
    expect(parsed.mapping).toMatchObject({ name: 0, mobile: 1, city: 2, tags: 3, email: 4 });

    await saveMapping(database, boss, ctx, batchId, parsed.mapping ?? {});
    await waitFor(ctx, batchId, "awaiting_confirmation");
    // Nothing reaches the CRM before the confirmation.
    expect((await listSuppliers(database, ctx, supplierFilter.parse({}))).total).toBe(2);

    const { duplicates, errors } = await getImport(database, ctx, batchId);
    expect(duplicates.map((d) => [d.row.rowNo, d.row.matchReason])).toEqual([
      [3, "file"],
      [5, "contact"],
      [6, "name"],
    ]);
    expect(errors.map((e) => e.row.rowNo)).toEqual([4]);
    const row = (n: number) => duplicates.find((d) => d.row.rowNo === n)?.row.id ?? "";
    await expect(setRowAction(database, ctx, batchId, row(5), "create")).rejects.toThrow(
      ValidationFailed,
    );
    await setRowAction(database, ctx, batchId, row(5), "merge");
    expect(await summarize(database, ctx, batchId)).toMatchObject({
      create: 3,
      merge: 1,
      skip: 2,
      error: 1,
    });

    await confirmImport(database, boss, ctx, batchId);
    const done = await waitFor(ctx, batchId, "completed");
    expect(done.stats).toMatchObject({ created: 3, merged: 1, conflicts: 0 });

    const list = await listSuppliers(database, ctx, supplierFilter.parse({ q: "عمده" }));
    expect(list.rows.map((r) => r.name)).toEqual(["پخش آرد سپید"]);
    expect(list.rows[0]?.city).toBe("تبریز");
    const merged = await getSupplier(database, ctx, existing.id);
    expect(merged.supplier.name).toBe("نام قبلی");

    const noCity = await listSuppliers(database, ctx, supplierFilter.parse({ q: "نوین" }));
    const nowin = await getSupplier(database, ctx, noCity.rows[0]?.id ?? "");
    expect(nowin.addresses[0]?.addressText).toBe("شهر ناموجود");

    const report = (await text(await importReport(database, ctx, batchId, done.headers ?? [])))
      .toString("utf8")
      .split("\n");
    expect(report.filter(Boolean)).toHaveLength(8);
    expect(report.join()).toContain("'=HYPERLINK(1)");

    const { events } = await listAuditEvents(database, ctx, auditFilter.parse({}));
    expect(events.map((e) => e.action)).toEqual(
      expect.arrayContaining(["import.upload", "import.commit"]),
    );
  });

  it("imports products and skips those that exist", async () => {
    const ctx = await setup();
    await createCategory(database, ctx, { name: "غلات" });
    const run = async () => {
      const { batchId } = await uploadImport(database, boss, storage, ctx, {
        kind: "products",
        name: "p.csv",
        data: Buffer.from("name,category,unit\nآرد,غلات,کیلو\nشکر,ناشناخته,"),
      });
      const parsed = await waitFor(ctx, batchId, "awaiting_mapping");
      await saveMapping(database, boss, ctx, batchId, parsed.mapping ?? {});
      await waitFor(ctx, batchId, "awaiting_confirmation");
      await confirmImport(database, boss, ctx, batchId);
      return waitFor(ctx, batchId, "completed");
    };
    expect((await run()).stats.created).toBe(2);
    expect((await run()).stats.created).toBe(0);
    const list = await listProducts(database, ctx);
    expect(list.map((p) => [p.name, p.categoryName])).toEqual([
      ["آرد", "غلات"],
      ["شکر", null],
    ]);
  });

  it("keeps other workspaces and other roles out", async () => {
    const [ctx, other] = [await setup(), await setup()];
    const { batchId } = await upload(ctx, "s.csv", "name\nالف ب");
    await waitFor(ctx, batchId, "awaiting_mapping");
    await expect(getImport(database, other, batchId)).rejects.toThrow(NotFound);
    expect(await listImports(database, other)).toEqual([]);
    for (const role of ["sales", "analyst", "viewer"] as const) {
      await expect(upload({ ...ctx, role }, "s.csv", "name\nx")).rejects.toThrow(Forbidden);
    }
    await expect(exportSuppliers(database, { ...ctx, role: "viewer" }, {}, "csv")).rejects.toThrow(
      Forbidden,
    );
    await expect(exportWorkspace(database, { ...ctx, role: "researcher" })).rejects.toThrow(
      Forbidden,
    );
    await expect(upload(ctx, "s.xlsx", "not a zip")).rejects.toThrow(ValidationFailed);
  });
});

describe("export", () => {
  it("round-trips through the import, with filters and escaped formulas", async () => {
    const [from, to] = [await setup(), await setup()];
    await createSupplier(database, from, {
      name: "=آرد سپید",
      type: "manufacturer",
      mobile: "+989121234567",
      website: "sepid.ir",
      cityCode: (await owner.query("SELECT code FROM cities WHERE name_fa = 'تبریز'")).rows[0].code,
    });
    const other = await createSupplier(database, from, { name: "دیگری", type: "wholesaler" });
    if (other.status !== "created") throw new Error("setup");
    await updateSupplier(database, from, {
      id: other.id,
      name: "دیگری",
      type: "wholesaler",
      status: "active",
      doNotContact: true,
      doNotContactReason: "درخواست خودش",
    });
    const all = (await text(await exportSuppliers(database, from, {}, "csv"))).toString("utf8");
    expect(all).toContain("عدم تماس");
    expect(all).toContain("درخواست خودش");

    for (const format of ["csv", "xlsx"] as const) {
      const file = await exportSuppliers(database, from, { type: "manufacturer" }, format);
      const data = await text(file);
      const saved = path.join(dir, `export.${format}`);
      await writeFile(saved, data);
      const rows: string[][] = [];
      for await (const r of readRows(saved, format)) rows.push(r);
      expect(rows).toHaveLength(2);
      expect(rows[1]).toContain("=آرد سپید");
      expect(rows[1]).toContain("+989121234567");
      if (format === "csv") expect(data.toString("utf8")).toContain("'+989121234567");
      else {
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.readFile(saved);
        expect(workbook.worksheets[0]?.getRow(2).getCell(1).value).toBe("'=آرد سپید");
      }
    }

    const data = await text(
      await exportSuppliers(database, from, { type: "manufacturer" }, "xlsx"),
    );
    const { batchId } = await uploadImport(database, boss, storage, to, {
      kind: "suppliers",
      name: "back.xlsx",
      data,
    });
    const parsed = await waitFor(to, batchId, "awaiting_mapping");
    await saveMapping(database, boss, to, batchId, parsed.mapping ?? {});
    await waitFor(to, batchId, "awaiting_confirmation");
    await confirmImport(database, boss, to, batchId);
    await waitFor(to, batchId, "completed");
    const copy = await listSuppliers(database, to, supplierFilter.parse({}));
    expect(copy.rows).toMatchObject([{ name: "=آرد سپید", type: "manufacturer", city: "تبریز" }]);

    const zip = await text(await exportWorkspace(database, from));
    for (const name of ["members.csv", "suppliers.csv", "contact_points.csv"]) {
      expect(zip.includes(name), name).toBe(true);
    }
    expect(zip.includes("import_rows.csv")).toBe(false);
    const { events } = await listAuditEvents(database, from, auditFilter.parse({}));
    expect(events.map((e) => e.action)).toEqual(
      expect.arrayContaining(["export.run", "workspace.export"]),
    );
  });
});

describe("large files", () => {
  it("stages 100k rows with bounded memory", async () => {
    const ctx = await setup();
    const rows = Array.from(
      { length: 100_000 },
      (_, i) => `تأمین‌کننده شماره ${i},0912${String(i).padStart(7, "0")},توضیح کوتاه`,
    );
    const csv = `name,mobile,description\n${rows.join("\n")}`;
    const fileId = uuidv7();
    const batchId = uuidv7();
    const key = `workspaces/${ctx.workspaceId}/${fileId}`;
    await storage.put(key, Buffer.from(csv));
    await database.withWorkspace(ctx, async (tx) => {
      const { files, importBatches } = await import("@/db/schema/io");
      await tx.insert(files).values({
        id: fileId,
        workspaceId: ctx.workspaceId,
        storageKey: key,
        originalName: "big.csv",
        format: "csv",
        size: csv.length,
        sha256: "-",
        expiresAt: new Date(),
      });
      await tx.insert(importBatches).values({
        id: batchId,
        workspaceId: ctx.workspaceId,
        kind: "suppliers",
        fileId,
        status: "parsing",
      });
    });
    const before = process.memoryUsage().heapUsed;
    let peak = before;
    const sample = setInterval(() => {
      peak = Math.max(peak, process.memoryUsage().heapUsed);
    }, 50);
    await parseImport({ database, storage }, ctx, batchId);
    clearInterval(sample);
    const { batch } = await getImport(database, ctx, batchId);
    expect(batch.stats.total).toBe(100_000);
    console.log(`100k rows: heap grew at most ${Math.round((peak - before) / 1e6)} MB`);
    expect(peak - before).toBeLessThan(200e6);
  }, 120_000);
});

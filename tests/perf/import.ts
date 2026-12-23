// Full 100k-row import (parse, validate, commit) against the throwaway database: time and memory.
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import ExcelJS from "exceljs";
import { files, importBatches } from "@/db/schema/io";
import { commitImport, parseImport, validateImport } from "@/modules/io/process";
import { createWorkspace } from "@/modules/workspace";
import type { Ctx } from "@/platform/context";
import { uuidv7 } from "@/platform/ids";
import { localStorage } from "@/platform/storage";
import { appDatabase, migrateTestDb, ownerPool } from "../helpers/db";

const ROWS = Number(process.env.PERF_ROWS ?? 100_000);
const FORMAT = process.env.PERF_FORMAT === "xlsx" ? "xlsx" : "csv";

await migrateTestDb();
const owner = ownerPool();
const database = appDatabase();
const dir = await mkdtemp(path.join(tmpdir(), "perf-import-"));
const storage = localStorage(dir);

const userId = uuidv7();
await owner.query('INSERT INTO "user" (id, name, email) VALUES ($1, $2, $3)', [
  userId,
  "perf",
  `perf-${userId}@example.com`,
]);
const { workspaceId } = await createWorkspace(database, userId, { name: "perf" });
const ctx: Ctx = { workspaceId, userId, role: "owner", requestId: randomUUID(), source: "worker" };

const header = ["name", "mobile", "email", "city", "tags", "description"];
const line = (i: number) => [
  `تأمین‌کننده ${i}`,
  `0912${String(i).padStart(7, "0")}`,
  `s${i}@example.com`,
  "تبریز",
  "آرد،شکر",
  `توضیح کوتاه ${i}`,
];
const source = path.join(dir, `source.${FORMAT}`);
if (FORMAT === "csv") {
  const lines = [header, ...Array.from({ length: ROWS }, (_, i) => line(i))];
  await writeFile(source, lines.map((l) => l.join(",")).join("\n"));
} else {
  // Shared strings, as Excel writes them.
  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
    filename: source,
    useSharedStrings: true,
  });
  const sheet = workbook.addWorksheet("data");
  sheet.addRow(header).commit();
  for (let i = 0; i < ROWS; i++) sheet.addRow(line(i)).commit();
  sheet.commit();
  await workbook.commit();
}
const data = await readFile(source);
console.log(`${FORMAT} file: ${(data.length / 1e6).toFixed(1)} MB`);
const fileId = uuidv7();
const batchId = uuidv7();
const key = `workspaces/${workspaceId}/${fileId}`;
await storage.put(key, data);
await database.withWorkspace(ctx, async (tx) => {
  await tx.insert(files).values({
    id: fileId,
    workspaceId,
    storageKey: key,
    originalName: `perf.${FORMAT}`,
    format: FORMAT,
    size: data.length,
    sha256: "-",
    expiresAt: new Date(),
  });
  await tx
    .insert(importBatches)
    .values({ id: batchId, workspaceId, kind: "suppliers", fileId, status: "parsing" });
});

let peak = 0;
const sample = setInterval(() => {
  peak = Math.max(peak, process.memoryUsage().rss);
}, 100);
const deps = { database, storage };
async function phase(name: string, run: () => Promise<void>) {
  const started = Date.now();
  await run();
  const seconds = (Date.now() - started) / 1000;
  console.log(`${name}: ${seconds.toFixed(1)} s (${Math.round(ROWS / seconds)} rows/s)`);
}
const set = (status: "validating" | "importing") =>
  database.withWorkspace(ctx, (tx) => tx.update(importBatches).set({ status }));
// Statistics, as autovacuum would provide: the tables were empty when the run began.
const analyze = () => owner.query("ANALYZE");

await phase("parse", () => parseImport(deps, ctx, batchId));
await owner.query("ANALYZE import_rows");
if (process.env.PERF_PARSE_ONLY) {
  console.log(`peak RSS: ${Math.round(peak / 1e6)} MB`);
  process.exit(0);
}
await set("validating");
await phase("validate", () => validateImport(deps, ctx, batchId));
await set("importing");
const timer = setTimeout(() => void analyze(), 5_000);
await phase("commit", () => commitImport(deps, ctx, batchId));
clearTimeout(timer);
clearInterval(sample);
const [batch] = await database.withWorkspace(ctx, (tx) => tx.select().from(importBatches));
console.log(`status ${batch?.status}`, batch?.stats);
console.log(`peak RSS: ${Math.round(peak / 1e6)} MB`);

await database.close();
await owner.end();
await rm(dir, { recursive: true, force: true });

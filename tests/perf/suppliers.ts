// E4-S8 performance check: 100k suppliers in the throwaway test database, p95 of list queries.
// Usage: docker compose --profile test up -d --wait db-test && pnpm perf:suppliers
import { randomUUID } from "node:crypto";
import { createSupplier, listSuppliers, supplierFilter } from "../../src/modules/suppliers";
import { createWorkspace } from "../../src/modules/workspace";
import type { Ctx } from "../../src/platform/context";
import { uuidv7 } from "../../src/platform/ids";
import { appDatabase, migrateTestDb, ownerPool } from "../helpers/db";

const ROWS = Number(process.env.PERF_ROWS ?? 100_000);
const RUNS = 20;
const BUDGET_MS = 500;

await migrateTestDb();
const owner = ownerPool();
const database = appDatabase();
const userId = uuidv7();
await owner.query('INSERT INTO "user" (id, name, email) VALUES ($1, $2, $3)', [
  userId,
  "perf",
  `perf-${userId}@example.com`,
]);
const { workspaceId } = await createWorkspace(database, userId, { name: "perf" });
const ctx: Ctx = { workspaceId, userId, role: "owner", requestId: randomUUID(), source: "ui" };
await createSupplier(database, ctx, { name: "نمونهٔ نادر زعفران", type: "wholesaler" });

const client = await owner.connect();
try {
  await client.query("BEGIN");
  await client.query("SELECT set_config('app.workspace_id', $1, true)", [workspaceId]);
  // Separate statements with ANALYZE between them: planned against an empty table, the
  // foreign-key checks of the contact insert would scan every supplier for every row.
  await client.query(
    `WITH words AS (
       SELECT ARRAY['پارچه','نساجی','کاوه','بهار','پخش','تولیدی','آریا','سپهر','نور','البرز',
                    'کیان','فرش','پوشاک','ابزار','لوازم','صنایع','مهر','پارس','ایران','تجارت'] AS w
     ), rows AS (
       SELECT g, w[1 + (g % 20)] || ' ' || w[1 + ((g / 20) % 20)] || ' ' || g AS name
       FROM words, generate_series(1, $2::int) AS g
     )
     INSERT INTO suppliers (id, workspace_id, name, name_norm, name_match, type, search_text, created_at)
     SELECT gen_random_uuid(), $1, name, name, name, 'wholesaler', name,
            now() - (g || ' seconds')::interval FROM rows`,
    [workspaceId, ROWS],
  );
  await client.query("ANALYZE suppliers");
  await client.query(
    `INSERT INTO contact_points (id, workspace_id, supplier_id, kind, value_raw, value_norm)
     SELECT gen_random_uuid(), $1, id, 'mobile', '0912' || n, '+98912' || n
     FROM (SELECT id, lpad(row_number() OVER (ORDER BY id)::text, 7, '0') AS n FROM suppliers
           WHERE workspace_id = $1) AS s`,
    [workspaceId],
  );
  await client.query("COMMIT");
  await client.query("ANALYZE suppliers");
  await client.query("ANALYZE contact_points");
} finally {
  client.release();
}

const cases: Record<string, Record<string, string>> = {
  "first page": {},
  "page 200": { page: "200" },
  "sort by name": { sort: "name" },
  "search, common word": { q: "نساجی" },
  "search, rare word": { q: "زعفران" },
  "search, two words": { q: "کاوه بهار" },
  "search, phone": { q: "09120054321" },
  "search, part of phone": { q: "0054321" },
  "search, typo (fuzzy)": { q: "زعفرانن" },
};
let failed = false;
for (const [label, query] of Object.entries(cases)) {
  const filter = supplierFilter.parse(query);
  const times: number[] = [];
  let total = 0;
  for (let i = 0; i < RUNS; i++) {
    const start = performance.now();
    total = (await listSuppliers(database, ctx, filter)).total;
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  const p95 = times[Math.ceil(RUNS * 0.95) - 1] ?? 0;
  failed ||= p95 > BUDGET_MS;
  console.log(`${label.padEnd(22)} total=${String(total).padStart(6)}  p95=${p95.toFixed(0)} ms`);
}
await owner.end();
await database.close();
process.exit(failed ? 1 : 0);

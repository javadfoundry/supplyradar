import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { QUEUES } from "@/modules/jobs/queues";
import { setupQueueSchema } from "@/modules/jobs/setup";
import { createDatabase, type Database } from "@/platform/db";

// Defaults match docker-compose `db-test` (port 5433). Override in CI.
export const OWNER_URL =
  process.env.TEST_DATABASE_OWNER_URL ??
  "postgres://wf_owner:owner-local@localhost:5433/supplyradar_test";
export const APP_URL =
  process.env.TEST_DATABASE_URL ?? "postgres://wf_app:app-local@localhost:5433/supplyradar_test";

export async function migrateTestDb(): Promise<void> {
  const pool = new Pool({ connectionString: OWNER_URL, max: 1 });
  try {
    await migrate(drizzle(pool), { migrationsFolder: path.resolve("src/db/migrations") });
  } finally {
    await pool.end();
  }
  await setupQueueSchema(OWNER_URL, QUEUES);
}

export function ownerPool(): Pool {
  return new Pool({ connectionString: OWNER_URL, max: 2 });
}

/** Connects as the restricted runtime role (wf_app). */
export function appDatabase(): Database {
  return createDatabase(APP_URL, { max: 4 });
}

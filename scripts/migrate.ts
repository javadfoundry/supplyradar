// Runs SQL migrations as wf_owner (DATABASE_OWNER_URL). Never run with the app role.
import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { QUEUES } from "../src/modules/jobs/queues";
import { setupQueueSchema } from "../src/modules/jobs/setup";

const url = process.env.DATABASE_OWNER_URL;
if (!url) {
  console.error("DATABASE_OWNER_URL is required (wf_owner connection string).");
  process.exit(1);
}
const pool = new Pool({ connectionString: url, max: 1 });
try {
  await migrate(drizzle(pool), {
    migrationsFolder: path.resolve(process.env.MIGRATIONS_DIR ?? "src/db/migrations"),
  });
  await setupQueueSchema(url, QUEUES);
  console.log("migrations applied");
} finally {
  await pool.end();
}

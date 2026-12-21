// CI check: every tenant table has enabled+forced RLS and a policy. Connects as wf_owner.
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { findRlsViolations } from "../src/db/rls";

const url = process.env.DATABASE_OWNER_URL;
if (!url) {
  console.error("DATABASE_OWNER_URL is required.");
  process.exit(1);
}
const pool = new Pool({ connectionString: url, max: 1 });
try {
  const violations = await findRlsViolations(drizzle(pool));
  if (violations.length > 0) {
    console.error("RLS violations:");
    for (const v of violations) console.error(`  - ${v.table}: ${v.problem}`);
    process.exitCode = 1;
  } else {
    console.log("RLS check passed");
  }
} finally {
  await pool.end();
}

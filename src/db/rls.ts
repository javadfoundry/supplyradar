import { sql } from "drizzle-orm";
import type { Db } from "@/platform/db";

const IDENT = /^[a-z_][a-z0-9_]*$/;
function ident(name: string): string {
  if (!IDENT.test(name)) throw new Error(`Invalid SQL identifier: ${name}`);
  return `"${name}"`;
}

/** The tenant predicate. NULLIF guards the '' left behind by a finished transaction-local set_config. */
export const TENANT_PREDICATE = `workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid`;

export interface RlsOptions {
  schema?: string;
  /** Privileges granted to wf_app. Append-only tables: ["SELECT", "INSERT"]. */
  grants?: readonly ("SELECT" | "INSERT" | "UPDATE" | "DELETE")[];
}

/**
 * Migration helper (DATABASE.md §7): returns the SQL that enables + forces RLS, adds the tenant
 * policy and grants wf_app its privileges. Paste the output into the table's migration.
 */
export function enableTenantRls(table: string, opts: RlsOptions = {}): string {
  const t = `${ident(opts.schema ?? "public")}.${ident(table)}`;
  const grants = (opts.grants ?? ["SELECT", "INSERT", "UPDATE", "DELETE"]).join(", ");
  return [
    `ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;`,
    `ALTER TABLE ${t} FORCE ROW LEVEL SECURITY;`,
    `CREATE POLICY tenant_isolation ON ${t} USING (${TENANT_PREDICATE}) WITH CHECK (${TENANT_PREDICATE});`,
    `GRANT ${grants} ON ${t} TO wf_app;`,
  ].join("\n");
}

export interface RlsViolation {
  table: string;
  problem: "rls_not_enabled" | "rls_not_forced" | "no_policy" | "app_role_bypass_or_owner";
}

/** CI check: every table with a workspace_id column must have enabled+forced RLS and a policy. */
export async function findRlsViolations(db: Db, schema = "public"): Promise<RlsViolation[]> {
  const rows = await db.execute<{
    table: string;
    enabled: boolean;
    forced: boolean;
    policies: number;
    owner: string;
  }>(sql`
    SELECT c.relname AS "table", c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced,
           (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid = c.oid) AS policies,
           pg_get_userbyid(c.relowner) AS owner
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'workspace_id' AND NOT a.attisdropped
    WHERE n.nspname = ${schema} AND c.relkind IN ('r', 'p')
    ORDER BY c.relname`);
  const out: RlsViolation[] = [];
  for (const r of rows.rows) {
    if (!r.enabled) out.push({ table: r.table, problem: "rls_not_enabled" });
    if (!r.forced) out.push({ table: r.table, problem: "rls_not_forced" });
    if (r.policies === 0) out.push({ table: r.table, problem: "no_policy" });
    if (r.owner === "wf_app") out.push({ table: r.table, problem: "app_role_bypass_or_owner" });
  }
  return out;
}

import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { enableTenantRls, findRlsViolations } from "@/db/rls";
import type { Database } from "@/platform/db";
import { appDatabase, migrateTestDb, ownerPool } from "../helpers/db";

let owner: Pool;
let app: Database;
const wsA = randomUUID();
const wsB = randomUUID();

beforeAll(async () => {
  await migrateTestDb();
  owner = ownerPool();
  await owner.query("DROP TABLE IF EXISTS public.rls_probe, public.rls_unsafe");
  await owner.query(
    "CREATE TABLE public.rls_probe (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, note text NOT NULL)",
  );
  await owner.query(enableTenantRls("rls_probe"));
  await owner.query(
    "CREATE TABLE public.rls_unsafe (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL)",
  );
  app = appDatabase();
});

afterAll(async () => {
  await owner.query("DROP TABLE IF EXISTS public.rls_probe, public.rls_unsafe");
  await owner.end();
  await app.close();
});

describe("roles", () => {
  it("wf_app is not superuser, not BYPASSRLS, not owner", async () => {
    const r = await owner.query(
      "SELECT rolsuper, rolbypassrls, rolcreatedb, rolcreaterole FROM pg_roles WHERE rolname IN ('wf_app','wf_system')",
    );
    expect(r.rows).toHaveLength(2);
    for (const row of r.rows) expect(Object.values(row).every((v) => v === false)).toBe(true);
  });
  it("wf_app cannot create tables or run DDL", async () => {
    await expect(app.pool.query("CREATE TABLE public.nope (id int)")).rejects.toThrow(
      /permission denied/,
    );
  });
  it("extensions exist", async () => {
    const r = await owner.query(
      "SELECT extname FROM pg_extension WHERE extname IN ('pg_trgm','citext')",
    );
    expect(r.rows.map((x) => x.extname).sort()).toEqual(["citext", "pg_trgm"]);
  });
});

describe("withWorkspace + RLS (as wf_app)", () => {
  it("isolates reads between workspaces", async () => {
    await app.withWorkspace({ workspaceId: wsA }, (tx) =>
      tx.execute(sql`INSERT INTO rls_probe (workspace_id, note) VALUES (${wsA}, 'a-secret')`),
    );
    await app.withWorkspace({ workspaceId: wsB }, (tx) =>
      tx.execute(sql`INSERT INTO rls_probe (workspace_id, note) VALUES (${wsB}, 'b-secret')`),
    );
    const a = await app.withWorkspace({ workspaceId: wsA }, (tx) =>
      tx.execute(sql`SELECT note FROM rls_probe`),
    );
    expect(a.rows.map((r) => r.note)).toEqual(["a-secret"]);
  });
  it("blocks inserting a row for another workspace", async () => {
    const err = await app
      .withWorkspace({ workspaceId: wsA }, (tx) =>
        tx.execute(sql`INSERT INTO rls_probe (workspace_id, note) VALUES (${wsB}, 'x')`),
      )
      .then(
        () => null,
        (e: Error) => e,
      );
    // Drizzle wraps the driver error; the cause carries the Postgres message.
    expect((err?.cause as Error | undefined)?.message).toMatch(/row-level security/);
  });
  it("cannot update or delete another workspace's rows", async () => {
    const upd = await app.withWorkspace({ workspaceId: wsA }, (tx) =>
      tx.execute(sql`UPDATE rls_probe SET note = 'hacked' WHERE workspace_id = ${wsB}`),
    );
    const del = await app.withWorkspace({ workspaceId: wsA }, (tx) =>
      tx.execute(sql`DELETE FROM rls_probe WHERE workspace_id = ${wsB}`),
    );
    expect(upd.rowCount).toBe(0);
    expect(del.rowCount).toBe(0);
    const b = await app.withWorkspace({ workspaceId: wsB }, (tx) =>
      tx.execute(sql`SELECT note FROM rls_probe`),
    );
    expect(b.rows.map((r) => r.note)).toEqual(["b-secret"]);
  });
  it("fails closed without a workspace (also on a reused connection)", async () => {
    const none = await app.pool.query("SELECT * FROM rls_probe");
    expect(none.rowCount).toBe(0);
    // Reuse the same physical connection after a withWorkspace transaction: GUC is '' not NULL.
    const client = await app.pool.connect();
    try {
      await drizzle(client).transaction(async (tx) => {
        await tx.execute(sql`select set_config('app.workspace_id', ${wsA}, true)`);
      });
      const after = await client.query("SELECT * FROM rls_probe");
      expect(after.rowCount).toBe(0);
    } finally {
      client.release();
    }
  });
  it("rejects a non-uuid workspace id before touching the database", async () => {
    await expect(
      app.withWorkspace({ workspaceId: "1' or '1'='1" }, async () => 1),
    ).rejects.toThrow();
  });
});

describe("RLS CI check", () => {
  it("flags a tenant table without RLS and passes a compliant one", async () => {
    const v = await findRlsViolations(drizzle(owner));
    const unsafe = v
      .filter((x) => x.table === "rls_unsafe")
      .map((x) => x.problem)
      .sort();
    expect(unsafe).toEqual(["no_policy", "rls_not_enabled", "rls_not_forced"]);
    expect(v.some((x) => x.table === "rls_probe")).toBe(false);
  });
});

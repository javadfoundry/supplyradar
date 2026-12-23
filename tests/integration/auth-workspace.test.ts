import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { findRlsViolations } from "@/db/rls";
import { createWorkspace } from "@/modules/workspace";
import { LIMITS, signIn, signUp } from "@/platform/auth/accounts";
import { createAuth } from "@/platform/auth/config";
import { findMembership, listMemberships } from "@/platform/auth/members";
import type { Database } from "@/platform/db";
import { parseEnv } from "@/platform/env";
import { Conflict, RateLimited, ValidationFailed } from "@/platform/errors";
import { APP_URL, appDatabase, migrateTestDb, ownerPool } from "../helpers/db";

let owner: Pool;
let database: Database;
let deps: Parameters<typeof signIn>[0];

const password = "correct-horse-battery";
const meta = (ip: string = randomUUID()) => ({ headers: new Headers(), ip });
const newEmail = () => `u-${randomUUID()}@example.com`;

async function register(name = "کاربر آزمایشی") {
  const email = newEmail();
  const res = await signUp(deps, { name, email, password }, meta());
  return { email, userId: res.user.id };
}

beforeAll(async () => {
  await migrateTestDb();
  owner = ownerPool();
  database = appDatabase();
  const env = parseEnv({
    NODE_ENV: "test",
    DATABASE_URL: APP_URL,
    APP_ENCRYPTION_KEY: Buffer.alloc(32, 3).toString("base64"),
  });
  deps = { auth: createAuth(database.db, env), db: database.db };
});

beforeEach(async () => {
  await owner.query("TRUNCATE rate_limit_buckets");
});

afterAll(async () => {
  await owner.end();
  await database.close();
});

describe("registration and sign-in (real Better Auth + Postgres)", () => {
  it("creates a user with a UUIDv7 id and a hashed password", async () => {
    const { userId } = await register();
    expect(userId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/);
    const r = await owner.query("SELECT password FROM account WHERE user_id = $1", [userId]);
    expect(r.rows[0].password).toBeTruthy();
    expect(r.rows[0].password).not.toContain(password);
  });

  it("issues an httpOnly, SameSite=Lax session cookie", async () => {
    const { email } = await register();
    const res = await deps.auth.api.signInEmail({
      body: { email, password },
      asResponse: true,
    });
    const cookie = res.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(/session_token=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
  });

  it("gives the same error for a wrong password and an unknown email", async () => {
    const { email } = await register();
    const wrong = signIn(deps, { email, password: "not-the-password" }, meta());
    const unknown = signIn(deps, { email: newEmail(), password }, meta());
    await expect(wrong).rejects.toThrow(ValidationFailed);
    await expect(unknown).rejects.toThrow(ValidationFailed);
  });

  it("rejects a duplicate email with a generic conflict", async () => {
    const { email } = await register();
    await expect(signUp(deps, { name: "دیگری", email, password }, meta())).rejects.toThrow(
      Conflict,
    );
  });

  it("rate limits one account even across different IPs", async () => {
    const { email } = await register();
    for (let i = 0; i < LIMITS.signInAccount.capacity; i++) {
      await expect(signIn(deps, { email, password: "wrong-password" }, meta())).rejects.toThrow(
        ValidationFailed,
      );
    }
    await expect(signIn(deps, { email, password }, meta())).rejects.toThrow(RateLimited);
    const stored = await owner.query("SELECT key FROM rate_limit_buckets");
    expect(JSON.stringify(stored.rows)).not.toContain(email);
  });

  it("rate limits sign-up per IP", async () => {
    const ip = "203.0.113.7";
    for (let i = 0; i < LIMITS.signUpIp.capacity; i++) {
      await signUp(deps, { name: "کاربر", email: newEmail(), password }, meta(ip));
    }
    await expect(
      signUp(deps, { name: "کاربر", email: newEmail(), password }, meta(ip)),
    ).rejects.toThrow(RateLimited);
  });
});

describe("workspaces", () => {
  it("makes the creator owner and seeds settings and pipeline stages", async () => {
    const { userId } = await register();
    const { workspaceId } = await createWorkspace(database, userId, { name: "عمده‌فروشی البرز" });
    expect((await findMembership(database.db, userId, workspaceId))?.role).toBe("owner");
    const seeded = await database.withWorkspace({ workspaceId }, async (tx) => ({
      settings: (await tx.execute(sql`SELECT * FROM workspace_settings`)).rows,
      stages: (await tx.execute(sql`SELECT name, kind FROM pipeline_stages ORDER BY position`))
        .rows,
    }));
    expect(seeded.settings).toHaveLength(1);
    expect(seeded.stages.map((s) => s.kind)).toEqual([
      "open",
      "open",
      "open",
      "open",
      "won",
      "lost",
    ]);
  });

  it("lists both workspaces of a user and nobody else's", async () => {
    const a = await register();
    const b = await register();
    const w1 = await createWorkspace(database, a.userId, { name: "اول" });
    const w2 = await createWorkspace(database, a.userId, { name: "دوم" });
    const other = await createWorkspace(database, b.userId, { name: "دیگران" });
    const list = await listMemberships(database.db, a.userId);
    expect(list.map((m) => m.workspaceId)).toEqual([w1.workspaceId, w2.workspaceId]);
    expect(await findMembership(database.db, a.userId, other.workspaceId)).toBeNull();
  });

  it("is atomic: a failing insert leaves no organization behind", async () => {
    const name = `ghost-${randomUUID()}`;
    await expect(createWorkspace(database, randomUUID(), { name })).rejects.toThrow();
    const r = await owner.query("SELECT 1 FROM organization WHERE name = $1", [name]);
    expect(r.rowCount).toBe(0);
  });
});

describe("tenant isolation of every real tenant table (as wf_app)", () => {
  it("passes the RLS check", async () => {
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const violations = await findRlsViolations(drizzle(owner));
    expect(violations.filter((v) => !v.table.startsWith("rls_"))).toEqual([]);
  });

  it("covers all tenant tables in this suite", async () => {
    const r = await owner.query(
      `SELECT table_name FROM information_schema.columns
       WHERE table_schema = 'public' AND column_name = 'workspace_id'
         AND table_name NOT LIKE 'rls\\_%' ORDER BY 1`,
    );
    expect(r.rows.map((x) => x.table_name)).toEqual([
      "addresses", // supplier tables: covered in suppliers.test.ts
      "audit_events", // append-only: covered in members-audit.test.ts
      "campaign_runs", // discovery tables: covered in discovery.test.ts
      "campaigns",
      "categories", // catalog and project tables: covered in projects.test.ts
      "connector_configs", // site.test.ts
      "contact_points",
      "duplicate_candidates",
      "files", // import tables: covered in io.test.ts
      "follow_ups", // CRM activity tables: covered in crm.test.ts
      "import_batches",
      "import_rows",
      "interactions",
      "job_runs",
      "keyword_sets",
      "lead_contact_points",
      "lead_evidence",
      "leads",
      "notes",
      "pipeline_stages",
      "products",
      "project_cities",
      "project_products",
      "project_suppliers", // pipeline and quotes: covered in pipeline.test.ts
      "projects",
      "quotes",
      "raw_results",
      "saved_views",
      "search_tasks",
      "site_fetches", // site.test.ts
      "stage_transitions",
      "supplier_categories",
      "supplier_merges",
      "supplier_offerings",
      "supplier_ratings",
      "supplier_sources",
      "supplier_tags",
      "suppliers",
      "tags",
      "workspace_settings",
    ]);
  });

  const inserts = {
    job_runs: (ws: string) =>
      sql`INSERT INTO job_runs (id, workspace_id, queue, pg_boss_job_id)
          VALUES (${randomUUID()}, ${ws}, 'x', ${randomUUID()})`,
    workspace_settings: (ws: string) =>
      sql`INSERT INTO workspace_settings (workspace_id) VALUES (${ws})`,
    pipeline_stages: (ws: string) =>
      sql`INSERT INTO pipeline_stages (id, workspace_id, name, position, kind, color)
          VALUES (${randomUUID()}, ${ws}, 'x', 99, 'open', 'slate')`,
  };

  for (const [table, insert] of Object.entries(inserts)) {
    it(`blocks cross-tenant read, insert, update and delete on ${table}`, async () => {
      const a = await createWorkspace(database, (await register()).userId, { name: "آلفا" });
      const b = await createWorkspace(database, (await register()).userId, { name: "بتا" });
      // job_runs has no seeded row; give workspace B one to protect.
      if (table === "job_runs") {
        await database.withWorkspace(b, (tx) => tx.execute(insert(b.workspaceId)));
      }
      const id = sql.identifier(table);
      const theirs = sql`workspace_id = ${b.workspaceId}`;

      const read = await database.withWorkspace(a, (tx) =>
        tx.execute(sql`SELECT * FROM ${id} WHERE ${theirs}`),
      );
      expect(read.rows).toEqual([]);

      const err = await database
        .withWorkspace(a, (tx) => tx.execute(insert(b.workspaceId)))
        .then(
          () => null,
          (e: Error) => e,
        );
      expect((err?.cause as Error | undefined)?.message).toMatch(/row-level security/);

      const upd = await database.withWorkspace(a, (tx) =>
        tx.execute(sql`UPDATE ${id} SET updated_at = now() WHERE ${theirs}`),
      );
      const del = await database.withWorkspace(a, (tx) =>
        tx.execute(sql`DELETE FROM ${id} WHERE ${theirs}`),
      );
      expect(upd.rowCount).toBe(0);
      expect(del.rowCount).toBe(0);

      const still = await database.withWorkspace(b, (tx) => tx.execute(sql`SELECT * FROM ${id}`));
      expect(still.rows.length).toBeGreaterThan(0);
    });
  }
});

describe("auth events", () => {
  it("records sign-up, sign-in and failed sign-in without storing the email", async () => {
    const { email, userId } = await register();
    await signIn(deps, { email, password }, meta());
    await expect(signIn(deps, { email, password: "wrong-password" }, meta())).rejects.toThrow(
      ValidationFailed,
    );
    const mine = await owner.query("SELECT kind FROM auth_events WHERE user_id = $1 ORDER BY at", [
      userId,
    ]);
    expect(mine.rows.map((r) => r.kind)).toEqual(["sign_up", "sign_in"]);
    const failed = await owner.query(
      "SELECT * FROM auth_events WHERE kind = 'sign_in_failed' ORDER BY at DESC LIMIT 1",
    );
    expect(failed.rows[0].email_hash).toHaveLength(64);
    expect(JSON.stringify(failed.rows)).not.toContain(email);
  });
});

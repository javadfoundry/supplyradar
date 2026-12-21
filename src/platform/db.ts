import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { z } from "zod";
import type { Ctx } from "./context";
import { getEnv } from "./env";

export type Db = NodePgDatabase;
/** Transaction handle passed to `withWorkspace` callbacks. */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

const uuid = z.uuid();

export interface Database {
  db: Db;
  pool: Pool;
  /**
   * The ONLY entry point for tenant queries. Opens a transaction and sets `app.workspace_id`
   * transaction-locally, so RLS applies (DATABASE.md §7). Never hold it across a network call.
   */
  withWorkspace<T>(ctx: Pick<Ctx, "workspaceId">, fn: (tx: Tx) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export function createDatabase(connectionString: string, options: { max?: number } = {}): Database {
  const pool = new Pool({ connectionString, max: options.max ?? 10 });
  const db = drizzle(pool);
  return {
    db,
    pool,
    async withWorkspace(ctx, fn) {
      const workspaceId = uuid.parse(ctx.workspaceId);
      return db.transaction(async (tx) => {
        await tx.execute(sql`select set_config('app.workspace_id', ${workspaceId}, true)`);
        return fn(tx);
      });
    },
    close: () => pool.end(),
  };
}

let instance: Database | undefined;

/** Process-wide runtime database (restricted role via DATABASE_URL). */
export function getDatabase(): Database {
  instance ??= createDatabase(getEnv().DATABASE_URL);
  return instance;
}

export function withWorkspace<T>(
  ctx: Pick<Ctx, "workspaceId">,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  return getDatabase().withWorkspace(ctx, fn);
}

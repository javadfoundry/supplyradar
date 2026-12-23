import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Db } from "./db";

export interface Limit {
  /** Burst size. */
  capacity: number;
  /** Seconds to regain one token. */
  refillSeconds: number;
}

/** Hashes the identifying part so emails/IPs are not stored in clear. */
export function bucketKey(scope: string, id: string): string {
  return `${scope}:${createHash("sha256").update(id).digest("hex")}`;
}

/** Atomic Postgres token bucket. Returns false when the bucket is empty. */
export async function takeToken(db: Db, key: string, limit: Limit): Promise<boolean> {
  const { capacity, refillSeconds } = limit;
  const res = await db.execute<{ tokens: number }>(sql`
    INSERT INTO rate_limit_buckets AS b (key, tokens, refilled_at)
    VALUES (${key}, ${capacity - 1}::float8, now())
    ON CONFLICT (key) DO UPDATE SET
      tokens = GREATEST(-1, LEAST(${capacity}::float8,
        b.tokens + extract(epoch FROM now() - b.refilled_at) / ${refillSeconds}::float8) - 1),
      refilled_at = now()
    RETURNING tokens`);
  return Number(res.rows[0]?.tokens ?? -1) >= 0;
}

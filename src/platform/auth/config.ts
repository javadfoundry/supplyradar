// All Better Auth access stays inside platform/auth (ADR 009).
import { hkdfSync } from "node:crypto";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { organization } from "better-auth/plugins";
import * as schema from "@/db/schema/auth";
import type { Db } from "../db";
import type { Env } from "../env";
import { uuidv7 } from "../ids";
import { MAX_PASSWORD, MIN_PASSWORD } from "./contract";

/** Domain-separated session secret, so no second secret has to be managed (ADR 018). */
function sessionSecret(env: Env): string {
  const key = Buffer.from(env.APP_ENCRYPTION_KEY, "base64");
  return Buffer.from(hkdfSync("sha256", key, "", "supplyradar/auth-session/v1", 32)).toString(
    "base64",
  );
}

export function createAuth(db: Db, env: Env) {
  return betterAuth({
    baseURL: env.APP_URL,
    secret: sessionSecret(env),
    database: drizzleAdapter(db, { provider: "pg", schema, transaction: true }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: MIN_PASSWORD,
      maxPasswordLength: MAX_PASSWORD,
    },
    session: { expiresIn: 60 * 60 * 24 * 7, updateAge: 60 * 60 * 24 },
    // No HTTP auth routes are exposed; limiting happens in our own Postgres buckets.
    rateLimit: { enabled: false },
    advanced: {
      useSecureCookies: env.NODE_ENV === "production",
      database: { generateId: () => uuidv7() },
    },
    plugins: [organization(), nextCookies()],
  });
}

export type Auth = ReturnType<typeof createAuth>;

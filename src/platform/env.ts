import { z } from "zod";

const base64Key32 = z
  .string()
  .refine((v) => /^[A-Za-z0-9+/]+={0,2}$/.test(v) && Buffer.from(v, "base64").length === 32, {
    message: "must be 32 bytes, base64-encoded (generate: openssl rand -base64 32)",
  });

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  APP_URL: z.url().default("http://localhost:3000"),
  /** Runtime connection (restricted role wf_app; no BYPASSRLS). */
  DATABASE_URL: z
    .string()
    .refine((v) => /^postgres(ql)?:\/\//.test(v), { message: "must be a postgres:// URL" }),
  APP_ENCRYPTION_KEY: base64Key32,
  /** Kill switch: comma-separated connector ids that nobody on this server may use. */
  CONNECTORS_DISABLED: z.string().default(""),
  /** Comma-separated domains that are never fetched, for every workspace. */
  SITE_DENY_LIST: z.string().default(""),
});

export type Env = z.infer<typeof schema>;

export class EnvError extends Error {
  constructor(readonly issues: string[]) {
    super(`Invalid environment:\n${issues.map((i) => `  - ${i}`).join("\n")}`);
    this.name = "EnvError";
  }
}

/** Pure parser. Error messages list variable names only, never values (secrets). */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = schema.safeParse(source);
  if (!result.success) {
    throw new EnvError(
      result.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`),
    );
  }
  return result.data;
}

let cached: Env | undefined;

/** Validated process env, parsed once. Call at boot to fail fast. */
export function getEnv(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}

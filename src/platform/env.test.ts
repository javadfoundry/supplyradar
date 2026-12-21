import { describe, expect, it } from "vitest";
import { EnvError, parseEnv } from "./env";

const key = Buffer.alloc(32, 7).toString("base64");
const valid = { DATABASE_URL: "postgres://u:p@localhost:5432/db", APP_ENCRYPTION_KEY: key };

describe("parseEnv", () => {
  it("accepts a valid env and applies defaults", () => {
    const env = parseEnv(valid);
    expect(env.NODE_ENV).toBe("development");
    expect(env.LOG_LEVEL).toBe("info");
    expect(env.APP_URL).toBe("http://localhost:3000");
  });
  it("fails when required variables are missing", () => {
    expect(() => parseEnv({})).toThrow(EnvError);
  });
  it("rejects an encryption key of the wrong length", () => {
    expect(() =>
      parseEnv({ ...valid, APP_ENCRYPTION_KEY: Buffer.alloc(16).toString("base64") }),
    ).toThrow(/APP_ENCRYPTION_KEY/);
  });
  it("rejects a non-postgres DATABASE_URL", () => {
    expect(() => parseEnv({ ...valid, DATABASE_URL: "mysql://x" })).toThrow(/DATABASE_URL/);
  });
  it("never leaks secret values in the error message", () => {
    try {
      parseEnv({ ...valid, APP_ENCRYPTION_KEY: "supersecret-not-a-key" });
      expect.unreachable();
    } catch (e) {
      expect((e as Error).message).not.toContain("supersecret");
    }
  });
});

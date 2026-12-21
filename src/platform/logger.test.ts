import { describe, expect, it } from "vitest";
import { createLogger } from "./logger";

function capture() {
  const lines: string[] = [];
  const logger = createLogger({ level: "info" }, { write: (s: string) => void lines.push(s) });
  return { logger, lines };
}

describe("logger redaction", () => {
  it("redacts top-level, nested and header secrets", () => {
    const { logger, lines } = capture();
    logger.info(
      {
        password: "pw-1",
        apiKey: "key-2",
        user: { token: "tok-3" },
        req: { headers: { authorization: "Bearer abc-4", cookie: "sid=cookie-5" } },
        DATABASE_URL: "postgres://u:dbpass-6@h/db",
        safe: "visible",
      },
      "hello",
    );
    const out = lines.join("");
    for (const s of ["pw-1", "key-2", "tok-3", "abc-4", "cookie-5", "dbpass-6"]) {
      expect(out).not.toContain(s);
    }
    expect(out).toContain("[REDACTED]");
    expect(out).toContain("visible");
  });
  it("keeps correlation ids from child loggers", () => {
    const { logger, lines } = capture();
    logger.child({ requestId: "r1" }).info("x");
    expect(JSON.parse(lines[0] ?? "{}").requestId).toBe("r1");
  });
});

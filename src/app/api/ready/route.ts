import { getDatabase } from "@/platform/db";
import { getLogger } from "@/platform/logger";

// Readiness: the database answers and the queue schema is installed.
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const res = await getDatabase().pool.query(
      "select to_regclass('pgboss.job') is not null as ok",
    );
    if (!res.rows[0]?.ok) {
      return Response.json(
        { status: "unavailable", checks: { database: "ok", queue: "not installed" } },
        { status: 503 },
      );
    }
    return Response.json({ status: "ready", checks: { database: "ok", queue: "ok" } });
  } catch (err) {
    getLogger().error({ err }, "readiness check failed");
    // No error details in the response (could leak connection info).
    return Response.json(
      { status: "unavailable", checks: { database: "failed" } },
      { status: 503 },
    );
  }
}

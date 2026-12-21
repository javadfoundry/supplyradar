import { getDatabase } from "@/platform/db";
import { getLogger } from "@/platform/logger";

// Readiness: the database answers. Queue readiness is added in Phase 1b.
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await getDatabase().pool.query("select 1");
    return Response.json({ status: "ready", checks: { database: "ok" } });
  } catch (err) {
    getLogger().error({ err }, "readiness check failed");
    // No error details in the response (could leak connection info).
    return Response.json(
      { status: "unavailable", checks: { database: "failed" } },
      { status: 503 },
    );
  }
}

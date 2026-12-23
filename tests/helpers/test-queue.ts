// A queue that exists only in tests: it writes one probe row per logical job (idempotent effect).
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { defineQueue, type Handler } from "@/modules/jobs";
import type { Database } from "@/platform/db";

export const probeData = z.object({
  marker: z.string().uuid(),
  mode: z.enum(["ok", "hang-once", "flaky", "permanent", "always-fail"]),
});
export type ProbeData = z.infer<typeof probeData>;

export const probeQueue = defineQueue<ProbeData>({
  name: "test.probe",
  scope: "tenant",
  data: probeData,
  retryLimit: 2,
  retryDelay: 1,
  retryBackoff: false,
  expireInSeconds: 3,
  concurrency: 2,
});

export async function insertEffect(database: Database, workspaceId: string, marker: string) {
  await database.withWorkspace({ workspaceId }, (tx) =>
    tx.execute(sql`INSERT INTO public.job_probe (marker, workspace_id)
      VALUES (${marker}, ${workspaceId}) ON CONFLICT DO NOTHING`),
  );
}

export const newMarker = () => randomUUID();

export type ProbeHandler = Handler<ProbeData>;

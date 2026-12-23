import { createHash } from "node:crypto";
import { authEvents } from "@/db/schema/audit";
import type { Db } from "../db";
import { uuidv7 } from "../ids";

export async function recordAuthEvent(
  db: Db,
  event: {
    kind: "sign_up" | "sign_in" | "sign_in_failed" | "sign_out";
    userId?: string;
    email?: string;
    ip: string;
    userAgent?: string | null;
  },
): Promise<void> {
  await db.insert(authEvents).values({
    id: uuidv7(),
    kind: event.kind,
    userId: event.userId ?? null,
    emailHash: event.email ? createHash("sha256").update(event.email).digest("hex") : null,
    ip: event.ip,
    userAgent: event.userAgent?.slice(0, 300) ?? null,
  });
}

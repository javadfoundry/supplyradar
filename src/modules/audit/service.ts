import { and, count, desc, eq, gte, lt, type SQL } from "drizzle-orm";
import { auditEvents } from "@/db/schema/audit";
import { assertCan } from "@/platform/authz";
import type { Ctx } from "@/platform/context";
import type { Database, Tx } from "@/platform/db";
import { uuidv7 } from "@/platform/ids";
import { type AuditAction, type AuditFilter, PAGE_SIZE } from "./contract";

const SENSITIVE = /password|token|secret|apikey|api_key|cookie|credential/i;

export function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === "object" && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, SENSITIVE.test(k) ? "[REDACTED]" : redact(v)]),
    );
  }
  return value;
}

export interface AuditEntry {
  action: AuditAction;
  entityType:
    | "workspace"
    | "member"
    | "invitation"
    | "category"
    | "product"
    | "project"
    | "supplier"
    | "import_batch"
    | "export"
    | "campaign"
    | "connector"
    | "lead";
  entityId?: string;
  diff?: Record<string, unknown>;
}

/** Call inside the same transaction as the change it describes (CLAUDE.md rule 8). */
export async function recordAudit(
  tx: Tx,
  ctx: Pick<Ctx, "workspaceId" | "userId" | "requestId" | "ip" | "userAgent">,
  entry: AuditEntry,
): Promise<void> {
  await tx.insert(auditEvents).values({
    id: uuidv7(),
    workspaceId: ctx.workspaceId,
    actorId: ctx.userId,
    actorKind: "user",
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId ?? null,
    diff: entry.diff ? (redact(entry.diff) as Record<string, unknown>) : null,
    requestId: ctx.requestId,
    ip: ctx.ip ?? null,
    userAgent: ctx.userAgent?.slice(0, 300) ?? null,
  });
}

/** Days are UTC+3:30 (Tehran has no daylight saving). */
const dayStart = (isoDate: string) => new Date(`${isoDate}T00:00:00+03:30`);

export async function listAuditEvents(database: Database, ctx: Ctx, filter: AuditFilter) {
  assertCan(ctx, "audit:read");
  const conditions: SQL[] = [];
  if (filter.action) conditions.push(eq(auditEvents.action, filter.action));
  if (filter.actorId) conditions.push(eq(auditEvents.actorId, filter.actorId));
  if (filter.from) conditions.push(gte(auditEvents.at, dayStart(filter.from)));
  if (filter.to) {
    conditions.push(lt(auditEvents.at, new Date(dayStart(filter.to).getTime() + 86_400_000)));
  }
  const where = conditions.length ? and(...conditions) : undefined;
  return database.withWorkspace(ctx, async (tx) => {
    const [total] = await tx.select({ n: count() }).from(auditEvents).where(where);
    const events = await tx
      .select()
      .from(auditEvents)
      .where(where)
      .orderBy(desc(auditEvents.at), desc(auditEvents.id))
      .limit(PAGE_SIZE)
      .offset((filter.page - 1) * PAGE_SIZE);
    return { events, total: total?.n ?? 0 };
  });
}

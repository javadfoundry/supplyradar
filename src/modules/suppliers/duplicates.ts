import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { contactPoints, suppliers } from "@/db/schema/suppliers";
import type { Tx } from "@/platform/db";

/** Trigram similarity of match names above which two records are worth a warning. */
export const NAME_SIMILARITY = 0.55;

export interface DuplicateMatch {
  id: string;
  name: string;
  /** "contact": shares a phone, email or site. "name": similar name. */
  reasons: ("contact" | "name")[];
}

export async function findDuplicates(
  tx: Tx,
  candidate: { nameMatch: string; contactKeys: string[] },
): Promise<DuplicateMatch[]> {
  const found = new Map<string, DuplicateMatch>();
  const add = (row: { id: string; name: string }, reason: "contact" | "name") => {
    const match = found.get(row.id) ?? { ...row, reasons: [] };
    if (!match.reasons.includes(reason)) match.reasons.push(reason);
    found.set(row.id, match);
  };

  if (candidate.contactKeys.length > 0) {
    const rows = await tx
      .select({ id: suppliers.id, name: suppliers.name })
      .from(contactPoints)
      .innerJoin(suppliers, eq(suppliers.id, contactPoints.supplierId))
      .where(inArray(contactPoints.valueNorm, candidate.contactKeys))
      .limit(10);
    for (const r of rows) add(r, "contact");
  }
  const similar = await tx
    .select({ id: suppliers.id, name: suppliers.name })
    .from(suppliers)
    .where(
      and(
        isNull(suppliers.archivedAt),
        or(
          eq(suppliers.nameMatch, candidate.nameMatch),
          // `%` lets the trigram index narrow the rows; similarity() applies the real threshold.
          sql`${suppliers.nameMatch} % ${candidate.nameMatch} and similarity(${suppliers.nameMatch}, ${candidate.nameMatch}) >= ${NAME_SIMILARITY}`,
        ),
      ),
    )
    .limit(10);
  for (const r of similar) add(r, "name");
  return [...found.values()];
}

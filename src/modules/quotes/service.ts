import { and, desc, eq } from "drizzle-orm";
import { quotes } from "@/db/schema/pipeline";
import { projectProducts } from "@/db/schema/projects";
import { suppliers } from "@/db/schema/suppliers";
import { workspaceSettings } from "@/db/schema/workspace";
import { recordAudit } from "@/modules/audit";
import { addToPipeline, assertOpenProject } from "@/modules/pipeline";
import { assertCan } from "@/platform/authz";
import type { Ctx } from "@/platform/context";
import type { Database } from "@/platform/db";
import { NotFound, ValidationFailed } from "@/platform/errors";
import { uuidv7 } from "@/platform/ids";
import { normalizeName } from "@/platform/text";
import { type QuoteInput, quoteInput } from "./contract";

/** Quoting a supplier also puts it on the project's board. */
export async function addQuote(database: Database, ctx: Ctx, input: QuoteInput) {
  assertCan(ctx, "quote:create");
  const data = quoteInput.parse(input);
  await addToPipeline(database, ctx, data);
  const id = uuidv7();
  await database.withWorkspace(ctx, async (tx) => {
    await assertOpenProject(tx, data.projectId);
    let { productName, unit } = data;
    if (data.projectProductId) {
      const [item] = await tx
        .select()
        .from(projectProducts)
        .where(
          and(
            eq(projectProducts.id, data.projectProductId),
            eq(projectProducts.projectId, data.projectId),
          ),
        );
      if (!item) throw new NotFound("Project product not found");
      productName = item.name;
      unit ??= item.unit ?? undefined;
    }
    if (!productName || !unit) throw new ValidationFailed("A product name and unit are required");
    const [settings] = await tx.select().from(workspaceSettings);
    const unitPriceRial = Math.round(
      data.unitPrice * (settings?.currencyDisplay === "rial" ? 1 : 10),
    );
    if (unitPriceRial < 1) throw new ValidationFailed("The price is too small");
    await tx.insert(quotes).values({
      id,
      workspaceId: ctx.workspaceId,
      projectId: data.projectId,
      supplierId: data.supplierId,
      projectProductId: data.projectProductId ?? null,
      productName,
      unit,
      unitPriceRial,
      minOrderQty: data.minOrderQty ?? null,
      leadTimeDays: data.leadTimeDays ?? null,
      validUntil: data.validUntil ?? null,
      // "Today" in Tehran.
      receivedAt:
        data.receivedAt ?? new Date(Date.now() + 3.5 * 3_600_000).toISOString().slice(0, 10),
      paymentTerms: data.paymentTerms ?? null,
      notes: data.notes ?? null,
      enteredBy: ctx.userId,
    });
    await recordAudit(tx, ctx, {
      action: "quote.create",
      entityType: "supplier",
      entityId: data.supplierId,
      diff: { projectId: data.projectId, productName, unit, unitPriceRial },
    });
  });
  return { id };
}

export async function deleteQuote(database: Database, ctx: Ctx, id: string) {
  assertCan(ctx, "quote:update");
  await database.withWorkspace(ctx, async (tx) => {
    const [row] = await tx.select().from(quotes).where(eq(quotes.id, id)).for("update");
    if (!row) throw new NotFound("Quote not found");
    await assertOpenProject(tx, row.projectId);
    await tx.delete(quotes).where(eq(quotes.id, id));
    await recordAudit(tx, ctx, {
      action: "quote.delete",
      entityType: "supplier",
      entityId: row.supplierId,
      diff: {
        projectId: row.projectId,
        productName: row.productName,
        unitPriceRial: row.unitPriceRial,
      },
    });
  });
}

export interface ComparisonGroup {
  productName: string;
  unit: string;
  /** One row per supplier: its latest quote, cheapest first. Older ones are in `history`. */
  rows: (QuoteRow & { history: QuoteRow[] })[];
}
export type QuoteRow = typeof quotes.$inferSelect & { supplierName: string };

/**
 * Prices are only compared within the same product and the same unit (after name normalization):
 * no unit conversion is attempted.
 */
export async function compareQuotes(
  database: Database,
  ctx: Ctx,
  projectId: string,
): Promise<ComparisonGroup[]> {
  assertCan(ctx, "supplier:read");
  const rows = await database.withWorkspace(ctx, (tx) =>
    tx
      .select({ quote: quotes, supplierName: suppliers.name })
      .from(quotes)
      .innerJoin(suppliers, eq(suppliers.id, quotes.supplierId))
      .where(eq(quotes.projectId, projectId))
      .orderBy(desc(quotes.receivedAt), desc(quotes.id)),
  );
  const groups = new Map<
    string,
    ComparisonGroup & { bySupplier: Map<string, ComparisonGroup["rows"][number]> }
  >();
  for (const { quote, supplierName } of rows) {
    const key = `${normalizeName(quote.productName)}\u0000${normalizeName(quote.unit)}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        productName: quote.productName,
        unit: quote.unit,
        rows: [],
        bySupplier: new Map(),
      };
      groups.set(key, group);
    }
    const latest = group.bySupplier.get(quote.supplierId);
    if (latest) latest.history.push({ ...quote, supplierName });
    else {
      const row = { ...quote, supplierName, history: [] };
      group.bySupplier.set(quote.supplierId, row);
      group.rows.push(row);
    }
  }
  return [...groups.values()].map(({ productName, unit, rows: r }) => ({
    productName,
    unit,
    rows: r.sort((a, b) => a.unitPriceRial - b.unitPriceRial),
  }));
}

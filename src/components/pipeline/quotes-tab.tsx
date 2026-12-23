import Link from "next/link";
import { ActionForm } from "@/components/auth/action-form";
import { Field } from "@/components/auth/field";
import { Select } from "@/components/ui/select";
import { formatDate, formatMoney, formatNumber, type MoneyDisplay, t } from "@/i18n";
import type { ComparisonGroup, QuoteRow } from "@/modules/quotes";

type Action = (state: { error?: string }, data: FormData) => Promise<{ error?: string }>;

export function QuotesTab({
  projectId,
  groups,
  suppliers,
  products,
  display,
  today,
  canAdd,
  canDelete,
  actions,
}: {
  projectId: string;
  groups: ComparisonGroup[];
  suppliers: { id: string; name: string }[];
  products: { id: string; name: string; unit: string | null }[];
  display: MoneyDisplay;
  /** yyyy-mm-dd, to mark expired quotes. */
  today: string;
  canAdd: boolean;
  canDelete: boolean;
  actions: { add: Action; remove: Action };
}) {
  const cells = (q: QuoteRow) => (
    <>
      <td className="p-2 whitespace-nowrap">{formatMoney(q.unitPriceRial, display)}</td>
      <td className="p-2">{q.minOrderQty ? formatNumber(q.minOrderQty) : null}</td>
      <td className="p-2">{q.leadTimeDays === null ? null : formatNumber(q.leadTimeDays)}</td>
      <td className="p-2 whitespace-nowrap">
        {formatDate(q.receivedAt)}
        {q.validUntil && q.validUntil < today ? (
          <span className="ms-1 text-xs text-destructive">({t("quotes.expired")})</span>
        ) : null}
      </td>
      <td className="p-2">{[q.paymentTerms, q.notes].filter(Boolean).join(" · ")}</td>
      <td className="p-2">
        {canDelete ? (
          <ActionForm
            action={actions.remove}
            submitLabel={t("common.delete")}
            variant="outline"
            inline
          >
            <input type="hidden" name="id" value={q.id} />
          </ActionForm>
        ) : null}
      </td>
    </>
  );
  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">{t("quotes.unitNote")}</p>
      {groups.length === 0 ? <p className="text-sm">{t("quotes.empty")}</p> : null}
      {groups.map((g) => (
        <section key={`${g.productName}|${g.unit}`} data-testid="quote-group" className="space-y-2">
          <h3 className="font-semibold">
            {g.productName} <span className="text-muted-foreground">/ {g.unit}</span>
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full rounded-lg border bg-card text-sm">
              <thead>
                <tr className="border-b">
                  {(
                    [
                      "quotes.supplier",
                      "quotes.price",
                      "quotes.minOrder",
                      "quotes.leadTime",
                      "quotes.date",
                      "projects.notes",
                    ] as const
                  ).map((key) => (
                    <th key={key} className="p-2 text-start">
                      {t(key)}
                    </th>
                  ))}
                  <th />
                </tr>
              </thead>
              {g.rows.map((row, i) => (
                <tbody key={row.id} className="border-b">
                  <tr data-testid="quote-row">
                    <td className="p-2">
                      <Link
                        href={`/suppliers/${row.supplierId}`}
                        className="text-primary underline"
                      >
                        {row.supplierName}
                      </Link>
                      {i === 0 && g.rows.length > 1 ? (
                        <span className="ms-2 rounded bg-accent px-1.5 text-xs">
                          {t("quotes.best")}
                        </span>
                      ) : null}
                    </td>
                    {cells(row)}
                  </tr>
                  {row.history.map((old) => (
                    <tr key={old.id} className="text-muted-foreground">
                      <td className="p-2 text-xs">{t("quotes.history")}</td>
                      {cells(old)}
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
        </section>
      ))}
      {canAdd && suppliers.length > 0 ? (
        <ActionForm action={actions.add} submitLabel={t("quotes.add")} inline keepValues>
          <input type="hidden" name="projectId" value={projectId} />
          <label className="flex items-center gap-2 text-sm">
            {t("quotes.supplier")}
            <Select name="supplierId" className="w-48">
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </label>
          <label className="flex items-center gap-2 text-sm">
            {t("quotes.product")}
            <Select name="projectProductId" className="w-48">
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
              <option value="">{t("quotes.otherProduct")}</option>
            </Select>
          </label>
          <Field label={t("quotes.productName")} name="productName" />
          <Field label={t("catalog.unit")} name="unit" />
          <Field
            label={`${t("quotes.price")} (${t(display === "toman" ? "money.toman" : "money.rial")})`}
            name="unitPrice"
            inputMode="decimal"
            required
          />
          <Field label={t("quotes.minOrder")} name="minOrderQty" inputMode="decimal" />
          <Field label={t("quotes.leadTime")} name="leadTimeDays" inputMode="numeric" />
          <Field label={t("quotes.validUntil")} name="validUntil" type="date" />
          <Field label={t("quotes.receivedAt")} name="receivedAt" type="date" />
          <Field label={t("quotes.paymentTerms")} name="paymentTerms" />
          <Field label={t("projects.notes")} name="notes" />
        </ActionForm>
      ) : null}
    </div>
  );
}

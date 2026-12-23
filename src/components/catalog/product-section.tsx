import { ActionForm } from "@/components/auth/action-form";
import { Field } from "@/components/auth/field";
import { Select } from "@/components/ui/select";
import { t } from "@/i18n";
import { CategoryOptions, type CategoryRow } from "./category-section";

type Action = (state: { error?: string }, data: FormData) => Promise<{ error?: string }>;
export interface ProductRow {
  id: string;
  name: string;
  categoryId: string | null;
  categoryName: string | null;
  defaultUnit: string | null;
  description: string | null;
}

export function ProductSection({
  products,
  categories,
  canEdit,
  actions,
}: {
  products: ProductRow[];
  categories: CategoryRow[];
  canEdit: boolean;
  actions: { create: Action; update: Action; remove: Action };
}) {
  const fields = (p?: ProductRow) => (
    <>
      <Field label={t("catalog.productName")} name="name" defaultValue={p?.name} required />
      <label className="flex items-center gap-2 text-sm">
        {t("catalog.category")}
        <Select name="categoryId" defaultValue={p?.categoryId ?? ""} className="w-48">
          <CategoryOptions categories={categories} empty={t("catalog.noCategory")} />
        </Select>
      </label>
      <Field label={t("catalog.unit")} name="defaultUnit" defaultValue={p?.defaultUnit ?? ""} />
      <Field
        label={t("catalog.description")}
        name="description"
        defaultValue={p?.description ?? ""}
      />
    </>
  );
  return (
    <section className="space-y-3">
      <h2 className="font-semibold">{t("catalog.products")}</h2>
      {products.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("catalog.noProducts")}</p>
      ) : (
        <ul className="divide-y rounded-lg border bg-card">
          {products.map((p) => (
            <li key={p.id} data-testid="product" className="p-2 text-sm">
              <div className="flex flex-wrap gap-3">
                <span className="font-medium">{p.name}</span>
                <span className="text-muted-foreground">{p.categoryName}</span>
                <span className="text-muted-foreground">{p.defaultUnit}</span>
              </div>
              {canEdit ? (
                <details key={JSON.stringify(p)}>
                  <summary className="cursor-pointer text-xs text-primary">
                    {t("common.edit")}
                  </summary>
                  <div className="space-y-2 py-2">
                    <ActionForm
                      action={actions.update}
                      submitLabel={t("common.save")}
                      variant="outline"
                      inline
                      keepValues
                    >
                      <input type="hidden" name="id" value={p.id} />
                      {fields(p)}
                    </ActionForm>
                    <ActionForm
                      action={actions.remove}
                      submitLabel={t("common.delete")}
                      variant="destructive"
                      inline
                    >
                      <input type="hidden" name="id" value={p.id} />
                    </ActionForm>
                  </div>
                </details>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {canEdit ? (
        <ActionForm action={actions.create} submitLabel={t("catalog.addProduct")} inline>
          {/* Remount when categories change so new ones are selectable. */}
          <span key={categories.length} className="contents">
            {fields()}
          </span>
        </ActionForm>
      ) : null}
    </section>
  );
}

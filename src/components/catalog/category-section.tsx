import { ActionForm } from "@/components/auth/action-form";
import { Field } from "@/components/auth/field";
import { Select } from "@/components/ui/select";
import { t } from "@/i18n";

type Action = (state: { error?: string }, data: FormData) => Promise<{ error?: string }>;
export interface CategoryRow {
  id: string;
  parentId: string | null;
  name: string;
  depth: number;
}

/** A <select> of the tree, indented by depth. */
export function CategoryOptions({
  categories,
  empty,
}: {
  categories: CategoryRow[];
  empty: string;
}) {
  return (
    <>
      <option value="">{empty}</option>
      {categories.map((c) => (
        <option key={c.id} value={c.id}>
          {`${"— ".repeat(c.depth)}${c.name}`}
        </option>
      ))}
    </>
  );
}

export function CategorySection({
  categories,
  canEdit,
  actions,
}: {
  categories: CategoryRow[];
  canEdit: boolean;
  actions: { create: Action; update: Action; remove: Action };
}) {
  const parentSelect = (value: string) => (
    <label className="flex items-center gap-2 text-sm">
      {t("catalog.parent")}
      <Select name="parentId" defaultValue={value} className="w-48">
        <CategoryOptions categories={categories} empty={t("catalog.root")} />
      </Select>
    </label>
  );
  return (
    <section className="space-y-3">
      <h2 className="font-semibold">{t("catalog.categories")}</h2>
      {categories.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("catalog.noCategories")}</p>
      ) : (
        <ul className="divide-y rounded-lg border bg-card">
          {categories.map((c) => (
            <li
              key={c.id}
              data-testid="category"
              className="p-2 text-sm"
              style={{ paddingInlineStart: `${0.75 + c.depth * 1.5}rem` }}
            >
              <span className="font-medium">{c.name}</span>
              {canEdit ? (
                <details key={`${c.name}:${c.parentId}`}>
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
                      <input type="hidden" name="id" value={c.id} />
                      <Field label={t("catalog.categoryName")} name="name" defaultValue={c.name} />
                      {parentSelect(c.parentId ?? "")}
                    </ActionForm>
                    <ActionForm
                      action={actions.remove}
                      submitLabel={t("common.delete")}
                      variant="destructive"
                      inline
                    >
                      <input type="hidden" name="id" value={c.id} />
                    </ActionForm>
                  </div>
                </details>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {canEdit ? (
        <ActionForm action={actions.create} submitLabel={t("catalog.addCategory")} inline>
          <Field label={t("catalog.categoryName")} name="name" required />
          {/* Remount when the tree changes so new categories are selectable. */}
          <span key={categories.length}>{parentSelect("")}</span>
        </ActionForm>
      ) : null}
    </section>
  );
}

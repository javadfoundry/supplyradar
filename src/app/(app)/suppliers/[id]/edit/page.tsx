import { notFound } from "next/navigation";
import { ActionForm } from "@/components/auth/action-form";
import { Field } from "@/components/auth/field";
import { Select } from "@/components/ui/select";
import { t } from "@/i18n";
import { listCategories } from "@/modules/catalog";
import { listProjectOwners } from "@/modules/projects";
import { SUPPLIER_STATUSES, SUPPLIER_TYPES } from "@/modules/suppliers";
import { requireViewer } from "@/platform/auth";
import { can } from "@/platform/authz";
import { getDatabase } from "@/platform/db";
import { updateSupplierAction } from "../../../../supplier-actions";
import { loadSupplier } from "../../load-supplier";

const textarea = "w-full rounded-md border bg-card px-3 py-2 text-sm";

export default async function EditSupplierPage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx } = await requireViewer();
  const { id } = await params;
  const data = await loadSupplier(ctx, id);
  const { supplier } = data;
  if (!can(ctx, "supplier:update") || supplier.archivedAt) notFound();
  const database = getDatabase();
  const [members, categories] = await Promise.all([
    listProjectOwners(database, ctx),
    listCategories(database, ctx),
  ]);
  const chosen = new Set(data.categories.map((c) => c.id));
  return (
    <div className="max-w-lg space-y-4">
      <h1 className="text-xl font-bold">{supplier.name}</h1>
      <ActionForm action={updateSupplierAction} submitLabel={t("common.save")} keepValues>
        <input type="hidden" name="id" value={supplier.id} />
        <Field label={t("suppliers.name")} name="name" defaultValue={supplier.name} required />
        <Field
          label={t("suppliers.legalName")}
          name="legalName"
          defaultValue={supplier.legalName ?? ""}
        />
        <label className="block space-y-1 text-sm">
          <span className="block">{t("suppliers.type")}</span>
          <Select name="type" defaultValue={supplier.type}>
            {SUPPLIER_TYPES.map((x) => (
              <option key={x} value={x}>
                {t(`supplierType.${x}`)}
              </option>
            ))}
          </Select>
        </label>
        <label className="block space-y-1 text-sm">
          <span className="block">{t("suppliers.status")}</span>
          <Select name="status" defaultValue={supplier.status}>
            {SUPPLIER_STATUSES.map((x) => (
              <option key={x} value={x}>
                {t(`supplierStatus.${x}`)}
              </option>
            ))}
          </Select>
        </label>
        <label className="block space-y-1 text-sm">
          <span className="block">{t("suppliers.assignee")}</span>
          <Select name="assigneeId" defaultValue={supplier.assigneeId ?? undefined}>
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name}
              </option>
            ))}
          </Select>
        </label>
        <label className="block space-y-1 text-sm">
          <span className="block">{t("suppliers.description")}</span>
          <textarea
            name="description"
            rows={3}
            defaultValue={supplier.description ?? ""}
            className={textarea}
          />
        </label>
        <Field label={t("suppliers.tags")} name="tags" defaultValue={data.tags.join("، ")} />
        {categories.length > 0 ? (
          <fieldset className="space-y-1 rounded-md border p-3 text-sm">
            <legend className="px-1">{t("suppliers.categories")}</legend>
            {categories.map((c) => (
              <label
                key={c.id}
                className="flex items-center gap-2"
                style={{ paddingInlineStart: `${c.depth * 1.5}rem` }}
              >
                <input
                  type="checkbox"
                  name="categoryIds"
                  value={c.id}
                  defaultChecked={chosen.has(c.id)}
                />
                {c.name}
              </label>
            ))}
          </fieldset>
        ) : null}
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="doNotContact" defaultChecked={supplier.doNotContact} />
          {t("suppliers.dnc")}
        </label>
        <Field
          label={t("suppliers.dncReason")}
          name="doNotContactReason"
          defaultValue={supplier.doNotContactReason ?? ""}
        />
      </ActionForm>
    </div>
  );
}

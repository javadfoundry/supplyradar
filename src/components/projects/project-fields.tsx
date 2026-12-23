import { Field } from "@/components/auth/field";
import { Select } from "@/components/ui/select";
import { t } from "@/i18n";
import type { Role } from "@/platform/context";

export interface ProjectValues {
  title: string;
  description: string | null;
  status: string;
  targetSupplierCount: number | null;
  dueAt: string | null;
  ownerId: string | null;
  criteria: {
    notes?: string | undefined;
    supplierTypes: string[];
    shipsToOtherCities: boolean;
    maxMinimumOrder?: number | undefined;
  };
}

const textarea = "w-full rounded-md border bg-card px-3 py-2 text-sm";

export function ProjectFields({
  values,
  owners,
  statuses,
  supplierTypes,
}: {
  values?: ProjectValues;
  owners: { userId: string; name: string; role?: Role }[];
  /** Only the edit form offers a status. */
  statuses?: readonly ("draft" | "active" | "paused" | "done")[];
  supplierTypes: readonly (
    | "wholesaler"
    | "manufacturer"
    | "distributor"
    | "importer"
    | "retailer_wholesale"
    | "other"
  )[];
}) {
  return (
    <>
      <Field label={t("projects.name")} name="title" defaultValue={values?.title} required />
      <label className="block space-y-1 text-sm">
        <span className="block">{t("projects.description")}</span>
        <textarea
          name="description"
          rows={3}
          defaultValue={values?.description ?? ""}
          className={textarea}
        />
      </label>
      {statuses ? (
        <label className="block space-y-1 text-sm">
          <span className="block">{t("projects.status")}</span>
          <Select name="status" defaultValue={values?.status}>
            {statuses.map((s) => (
              <option key={s} value={s}>
                {t(`projectStatus.${s}`)}
              </option>
            ))}
          </Select>
        </label>
      ) : null}
      <label className="block space-y-1 text-sm">
        <span className="block">{t("projects.owner")}</span>
        <Select name="ownerId" defaultValue={values?.ownerId ?? undefined}>
          {owners.map((o) => (
            <option key={o.userId} value={o.userId}>
              {o.name}
            </option>
          ))}
        </Select>
      </label>
      <Field
        label={t("projects.target")}
        name="targetSupplierCount"
        inputMode="numeric"
        defaultValue={values?.targetSupplierCount ?? ""}
      />
      <Field
        label={t("projects.due")}
        name="dueAt"
        type="date"
        defaultValue={values?.dueAt ?? ""}
      />
      <fieldset className="space-y-2 rounded-md border p-3 text-sm">
        <legend className="px-1 font-semibold">{t("projects.criteria")}</legend>
        <p>{t("projects.supplierTypes")}</p>
        <div className="flex flex-wrap gap-3">
          {supplierTypes.map((s) => (
            <label key={s} className="flex items-center gap-1">
              <input
                type="checkbox"
                name="supplierTypes"
                value={s}
                defaultChecked={values?.criteria.supplierTypes.includes(s)}
              />
              {t(`supplierType.${s}`)}
            </label>
          ))}
        </div>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            name="shipsToOtherCities"
            defaultChecked={values?.criteria.shipsToOtherCities}
          />
          {t("projects.ships")}
        </label>
        <Field
          label={t("projects.maxMinimumOrder")}
          name="maxMinimumOrder"
          inputMode="numeric"
          defaultValue={values?.criteria.maxMinimumOrder ?? ""}
        />
        <label className="block space-y-1">
          <span className="block">{t("projects.notes")}</span>
          <textarea
            name="notes"
            rows={2}
            defaultValue={values?.criteria.notes ?? ""}
            className={textarea}
          />
        </label>
      </fieldset>
    </>
  );
}

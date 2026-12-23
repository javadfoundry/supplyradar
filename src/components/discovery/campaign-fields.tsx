import { Field } from "@/components/auth/field";
import { CityPicker } from "@/components/projects/city-picker";
import { Select } from "@/components/ui/select";
import { type MessageKey, t } from "@/i18n";
import { CAMPAIGN_TYPES, type CampaignConfig } from "@/modules/discovery/contract";

export function CampaignFields({
  projects,
  cities,
  current,
}: {
  projects: { id: string; title: string }[];
  cities: { code: string; province: string; name: string }[];
  current?: { name: string; projectId: string; config: CampaignConfig };
}) {
  const config = current?.config;
  const products = config?.products
    .map((p) => (p.synonyms.length ? `${p.name}: ${p.synonyms.join("، ")}` : p.name))
    .join("\n");
  return (
    <>
      <Field label={t("discovery.name")} name="name" defaultValue={current?.name} required />
      {current ? (
        <input type="hidden" name="projectId" value={current.projectId} />
      ) : (
        <label className="block text-sm">
          {t("discovery.project")}
          <Select name="projectId" aria-label={t("discovery.project")}>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </Select>
        </label>
      )}
      <label className="block text-sm">
        {t("discovery.products")}
        <textarea
          name="products"
          rows={3}
          required
          defaultValue={products}
          aria-label={t("discovery.products")}
          className="w-full rounded-md border bg-card p-2"
        />
      </label>
      <fieldset className="flex flex-wrap gap-3 text-sm">
        <legend>{t("discovery.types")}</legend>
        {CAMPAIGN_TYPES.map((type) => (
          <label key={type} className="flex items-center gap-1">
            <input
              type="checkbox"
              name="supplierTypes"
              value={type}
              defaultChecked={config ? config.supplierTypes.includes(type) : type === "wholesaler"}
            />
            {t(`supplierType.${type}` as MessageKey)}
          </label>
        ))}
      </fieldset>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span>{t("discovery.cities")}</span>
        {Array.from({ length: Math.max(3, config?.cityCodes.length ?? 0) }, (_, i) => (
          <CityPicker
            // biome-ignore lint/suspicious/noArrayIndexKey: the pickers are positions.
            key={i}
            cities={cities}
            selected={config?.cityCodes[i] ?? null}
            emptyLabel={t("suppliers.anyCity")}
          />
        ))}
      </div>
      <Field
        label={t("discovery.maxTasks")}
        name="maxTasks"
        type="number"
        defaultValue={String(config?.limits.maxTasks ?? 100)}
      />
      <Field
        label={t("discovery.maxLeads")}
        name="maxLeads"
        type="number"
        defaultValue={String(config?.limits.maxLeads ?? 500)}
      />
    </>
  );
}

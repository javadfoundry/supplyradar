import Link from "next/link";
import { ActionForm } from "@/components/auth/action-form";
import { Field } from "@/components/auth/field";
import { ExportLinks } from "@/components/io/export-links";
import { CityPicker } from "@/components/projects/city-picker";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { formatNumber, t } from "@/i18n";
import { listCategories, listCities } from "@/modules/catalog";
import {
  listSavedViews,
  listSuppliers,
  SUPPLIER_PAGE_SIZE,
  SUPPLIER_SORTS,
  SUPPLIER_STATUSES,
  SUPPLIER_TYPES,
  supplierFilter,
} from "@/modules/suppliers";
import { requireViewer } from "@/platform/auth";
import { can } from "@/platform/authz";
import { getDatabase } from "@/platform/db";
import { deleteViewAction, saveViewAction } from "../../supplier-actions";

export default async function SuppliersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { ctx } = await requireViewer();
  const params = await searchParams;
  // Empty form fields arrive as "".
  const filter = supplierFilter.parse(
    Object.fromEntries(Object.entries(params).filter(([, v]) => v !== "")),
  );
  const database = getDatabase();
  const [{ rows, total }, categories, cities, views] = await Promise.all([
    listSuppliers(database, ctx, filter),
    listCategories(database, ctx),
    listCities(database),
    listSavedViews(database, ctx),
  ]);
  const currentQuery = new URLSearchParams(
    Object.entries(filter).flatMap(([k, v]) =>
      v === undefined || k === "page" ? [] : [[k, String(v)]],
    ),
  ).toString();

  const pageHref = (page: number) => {
    const query = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...filter, page })) {
      if (v !== undefined) query.set(k, String(v));
    }
    return `/suppliers?${query}`;
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-bold">{t("suppliers.title")}</h1>
        {can(ctx, "supplier:create") ? (
          <Link href="/suppliers/new" className={buttonVariants()}>
            {t("suppliers.new")}
          </Link>
        ) : null}
      </div>
      <section aria-label={t("views.title")} className="flex flex-wrap items-center gap-2 text-sm">
        {views.map((v) => (
          <span key={v.id} data-testid="saved-view" className="flex items-center gap-1">
            <Link href={`/suppliers?${v.query}`} className="text-primary underline">
              {v.name}
            </Link>
            <ActionForm
              action={deleteViewAction}
              submitLabel={t("common.delete")}
              variant="outline"
              inline
            >
              <input type="hidden" name="id" value={v.id} />
            </ActionForm>
          </span>
        ))}
        <ActionForm action={saveViewAction} submitLabel={t("views.save")} variant="outline" inline>
          <input type="hidden" name="query" value={currentQuery} />
          <Field label={t("views.name")} name="name" required />
        </ActionForm>
      </section>
      {can(ctx, "export:run") ? (
        <ExportLinks href={`/api/export/suppliers?${currentQuery}`} />
      ) : null}
      {/* Remount when a saved view changes the address, so the fields show its values. */}
      <form key={currentQuery} method="get" className="flex flex-wrap items-center gap-2">
        <Input
          name="q"
          defaultValue={filter.q}
          aria-label={t("suppliers.search")}
          placeholder={t("suppliers.search")}
          className="w-72"
        />
        <Select
          name="type"
          aria-label={t("suppliers.type")}
          defaultValue={filter.type ?? ""}
          className="w-40"
        >
          <option value="">{t("suppliers.type")}</option>
          {SUPPLIER_TYPES.map((x) => (
            <option key={x} value={x}>
              {t(`supplierType.${x}`)}
            </option>
          ))}
        </Select>
        <Select
          name="status"
          aria-label={t("suppliers.status")}
          defaultValue={filter.status ?? ""}
          className="w-32"
        >
          <option value="">{t("suppliers.status")}</option>
          {SUPPLIER_STATUSES.map((x) => (
            <option key={x} value={x}>
              {t(`supplierStatus.${x}`)}
            </option>
          ))}
        </Select>
        <Select
          name="categoryId"
          aria-label={t("catalog.category")}
          defaultValue={filter.categoryId ?? ""}
          className="w-40"
        >
          <option value="">{t("catalog.category")}</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {`${"— ".repeat(c.depth)}${c.name}`}
            </option>
          ))}
        </Select>
        <CityPicker cities={cities} emptyLabel={t("suppliers.anyCity")} />
        <Select
          name="sort"
          aria-label={t("suppliers.sort")}
          defaultValue={filter.sort}
          className="w-36"
        >
          {SUPPLIER_SORTS.map((x) => (
            <option key={x} value={x}>
              {t(`suppliers.${x}Sort`)}
            </option>
          ))}
        </Select>
        <label className="flex items-center gap-1 text-sm">
          <input
            type="checkbox"
            name="archived"
            value="1"
            defaultChecked={filter.archived === "1"}
          />
          {t("suppliers.archivedOnly")}
        </label>
        <Button type="submit" variant="outline">
          {t("suppliers.filter")}
        </Button>
      </form>
      <p className="text-sm text-muted-foreground">
        {t("suppliers.count", { count: formatNumber(total) })}
      </p>
      {rows.length === 0 ? (
        <p className="text-sm">{t("suppliers.empty")}</p>
      ) : (
        <table className="w-full rounded-lg border bg-card text-sm">
          <thead>
            <tr className="border-b">
              {(
                ["suppliers.name", "suppliers.type", "projects.city", "suppliers.status"] as const
              ).map((key) => (
                <th key={key} className="p-2 text-start">
                  {t(key)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.id} data-testid="supplier-row" className="border-b">
                <td className="p-2">
                  <Link href={`/suppliers/${s.id}`} className="text-primary underline">
                    {s.name}
                  </Link>
                  {s.doNotContact ? (
                    <span className="ms-2 rounded bg-destructive px-1.5 py-0.5 text-[10px] text-primary-foreground">
                      {t("suppliers.dnc")}
                    </span>
                  ) : null}
                </td>
                <td className="p-2">
                  {t(`supplierType.${s.type as (typeof SUPPLIER_TYPES)[number]}`)}
                </td>
                <td className="p-2">{s.city}</td>
                <td className="p-2">{t(`supplierStatus.${s.status}`)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="flex gap-4 text-sm text-primary underline">
        {filter.page > 1 ? (
          <Link href={pageHref(filter.page - 1)}>{t("suppliers.previous")}</Link>
        ) : null}
        {filter.page * SUPPLIER_PAGE_SIZE < total ? (
          <Link href={pageHref(filter.page + 1)}>{t("suppliers.next")}</Link>
        ) : null}
      </div>
    </div>
  );
}

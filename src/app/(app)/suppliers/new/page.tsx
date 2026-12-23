import { notFound } from "next/navigation";
import { NewSupplierForm } from "@/components/suppliers/new-supplier-form";
import { t } from "@/i18n";
import { listCities } from "@/modules/catalog";
import { listProjectOwners } from "@/modules/projects";
import { SUPPLIER_TYPES } from "@/modules/suppliers";
import { requireViewer } from "@/platform/auth";
import { can } from "@/platform/authz";
import { getDatabase } from "@/platform/db";
import { createSupplierAction } from "../../../supplier-actions";

export default async function NewSupplierPage() {
  const { ctx } = await requireViewer();
  if (!can(ctx, "supplier:create")) notFound();
  const database = getDatabase();
  const [members, cities] = await Promise.all([
    listProjectOwners(database, ctx),
    listCities(database),
  ]);
  members.sort((a, b) => Number(b.userId === ctx.userId) - Number(a.userId === ctx.userId));
  return (
    <div className="max-w-lg space-y-4">
      <h1 className="text-xl font-bold">{t("suppliers.new")}</h1>
      <NewSupplierForm
        action={createSupplierAction}
        types={SUPPLIER_TYPES.map((x) => ({ value: x, label: t(`supplierType.${x}`) }))}
        members={members}
        cities={cities}
      />
    </div>
  );
}

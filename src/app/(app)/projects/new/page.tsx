import { notFound } from "next/navigation";
import { ActionForm } from "@/components/auth/action-form";
import { ProjectFields } from "@/components/projects/project-fields";
import { t } from "@/i18n";
import { listProjectOwners, SUPPLIER_TYPES } from "@/modules/projects";
import { requireViewer } from "@/platform/auth";
import { can } from "@/platform/authz";
import { getDatabase } from "@/platform/db";
import { createProjectAction } from "../../../project-actions";

export default async function NewProjectPage() {
  const { ctx } = await requireViewer();
  if (!can(ctx, "project:create")) notFound();
  const owners = await listProjectOwners(getDatabase(), ctx);
  // The signed-in user is the default owner.
  owners.sort((a, b) => Number(b.userId === ctx.userId) - Number(a.userId === ctx.userId));
  return (
    <div className="max-w-lg space-y-4">
      <h1 className="text-xl font-bold">{t("projects.new")}</h1>
      <ActionForm action={createProjectAction} submitLabel={t("projects.create")} keepValues>
        <ProjectFields owners={owners} supplierTypes={SUPPLIER_TYPES} />
      </ActionForm>
    </div>
  );
}

import { notFound } from "next/navigation";
import { ActionForm } from "@/components/auth/action-form";
import { ProjectFields } from "@/components/projects/project-fields";
import { t } from "@/i18n";
import { listProjectOwners, PROJECT_STATUSES, SUPPLIER_TYPES } from "@/modules/projects";
import { requireViewer } from "@/platform/auth";
import { can } from "@/platform/authz";
import { getDatabase } from "@/platform/db";
import { updateProjectAction } from "../../../../project-actions";
import { loadProject } from "../../load-project";

export default async function EditProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx } = await requireViewer();
  const { id } = await params;
  const { project } = await loadProject(ctx, id);
  if (!can(ctx, "project:update") || project.status === "archived") notFound();
  const owners = await listProjectOwners(getDatabase(), ctx);
  return (
    <div className="max-w-lg space-y-4">
      <h1 className="text-xl font-bold">{project.title}</h1>
      <ActionForm action={updateProjectAction} submitLabel={t("common.save")} keepValues>
        <input type="hidden" name="id" value={project.id} />
        <ProjectFields
          values={project}
          owners={owners}
          statuses={PROJECT_STATUSES}
          supplierTypes={SUPPLIER_TYPES}
        />
      </ActionForm>
    </div>
  );
}

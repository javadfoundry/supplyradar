import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { formatDate, formatNumber, t } from "@/i18n";
import { listProjects, PROJECT_STATUSES, projectFilter } from "@/modules/projects";
import { requireViewer } from "@/platform/auth";
import { can } from "@/platform/authz";
import { getDatabase } from "@/platform/db";

export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { ctx } = await requireViewer();
  const filter = projectFilter.parse(await searchParams);
  const rows = await listProjects(getDatabase(), ctx, filter);
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-bold">{t("projects.title")}</h1>
        {can(ctx, "project:create") ? (
          <Link href="/projects/new" className={buttonVariants()}>
            {t("projects.new")}
          </Link>
        ) : null}
      </div>
      <form method="get" className="flex items-center gap-2">
        <Select
          name="status"
          aria-label={t("projects.status")}
          defaultValue={filter.status ?? ""}
          className="w-64"
        >
          <option value="">{t("projects.all")}</option>
          {[...PROJECT_STATUSES, "archived" as const].map((s) => (
            <option key={s} value={s}>
              {t(`projectStatus.${s}`)}
            </option>
          ))}
        </Select>
        <Button type="submit" variant="outline">
          {t("projects.filter")}
        </Button>
      </form>
      {rows.length === 0 ? (
        <p className="text-sm">{t("projects.empty")}</p>
      ) : (
        <table className="w-full rounded-lg border bg-card text-sm">
          <thead>
            <tr className="border-b">
              {(
                [
                  "projects.name",
                  "projects.status",
                  "projects.owner",
                  "projects.cities",
                  "projects.target",
                  "projects.dueShort",
                ] as const
              ).map((key) => (
                <th key={key} className="p-2 text-start">
                  {t(key)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id} data-testid="project-row" className="border-b">
                <td className="p-2">
                  <Link href={`/projects/${p.id}`} className="text-primary underline">
                    {p.title}
                  </Link>
                </td>
                <td className="p-2">{t(`projectStatus.${p.status}`)}</td>
                <td className="p-2">{p.ownerName}</td>
                <td className="p-2">{formatNumber(p.cityCount)}</td>
                <td className="p-2">
                  {p.targetSupplierCount ? formatNumber(p.targetSupplierCount) : null}
                </td>
                <td className="p-2">{p.dueAt ? formatDate(p.dueAt) : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

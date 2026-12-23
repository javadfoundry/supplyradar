import { LayoutDashboard } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/ui/empty-state";
import { WorkerStatusCard } from "@/components/ui/worker-status-card";
import { formatDateTime, t } from "@/i18n";
import { listMyFollowUps } from "@/modules/interactions";
import { getWorkerStatus } from "@/modules/jobs/heartbeat";
import { requireViewer } from "@/platform/auth";
import { getDatabase } from "@/platform/db";

export default async function DashboardPage() {
  const { ctx } = await requireViewer();
  const database = getDatabase();
  const [worker, followUps] = await Promise.all([
    getWorkerStatus(database.db),
    listMyFollowUps(database, ctx),
  ]);
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">{t("dashboard.title")}</h1>
      <WorkerStatusCard {...worker} />
      {followUps.length > 0 ? (
        <section className="space-y-2">
          <h2 className="font-semibold">{t("crm.myFollowUps")}</h2>
          <ul className="divide-y rounded-lg border bg-card">
            {followUps.map((f) => (
              <li
                key={f.id}
                data-testid="my-follow-up"
                className="flex flex-wrap gap-3 p-2 text-sm"
              >
                <Link href={`/suppliers/${f.supplierId}`} className="text-primary underline">
                  {f.supplierName}
                </Link>
                <span>{f.title}</span>
                <span className="text-muted-foreground">{formatDateTime(f.dueAt)}</span>
                {f.overdue ? (
                  <span className="font-semibold text-destructive">{t("crm.overdue")}</span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <EmptyState
          icon={<LayoutDashboard />}
          title={t("dashboard.emptyTitle")}
          description={t("dashboard.emptyBody")}
        />
      )}
    </div>
  );
}

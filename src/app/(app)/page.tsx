import { LayoutDashboard } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { WorkerStatusCard } from "@/components/ui/worker-status-card";
import { t } from "@/i18n";
import { getWorkerStatus } from "@/modules/jobs/heartbeat";
import { requireViewer } from "@/platform/auth";
import { getDatabase } from "@/platform/db";

export default async function DashboardPage() {
  await requireViewer();
  const worker = await getWorkerStatus(getDatabase().db);
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">{t("dashboard.title")}</h1>
      <WorkerStatusCard {...worker} />
      <EmptyState
        icon={<LayoutDashboard />}
        title={t("dashboard.emptyTitle")}
        description={t("dashboard.emptyBody")}
      />
    </div>
  );
}

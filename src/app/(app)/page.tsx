import { LayoutDashboard } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { t } from "@/i18n";

export default function DashboardPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">{t("dashboard.title")}</h1>
      <EmptyState
        icon={<LayoutDashboard />}
        title={t("dashboard.emptyTitle")}
        description={t("dashboard.emptyBody")}
      />
    </div>
  );
}

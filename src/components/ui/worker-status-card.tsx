import { formatDateTime, t } from "@/i18n";
import { cn } from "@/lib/utils";

export function WorkerStatusCard({
  alive,
  lastSeenAt,
  lastJobAt,
}: {
  alive: boolean;
  lastSeenAt: Date | null;
  lastJobAt: Date | null;
}) {
  const at = (d: Date | null) => (d ? formatDateTime(d) : t("worker.never"));
  return (
    <section className="max-w-md space-y-2 rounded-lg border bg-card p-4 text-sm">
      <h2 className="flex items-center justify-between font-semibold">
        {t("worker.title")}
        <span
          data-testid="worker-state"
          className={cn("rounded bg-muted px-2 py-0.5 text-xs", !alive && "text-destructive")}
        >
          {alive ? t("worker.up") : t("worker.down")}
        </span>
      </h2>
      <dl className="grid grid-cols-2 gap-1 text-muted-foreground">
        <dt>{t("worker.lastSeen")}</dt>
        <dd>{at(lastSeenAt)}</dd>
        <dt>{t("worker.lastJob")}</dt>
        <dd>{at(lastJobAt)}</dd>
      </dl>
    </section>
  );
}

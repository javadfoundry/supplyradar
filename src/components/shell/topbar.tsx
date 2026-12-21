import { CircleUserRound } from "lucide-react";
import { t } from "@/i18n";

/** Placeholder until Phase 1 (auth/workspace): shows honest "no workspace" state. */
export function Topbar() {
  return (
    <header className="flex h-14 items-center justify-between gap-4 border-b bg-card px-4">
      <div className="text-sm text-muted-foreground">
        {t("topbar.workspace")}: <span className="text-foreground">{t("topbar.noWorkspace")}</span>
      </div>
      <div
        className="flex items-center gap-2 text-sm text-muted-foreground"
        title={t("status.notImplemented")}
      >
        <CircleUserRound className="size-5" aria-hidden />
        <span>{t("topbar.account")}</span>
      </div>
    </header>
  );
}

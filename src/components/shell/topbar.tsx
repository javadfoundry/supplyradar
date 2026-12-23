import { CircleUserRound } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";

export interface TopbarProps {
  userName: string;
  workspaces: { workspaceId: string; name: string }[];
  activeWorkspaceId: string;
  switchAction: (data: FormData) => Promise<void>;
  logoutAction: () => Promise<void>;
}

export function Topbar(props: TopbarProps) {
  return (
    <header className="flex h-14 items-center justify-between gap-4 border-b bg-card px-4">
      <div className="flex items-center gap-2 text-sm">
        {/* key: remount after switching so the uncontrolled select shows the new value */}
        <form key={props.activeWorkspaceId} action={props.switchAction} className="flex gap-2">
          <label className="flex items-center gap-2 text-muted-foreground">
            {t("topbar.workspace")}
            <select
              name="workspaceId"
              defaultValue={props.activeWorkspaceId}
              className="h-8 rounded-md border bg-card px-2 text-foreground"
            >
              {props.workspaces.map((w) => (
                <option key={w.workspaceId} value={w.workspaceId}>
                  {w.name}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit" variant="outline" size="sm" aria-label={t("workspace.switch")}>
            {t("workspace.switchAction")}
          </Button>
        </form>
        <Link href="/onboarding" className="text-primary underline">
          {t("workspace.new")}
        </Link>
      </div>
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <CircleUserRound className="size-5" aria-hidden />
        <span>{props.userName}</span>
        <form action={props.logoutAction}>
          <Button type="submit" variant="ghost" size="sm">
            {t("auth.logout")}
          </Button>
        </form>
      </div>
    </header>
  );
}

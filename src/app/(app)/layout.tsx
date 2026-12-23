import type { ReactNode } from "react";
import { AppShell } from "@/components/shell/app-shell";
import { requireViewer } from "@/platform/auth";
import { can } from "@/platform/authz";
import { logoutAction } from "../(auth)/actions";
import { switchWorkspaceAction } from "../workspace-actions";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const viewer = await requireViewer();
  return (
    <AppShell
      hiddenNav={can(viewer.ctx, "audit:read") ? [] : ["/audit"]}
      topbar={{
        userName: viewer.user.name,
        workspaces: viewer.workspaces,
        activeWorkspaceId: viewer.ctx.workspaceId,
        switchAction: switchWorkspaceAction,
        logoutAction,
      }}
    >
      {children}
    </AppShell>
  );
}

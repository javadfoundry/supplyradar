import type { ReactNode } from "react";
import { Sidebar } from "./sidebar";
import { Topbar, type TopbarProps } from "./topbar";

export function AppShell({
  topbar,
  hiddenNav,
  children,
}: {
  topbar: TopbarProps;
  hiddenNav: string[];
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-screen">
      <Sidebar hidden={hiddenNav} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar {...topbar} />
        <main className="flex-1 p-6">{children}</main>
      </div>
    </div>
  );
}

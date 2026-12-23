"use client";

import {
  ArrowLeftRight,
  FolderKanban,
  LayoutDashboard,
  type LucideIcon,
  Package,
  Radar,
  ScrollText,
  Settings,
  Truck,
  Upload,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { NAV_ITEMS, type NavItem } from "./nav-items";

const ICONS: Record<NavItem["icon"], LucideIcon> = {
  dashboard: LayoutDashboard,
  projects: FolderKanban,
  catalog: Package,
  suppliers: Truck,
  discovery: Radar,
  quotes: ArrowLeftRight,
  import: Upload,
  settings: Settings,
  audit: ScrollText,
};

export function Sidebar({ hidden = [] }: { hidden?: string[] }) {
  const pathname = usePathname();
  return (
    <aside className="hidden w-60 shrink-0 flex-col border-e bg-card md:flex">
      <div className="flex h-14 items-center gap-2 border-b px-4 font-bold">
        <Radar className="size-5 text-primary" aria-hidden />
        <span>{t("app.name")}</span>
      </div>
      <nav aria-label={t("nav.menu")} className="flex flex-col gap-1 p-2">
        {NAV_ITEMS.filter((item) => !hidden.includes(item.href)).map((item) => {
          const Icon = ICONS[item.icon];
          const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          const base = "flex items-center gap-2 rounded-md px-3 py-2 text-sm";
          if (!item.implemented) {
            return (
              <span
                key={item.href}
                aria-disabled="true"
                title={t("status.notImplemented")}
                className={cn(base, "cursor-not-allowed text-muted-foreground/70")}
              >
                <Icon className="size-4" aria-hidden />
                <span className="flex-1">{t(item.key)}</span>
                <span className="rounded bg-muted px-1.5 py-0.5 text-[10px]">
                  {t("status.comingSoon")}
                </span>
              </span>
            );
          }
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                base,
                "hover:bg-accent",
                active && "bg-accent font-semibold text-accent-foreground",
              )}
            >
              <Icon className="size-4" aria-hidden />
              <span>{t(item.key)}</span>
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}

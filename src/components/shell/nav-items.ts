import type { MessageKey } from "@/i18n";

export interface NavItem {
  key: MessageKey;
  href: string;
  /** Honest status: items whose feature does not exist yet are shown disabled with a badge. */
  implemented: boolean;
  icon:
    | "dashboard"
    | "projects"
    | "catalog"
    | "suppliers"
    | "discovery"
    | "quotes"
    | "import"
    | "audit"
    | "settings";
}

export const NAV_ITEMS: readonly NavItem[] = [
  { key: "nav.dashboard", href: "/", implemented: true, icon: "dashboard" },
  { key: "nav.projects", href: "/projects", implemented: true, icon: "projects" },
  { key: "nav.catalog", href: "/catalog", implemented: true, icon: "catalog" },
  { key: "nav.suppliers", href: "/suppliers", implemented: true, icon: "suppliers" },
  { key: "nav.discovery", href: "/discovery", implemented: true, icon: "discovery" },
  { key: "nav.leads", href: "/leads", implemented: true, icon: "discovery" },
  { key: "nav.quotes", href: "/quotes", implemented: false, icon: "quotes" },
  { key: "nav.import", href: "/imports", implemented: true, icon: "import" },
  { key: "nav.audit", href: "/audit", implemented: true, icon: "audit" },
  { key: "nav.settings", href: "/settings", implemented: true, icon: "settings" },
];

import { buttonVariants } from "@/components/ui/button";
import { t } from "@/i18n";

/** Plain links: the route answers with an attachment. */
export function ExportLinks({ href, label }: { href: string; label?: string }) {
  const join = href.includes("?") ? "&" : "?";
  return (
    <span className="flex items-center gap-2 text-sm">
      <span className="text-muted-foreground">{label ?? t("io.export")}</span>
      {(["xlsx", "csv"] as const).map((format) => (
        <a
          key={format}
          href={`${href}${join}format=${format}`}
          className={buttonVariants({ variant: "outline", size: "sm" })}
          download
        >
          {format === "xlsx" ? "Excel" : "CSV"}
        </a>
      ))}
    </span>
  );
}

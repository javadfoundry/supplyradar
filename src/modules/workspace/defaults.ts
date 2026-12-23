import { t } from "@/i18n";

/** Seeded per workspace; users may rename them later (FR-CRM-7). */
export const DEFAULT_PIPELINE_STAGES = [
  { name: t("pipeline.new"), kind: "open", color: "slate" },
  { name: t("pipeline.contacted"), kind: "open", color: "sky" },
  { name: t("pipeline.quoting"), kind: "open", color: "amber" },
  { name: t("pipeline.negotiating"), kind: "open", color: "violet" },
  { name: t("pipeline.approved"), kind: "won", color: "emerald" },
  { name: t("pipeline.rejected"), kind: "lost", color: "rose" },
] as const;

import Link from "next/link";
import { ActionForm } from "@/components/auth/action-form";
import { CampaignFields } from "@/components/discovery/campaign-fields";
import { CaptureForm } from "@/components/discovery/capture-form";
import { type MessageKey, t } from "@/i18n";
import { listCities } from "@/modules/catalog";
import { CONNECTORS, listCampaigns } from "@/modules/discovery";
import { listProjects } from "@/modules/projects";
import { requireViewer } from "@/platform/auth";
import { can } from "@/platform/authz";
import { getDatabase } from "@/platform/db";
import { captureAction, saveCampaignAction } from "../../discovery-actions";

export default async function DiscoveryPage() {
  const { ctx } = await requireViewer();
  const database = getDatabase();
  const [campaigns, projects, cities] = await Promise.all([
    listCampaigns(database, ctx),
    listProjects(database, ctx),
    listCities(database),
  ]);
  const open = projects.filter((p) => p.status !== "archived");
  return (
    <div className="space-y-6">
      <h1 className="text-xl font-bold">{t("discovery.title")}</h1>

      {can(ctx, "lead:review") ? (
        <section className="space-y-3 rounded-lg border bg-card p-4">
          <h2 className="font-semibold">{t("discovery.capture")}</h2>
          <p className="text-sm text-muted-foreground">{t("discovery.captureHint")}</p>
          <CaptureForm action={captureAction} campaigns={campaigns.map((c) => c.campaign)} />
        </section>
      ) : null}

      <section className="space-y-2">
        <h2 className="font-semibold">{t("discovery.campaigns")}</h2>
        {campaigns.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("discovery.noCampaigns")}</p>
        ) : (
          <ul className="divide-y rounded-lg border bg-card text-sm">
            {campaigns.map(({ campaign, projectTitle }) => (
              <li key={campaign.id} className="flex flex-wrap items-center gap-3 p-3">
                <Link href={`/discovery/${campaign.id}`} className="text-primary underline">
                  {campaign.name}
                </Link>
                <span className="text-muted-foreground">{projectTitle}</span>
                <span className="ms-auto">{t(`discovery.status.${campaign.status}`)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {can(ctx, "campaign:create") ? (
        <section className="space-y-3 rounded-lg border bg-card p-4">
          <h2 className="font-semibold">{t("discovery.newCampaign")}</h2>
          {open.length === 0 ? (
            <p className="text-sm">{t("discovery.noProjects")}</p>
          ) : (
            <ActionForm action={saveCampaignAction} submitLabel={t("discovery.create")} keepValues>
              <CampaignFields projects={open} cities={cities} />
            </ActionForm>
          )}
        </section>
      ) : null}

      <section className="space-y-2">
        <h2 className="font-semibold">{t("discovery.sources")}</h2>
        <ul className="flex flex-wrap gap-2 text-sm">
          {CONNECTORS.map((c) => (
            <li key={c.id} className="rounded-md border bg-card px-2 py-1">
              {t(`discovery.connector.${c.id}` as MessageKey)}:{" "}
              <span className="text-muted-foreground">
                {t(`discovery.support.${c.policy.status}`)}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

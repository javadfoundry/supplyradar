import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ActionForm } from "@/components/auth/action-form";
import { Field } from "@/components/auth/field";
import { CampaignFields } from "@/components/discovery/campaign-fields";
import { AutoRefresh } from "@/components/io/auto-refresh";
import { formatDate, formatNumber, type MessageKey, t } from "@/i18n";
import { listCities } from "@/modules/catalog";
import { getCampaign } from "@/modules/discovery";
import { requireViewer } from "@/platform/auth";
import { can } from "@/platform/authz";
import { getDatabase } from "@/platform/db";
import { NotFound } from "@/platform/errors";
import {
  addKeywordAction,
  approveKeywordsAction,
  cancelRunAction,
  generateKeywordsAction,
  saveCampaignAction,
  startRunAction,
} from "../../../discovery-actions";

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx } = await requireViewer();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const { campaign, terms, runs, tasks } = await getCampaign(getDatabase(), ctx, id.data).catch(
    (e) => {
      if (e instanceof NotFound) notFound();
      throw e;
    },
  );
  const canEdit = can(ctx, "campaign:create");
  const cities = canEdit ? await listCities(getDatabase()) : [];
  const latest = runs[0];
  const active = latest?.status === "queued" || latest?.status === "running";
  const hidden = <input type="hidden" name="campaignId" value={campaign.id} />;
  return (
    <div className="space-y-6">
      {active ? <AutoRefresh /> : null}
      <div className="space-y-1">
        <Link href="/discovery" className="text-sm text-primary underline">
          {t("discovery.title")}
        </Link>
        <h1 className="text-xl font-bold">{campaign.name}</h1>
        <p className="text-sm text-muted-foreground">
          {t(`discovery.status.${campaign.status}`)} ·{" "}
          {campaign.config.products.map((p) => p.name).join("، ")}
        </p>
        <Link href={`/leads?campaignId=${campaign.id}`} className="text-sm text-primary underline">
          {t("leads.title")}
        </Link>
      </div>

      {canEdit ? (
        <details className="rounded-lg border bg-card p-4">
          <summary className="cursor-pointer font-semibold">{t("common.edit")}</summary>
          <div className="mt-3">
            <ActionForm action={saveCampaignAction} submitLabel={t("common.save")} keepValues>
              <input type="hidden" name="id" value={campaign.id} />
              <CampaignFields projects={[]} cities={cities} current={campaign} />
            </ActionForm>
          </div>
        </details>
      ) : null}

      <section className="space-y-3 rounded-lg border bg-card p-4">
        <h2 className="font-semibold">{t("discovery.keywords")}</h2>
        <p className="text-sm text-muted-foreground">{t("discovery.approveHint")}</p>
        {canEdit ? (
          <div className="flex flex-wrap items-center gap-3">
            <ActionForm
              action={generateKeywordsAction}
              submitLabel={t("discovery.generate")}
              variant="outline"
              inline
            >
              {hidden}
            </ActionForm>
            <ActionForm
              action={addKeywordAction}
              submitLabel={t("discovery.addTerm")}
              variant="outline"
              inline
            >
              {hidden}
              <Field label={t("discovery.term")} name="term" required />
            </ActionForm>
          </div>
        ) : null}
        {terms.length ? (
          <ActionForm
            // Remount when the list changes, so new terms show their stored state.
            key={terms.map((k) => `${k.id}${k.approved}`).join()}
            action={approveKeywordsAction}
            submitLabel={t("discovery.saveApproval")}
            inline
          >
            {hidden}
            <ul className="grid w-full gap-1 text-sm sm:grid-cols-2 lg:grid-cols-3">
              {terms.map((k) => (
                <li key={k.id}>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      name="ids"
                      value={k.id}
                      defaultChecked={k.approved}
                      disabled={!canEdit}
                    />
                    {k.term}
                  </label>
                </li>
              ))}
            </ul>
          </ActionForm>
        ) : null}
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold">{t("discovery.runs")}</h2>
        <p className="text-sm text-muted-foreground">{t("discovery.sourcesNote")}</p>
        {can(ctx, "campaign:run") && campaign.status === "ready" && !active ? (
          <ActionForm action={startRunAction} submitLabel={t("discovery.run")} inline>
            {hidden}
          </ActionForm>
        ) : null}
        <ul className="divide-y rounded-lg border bg-card text-sm">
          {runs.map((run) => (
            <li key={run.id} data-testid="run" className="flex flex-wrap items-center gap-3 p-3">
              <span>{formatDate(run.createdAt)}</span>
              <strong>{t(`discovery.run.${run.status}`)}</strong>
              {Object.entries(run.stats)
                .filter(([, v]) => v > 0)
                .map(([k, v]) => (
                  <span key={k} className="text-muted-foreground">
                    {t(`discovery.stat.${k}` as MessageKey)}: {formatNumber(v)}
                  </span>
                ))}
              {can(ctx, "campaign:cancel") &&
              (run.status === "queued" || run.status === "running") ? (
                <span className="ms-auto">
                  <ActionForm
                    action={cancelRunAction}
                    submitLabel={t("discovery.cancelRun")}
                    variant="outline"
                    inline
                  >
                    <input type="hidden" name="runId" value={run.id} />
                  </ActionForm>
                </span>
              ) : null}
            </li>
          ))}
        </ul>
        {tasks.length ? (
          <details className="rounded-lg border bg-card p-4 text-sm">
            <summary className="cursor-pointer font-semibold">{t("discovery.tasks")}</summary>
            <ul className="mt-2 space-y-1">
              {tasks.map((task) => (
                <li key={task.id} className="flex flex-wrap gap-2">
                  <span>{task.query}</span>
                  <span className="text-muted-foreground">
                    {t(`discovery.connector.${task.connectorId}` as MessageKey)} ·{" "}
                    {t(`discovery.task.${task.status}`)}
                    {task.errorCode ? ` (${task.errorCode})` : ""}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>
    </div>
  );
}

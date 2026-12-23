import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ActionForm } from "@/components/auth/action-form";
import { Field } from "@/components/auth/field";
import { CityPicker } from "@/components/projects/city-picker";
import { Select } from "@/components/ui/select";
import { formatDate, formatNumber, type MessageKey, t } from "@/i18n";
import { listCities } from "@/modules/catalog";
import { getLead, REJECT_REASONS } from "@/modules/leads";
import { listProjects } from "@/modules/projects";
import { SUPPLIER_TYPES } from "@/modules/suppliers";
import { requireViewer } from "@/platform/auth";
import { can } from "@/platform/authz";
import { getDatabase } from "@/platform/db";
import { NotFound } from "@/platform/errors";
import {
  approveLeadAction,
  deferLeadAction,
  dismissDuplicateAction,
  mergeLeadAction,
  rejectLeadsAction,
  updateLeadAction,
} from "../../../discovery-actions";

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx } = await requireViewer();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const database = getDatabase();
  const data = await getLead(database, ctx, id.data).catch((e) => {
    if (e instanceof NotFound) notFound();
    throw e;
  });
  const { lead, contacts, evidence, duplicates, city } = data;
  const open = lead.status === "needs_review" || lead.status === "possible_duplicate";
  const review = open && can(ctx, "lead:review");
  const [projects, cities] = review
    ? await Promise.all([listProjects(database, ctx), listCities(database)])
    : [[], []];
  const hidden = <input type="hidden" name="leadId" value={lead.id} />;
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <Link href="/leads" className="text-sm text-primary underline">
          {t("leads.title")}
        </Link>
        <h1 className="text-xl font-bold">{lead.name}</h1>
        <p className="text-sm" data-testid="lead-status">
          {t(`leads.status.${lead.status}`)} · {t(`supplierType.${lead.type}` as MessageKey)}
          {city ? ` · ${city}` : ""}
        </p>
        {lead.address ? <p className="text-sm">{lead.address}</p> : null}
        {lead.rejectReason ? (
          <p className="text-sm text-muted-foreground">
            {t(`leads.rejected.${lead.rejectReason}` as MessageKey)} {lead.rejectNote}
          </p>
        ) : null}
        {lead.promotedSupplierId ? (
          <Link
            href={`/suppliers/${lead.promotedSupplierId}`}
            className="text-sm text-primary underline"
          >
            {t("discovery.open")}
          </Link>
        ) : null}
      </div>

      <section className="space-y-1 rounded-lg border bg-card p-4 text-sm">
        <h2 className="font-semibold">
          {t("leads.score")}: {formatNumber(lead.score)}
        </h2>
        <p className="text-muted-foreground">
          {t("leads.why")}:{" "}
          {Object.entries(lead.scoreBreakdown)
            .map(([k, v]) => `${t(`leads.part.${k}` as MessageKey)} +${formatNumber(v)}`)
            .join("، ")}
        </p>
      </section>

      {contacts ? (
        <section className="space-y-1 text-sm">
          <h2 className="font-semibold">{t("leads.contacts")}</h2>
          <ul>
            {contacts.map((c) => (
              <li key={c.id}>
                {t(`contactKind.${c.kind}` as MessageKey)}: <bdi dir="ltr">{c.valueRaw}</bdi>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {duplicates.length ? (
        <section className="space-y-2">
          <h2 className="font-semibold">{t("leads.duplicates")}</h2>
          <ul className="divide-y rounded-lg border bg-card text-sm">
            {duplicates.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 p-3">
                <Link
                  href={d.otherType === "lead" ? `/leads/${d.otherId}` : `/suppliers/${d.otherId}`}
                  className="text-primary underline"
                >
                  {d.name}
                </Link>
                <span className="text-muted-foreground">
                  {d.reasons.map((r) => t(`leads.reason.${r}` as MessageKey)).join("، ")}
                </span>
                {review ? (
                  <span className="ms-auto flex gap-2">
                    {(
                      [
                        [mergeLeadAction, "leads.merge"],
                        [dismissDuplicateAction, "leads.different"],
                      ] as const
                    ).map(([action, label]) => (
                      <ActionForm
                        key={label}
                        action={action}
                        submitLabel={t(label)}
                        variant="outline"
                        inline
                      >
                        {hidden}
                        <input type="hidden" name="otherId" value={d.otherId} />
                      </ActionForm>
                    ))}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {evidence.length ? (
        <section className="space-y-2">
          <h2 className="font-semibold">{t("leads.evidence")}</h2>
          <ul className="divide-y rounded-lg border bg-card text-sm">
            {evidence.map(({ evidence: e, connectorId, sourceUrl, fetchedAt }) => (
              <li key={e.id} className="space-y-1 p-3">
                {/* Source text is data: rendered as text, never as markup. */}
                <p className="whitespace-pre-wrap">«{e.snippet}»</p>
                <p className="text-muted-foreground">
                  {t(`discovery.connector.${connectorId}` as MessageKey)} · {formatDate(fetchedAt)}
                  {sourceUrl ? (
                    <>
                      {" · "}
                      <bdi dir="ltr">{sourceUrl}</bdi>
                    </>
                  ) : null}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {review ? (
        <section className="space-y-4 rounded-lg border bg-card p-4">
          {lead.status === "needs_review" ? (
            <ActionForm
              action={approveLeadAction}
              submitLabel={t("leads.approve")}
              inline
              keepValues
            >
              {hidden}
              <Select
                name="projectId"
                aria-label={t("leads.approveProject")}
                defaultValue={lead.projectId ?? ""}
                className="w-56"
              >
                <option value="">{t("leads.noProject")}</option>
                {projects
                  .filter((p) => p.status !== "archived")
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
              </Select>
              <label className="flex items-center gap-1 text-sm">
                <input type="checkbox" name="allowSimilarName" />
                {t("leads.allowSimilar")}
              </label>
            </ActionForm>
          ) : null}
          <ActionForm
            action={rejectLeadsAction}
            submitLabel={t("leads.reject")}
            variant="destructive"
            inline
          >
            <input type="hidden" name="leadIds" value={lead.id} />
            <Select name="reason" aria-label={t("leads.rejectReason")} className="w-48">
              {REJECT_REASONS.map((r) => (
                <option key={r} value={r}>
                  {t(`leads.rejected.${r}`)}
                </option>
              ))}
            </Select>
            <Field label={t("leads.rejectNote")} name="note" />
          </ActionForm>
          <ActionForm
            action={deferLeadAction}
            submitLabel={t("leads.defer")}
            variant="outline"
            inline
          >
            {hidden}
          </ActionForm>
          <details>
            <summary className="cursor-pointer text-sm font-semibold">{t("leads.edit")}</summary>
            <div className="mt-2">
              <ActionForm action={updateLeadAction} submitLabel={t("common.save")} keepValues>
                {hidden}
                <Field label={t("suppliers.name")} name="name" defaultValue={lead.name} required />
                <Select name="type" aria-label={t("suppliers.type")} defaultValue={lead.type}>
                  {SUPPLIER_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {t(`supplierType.${type}`)}
                    </option>
                  ))}
                </Select>
                <CityPicker cities={cities} selected={lead.cityCode} />
                <Field
                  label={t("io.field.address")}
                  name="address"
                  defaultValue={lead.address ?? ""}
                />
              </ActionForm>
            </div>
          </details>
        </section>
      ) : null}
    </div>
  );
}

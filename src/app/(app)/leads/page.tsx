import Link from "next/link";
import { ActionForm } from "@/components/auth/action-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { formatNumber, t } from "@/i18n";
import {
  LEAD_PAGE_SIZE,
  LEAD_STATUSES,
  leadFilter,
  listLeads,
  REJECT_REASONS,
} from "@/modules/leads";
import { requireViewer } from "@/platform/auth";
import { can } from "@/platform/authz";
import { getDatabase } from "@/platform/db";
import { rejectLeadsAction } from "../../discovery-actions";

export default async function LeadsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { ctx } = await requireViewer();
  const filter = leadFilter.parse(
    Object.fromEntries(Object.entries(await searchParams).filter(([, v]) => v !== "")),
  );
  const { rows, total } = await listLeads(getDatabase(), ctx, filter);
  const open = filter.status === "needs_review" || filter.status === "possible_duplicate";
  const review = open && can(ctx, "lead:review");
  const pageHref = (page: number) => {
    const query = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...filter, page })) {
      if (v !== undefined) query.set(k, String(v));
    }
    return `/leads?${query}`;
  };
  const list = (
    <ul className="w-full divide-y rounded-lg border bg-card text-sm">
      {rows.map(({ lead, city }) => (
        <li key={lead.id} data-testid="lead-row" className="flex flex-wrap items-center gap-3 p-3">
          {review ? (
            <input
              type="checkbox"
              name="leadIds"
              value={lead.id}
              aria-label={`${t("leads.select")} ${lead.name}`}
            />
          ) : null}
          <Link href={`/leads/${lead.id}`} className="text-primary underline">
            {lead.name}
          </Link>
          <span>{city}</span>
          <span className="text-muted-foreground">{lead.products.join("، ")}</span>
          <span className="ms-auto" title={t("leads.score")}>
            {formatNumber(lead.score)}
          </span>
        </li>
      ))}
    </ul>
  );
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">{t("leads.title")}</h1>
      <form method="get" className="flex flex-wrap items-center gap-2">
        <Select
          name="status"
          aria-label={t("suppliers.status")}
          defaultValue={filter.status}
          className="w-44"
        >
          {LEAD_STATUSES.map((s) => (
            <option key={s} value={s}>
              {t(`leads.status.${s}`)}
            </option>
          ))}
        </Select>
        <Input
          name="q"
          aria-label={t("leads.search")}
          placeholder={t("leads.search")}
          defaultValue={filter.q ?? ""}
          className="w-56"
        />
        {filter.campaignId ? (
          <input type="hidden" name="campaignId" value={filter.campaignId} />
        ) : null}
        {filter.projectId ? (
          <input type="hidden" name="projectId" value={filter.projectId} />
        ) : null}
        <label className="flex items-center gap-1 text-sm">
          <input
            type="checkbox"
            name="hasPhone"
            value="1"
            defaultChecked={filter.hasPhone === "1"}
          />
          {t("leads.hasPhone")}
        </label>
        <Button type="submit" variant="outline">
          {t("leads.filter")}
        </Button>
      </form>
      <p className="text-sm text-muted-foreground">
        {t("leads.count", { count: formatNumber(total) })}
      </p>
      {rows.length === 0 ? (
        <p className="text-sm">{t("leads.none")}</p>
      ) : review ? (
        <ActionForm
          action={rejectLeadsAction}
          submitLabel={t("leads.rejectSelected")}
          variant="outline"
          inline
        >
          {list}
          <Select name="reason" aria-label={t("leads.rejectReason")} className="w-48">
            {REJECT_REASONS.map((r) => (
              <option key={r} value={r}>
                {t(`leads.rejected.${r}`)}
              </option>
            ))}
          </Select>
        </ActionForm>
      ) : (
        list
      )}
      {total > LEAD_PAGE_SIZE ? (
        <div className="flex items-center gap-3 text-sm">
          {filter.page > 1 ? (
            <Link href={pageHref(filter.page - 1)} className="text-primary underline">
              {t("suppliers.previous")}
            </Link>
          ) : null}
          <span>{formatNumber(filter.page)}</span>
          {filter.page * LEAD_PAGE_SIZE < total ? (
            <Link href={pageHref(filter.page + 1)} className="text-primary underline">
              {t("suppliers.next")}
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

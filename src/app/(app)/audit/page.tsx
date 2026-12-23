import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { formatDateTime, formatNumber, t } from "@/i18n";
import { AUDIT_ACTIONS, auditFilter, listAuditEvents, PAGE_SIZE } from "@/modules/audit";
import { requireViewer } from "@/platform/auth";
import { getUserNames, listMembers } from "@/platform/auth/members";
import { can } from "@/platform/authz";
import { getDatabase } from "@/platform/db";

const control = "block h-9 rounded-md border bg-card px-2 text-sm";

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { ctx } = await requireViewer();
  if (!can(ctx, "audit:read")) notFound();
  const filter = auditFilter.parse(await searchParams);
  const database = getDatabase();
  const { events, total } = await listAuditEvents(database, ctx, filter);
  const members = await listMembers(database.db, ctx.workspaceId);
  // Former members still have names in the history.
  const names = await getUserNames(
    database.db,
    events.flatMap((e) => (e.actorId ? [e.actorId] : [])),
  );

  const pageHref = (page: number) => {
    const query = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...filter, page })) {
      if (v !== undefined) query.set(k, String(v));
    }
    return `/audit?${query}`;
  };

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">{t("audit.title")}</h1>
      <form method="get" className="flex flex-wrap items-end gap-3 text-sm">
        <label>
          {t("audit.action")}
          <select name="action" defaultValue={filter.action ?? ""} className={control}>
            <option value="">{t("audit.all")}</option>
            {AUDIT_ACTIONS.map((a) => (
              <option key={a} value={a}>
                {t(`audit.action.${a}`)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("audit.actor")}
          <select name="actorId" defaultValue={filter.actorId ?? ""} className={control}>
            <option value="">{t("audit.all")}</option>
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("audit.from")}
          <input type="date" name="from" defaultValue={filter.from} className={control} />
        </label>
        <label>
          {t("audit.to")}
          <input type="date" name="to" defaultValue={filter.to} className={control} />
        </label>
        <Button type="submit" variant="outline">
          {t("audit.filter")}
        </Button>
      </form>

      <p className="text-sm text-muted-foreground">
        {t("audit.count", { count: formatNumber(total) })}
      </p>
      {events.length === 0 ? (
        <p className="text-sm">{t("audit.empty")}</p>
      ) : (
        <table className="w-full rounded-lg border bg-card text-sm">
          <thead>
            <tr className="border-b text-start">
              <th className="p-2 text-start">{t("audit.time")}</th>
              <th className="p-2 text-start">{t("audit.actor")}</th>
              <th className="p-2 text-start">{t("audit.action")}</th>
              <th className="p-2 text-start">{t("audit.details")}</th>
            </tr>
          </thead>
          <tbody>
            {events.map((e) => (
              <tr key={e.id} data-testid="audit-row" className="border-b align-top">
                <td className="p-2 whitespace-nowrap">{formatDateTime(e.at)}</td>
                <td className="p-2">{e.actorId ? names.get(e.actorId) : null}</td>
                <td className="p-2">
                  {t(`audit.action.${e.action as (typeof AUDIT_ACTIONS)[number]}`)}
                </td>
                <td className="p-2">
                  <code dir="ltr" className="block max-w-md break-all text-xs">
                    {e.diff ? JSON.stringify(e.diff) : ""}
                  </code>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="flex gap-4 text-sm text-primary underline">
        {filter.page > 1 ? <Link href={pageHref(filter.page - 1)}>{t("audit.newer")}</Link> : null}
        {filter.page * PAGE_SIZE < total ? (
          <Link href={pageHref(filter.page + 1)}>{t("audit.older")}</Link>
        ) : null}
      </div>
    </div>
  );
}

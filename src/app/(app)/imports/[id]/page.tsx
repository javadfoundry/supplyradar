import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ActionForm } from "@/components/auth/action-form";
import { AutoRefresh } from "@/components/io/auto-refresh";
import { buttonVariants } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { formatNumber, type MessageKey, t } from "@/i18n";
import { fieldLabel, fieldsOf, getImport, summarize } from "@/modules/io";
import { requireViewer } from "@/platform/auth";
import { can } from "@/platform/authz";
import { getDatabase } from "@/platform/db";
import { NotFound } from "@/platform/errors";
import {
  bulkActionAction,
  cancelImportAction,
  confirmImportAction,
  rowActionAction,
  saveMappingAction,
} from "../../../io-actions";

type Data = Awaited<ReturnType<typeof getImport>>;

export default async function ImportPage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx } = await requireViewer();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success || !can(ctx, "import:run")) notFound();
  const database = getDatabase();
  const data = await getImport(database, ctx, id.data).catch((e) => {
    if (e instanceof NotFound) notFound();
    throw e;
  });
  const { batch } = data;
  const running = ["parsing", "validating", "importing"].includes(batch.status);
  const summary =
    batch.status === "awaiting_confirmation" ? await summarize(database, ctx, batch.id) : null;
  const resumable = batch.status === "failed" && batch.stats.committing === 1;
  const hidden = <input type="hidden" name="batchId" value={batch.id} />;

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <Link href="/imports" className="text-sm text-primary underline">
          {t("io.title")}
        </Link>
        <h1 className="text-xl font-bold">{data.fileName}</h1>
        <p className="text-sm" data-testid="batch-status">
          {t(`io.batch.${batch.status}`)} · {formatNumber(batch.stats.total ?? 0)} {t("io.rows")}
        </p>
        {batch.error ? (
          <p role="alert" className="text-sm text-destructive">
            {t(`io.error.${batch.error}` as MessageKey)}
          </p>
        ) : null}
      </div>
      {running ? <AutoRefresh /> : null}

      {batch.status === "awaiting_mapping" || batch.status === "awaiting_confirmation" ? (
        <Mapping data={data} open={batch.status === "awaiting_mapping"} />
      ) : null}

      {summary ? (
        <section className="space-y-3 rounded-lg border bg-card p-4">
          <h2 className="font-semibold">{t("io.summary")}</h2>
          <dl className="flex flex-wrap gap-6 text-sm">
            {(["create", "merge", "skip", "error", "duplicate"] as const).map((k) => (
              <div key={k}>
                <dt className="text-muted-foreground">{t(`io.summary.${k}`)}</dt>
                <dd className="text-lg font-bold" data-testid={`summary-${k}`}>
                  {formatNumber(summary[k])}
                </dd>
              </div>
            ))}
          </dl>
          <ActionForm action={confirmImportAction} submitLabel={t("io.confirm")} inline>
            {hidden}
          </ActionForm>
        </section>
      ) : null}

      {batch.status === "awaiting_confirmation" && data.duplicates.length > 0 ? (
        <Duplicates data={data} />
      ) : null}

      {batch.status === "completed" ? (
        <dl className="flex flex-wrap gap-6 rounded-lg border bg-card p-4 text-sm">
          {(["created", "merged", "conflicts", "error"] as const).map((k) => (
            <div key={k}>
              <dt className="text-muted-foreground">{t(`io.done.${k}`)}</dt>
              <dd className="text-lg font-bold" data-testid={`done-${k}`}>
                {formatNumber(batch.stats[k] ?? 0)}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}

      {data.errors.length > 0 ? (
        <section className="space-y-2">
          <h2 className="font-semibold">{t("io.errors")}</h2>
          <ul className="divide-y rounded-lg border bg-card text-sm">
            {data.errors.map(({ row }) => (
              <li key={row.id} className="p-3">
                {t("io.report.row")} {formatNumber(row.rowNo)}:{" "}
                {(row.errors ?? [])
                  .map((e) => `${fieldLabel(e.field)}: ${t(`io.issue.${e.code}` as MessageKey)}`)
                  .join("، ")}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        {["awaiting_confirmation", "completed", "failed"].includes(batch.status) ? (
          <a
            href={`/api/imports/${batch.id}/report`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
            download
          >
            {t("io.report")}
          </a>
        ) : null}
        {resumable ? (
          <ActionForm action={confirmImportAction} submitLabel={t("io.resume")} inline>
            {hidden}
          </ActionForm>
        ) : null}
        {["awaiting_mapping", "awaiting_confirmation", "failed"].includes(batch.status) ? (
          <ActionForm
            action={cancelImportAction}
            submitLabel={t("io.cancel")}
            variant="outline"
            inline
          >
            {hidden}
          </ActionForm>
        ) : null}
      </div>
    </div>
  );
}

function Mapping({ data, open }: { data: Data; open: boolean }) {
  const { batch, sample } = data;
  const headers = batch.headers ?? [];
  return (
    <details open={open} className="rounded-lg border bg-card p-4">
      <summary className="cursor-pointer font-semibold">{t("io.mapping")}</summary>
      <div className="mt-3 space-y-3">
        <ActionForm action={saveMappingAction} submitLabel={t("io.validate")} keepValues>
          <input type="hidden" name="batchId" value={batch.id} />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {fieldsOf(batch.kind).map((field) => (
              <label key={field} className="block text-sm">
                {fieldLabel(field)}
                <Select
                  name={`map.${field}`}
                  aria-label={fieldLabel(field)}
                  defaultValue={batch.mapping?.[field] ?? ""}
                >
                  <option value="">{t("io.unmapped")}</option>
                  {headers.map((header, i) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: columns are positions.
                    <option key={i} value={i}>
                      {header || `${t("io.column")} ${formatNumber(i + 1)}`}
                      {sample[0]?.row.raw[i] ? ` (${sample[0].row.raw[i].slice(0, 30)})` : ""}
                    </option>
                  ))}
                </Select>
              </label>
            ))}
          </div>
        </ActionForm>
      </div>
    </details>
  );
}

function Duplicates({ data }: { data: Data }) {
  const { batch } = data;
  const choicesFor = (reason: "contact" | "name" | "file" | null) =>
    batch.kind === "products" || reason === "file"
      ? (["skip"] as const)
      : reason === "contact"
        ? (["skip", "merge"] as const)
        : (["skip", "merge", "create"] as const);
  return (
    <section className="space-y-2">
      <h2 className="font-semibold">{t("io.duplicates")}</h2>
      {batch.kind === "suppliers" ? (
        <div className="flex flex-wrap gap-2">
          {(["merge", "skip"] as const).map((action) => (
            <ActionForm
              key={action}
              action={bulkActionAction}
              submitLabel={t(`io.all.${action}`)}
              variant="outline"
              inline
            >
              <input type="hidden" name="batchId" value={batch.id} />
              <input type="hidden" name="action" value={action} />
            </ActionForm>
          ))}
        </div>
      ) : null}
      <ul className="divide-y rounded-lg border bg-card text-sm">
        {data.duplicates.map(({ row, matchedName }) => (
          <li
            key={row.id}
            data-testid="duplicate"
            className="flex flex-wrap items-center gap-3 p-3"
          >
            <span>
              {t("io.report.row")} {formatNumber(row.rowNo)}:{" "}
              <strong>{String(row.normalized?.name ?? "")}</strong>
            </span>
            <span className="text-muted-foreground">
              {row.matchReason ? t(`io.match.${row.matchReason}`) : ""}
              {matchedName ? ` (${matchedName})` : ""}
            </span>
            <span className="ms-auto">
              <ActionForm
                action={rowActionAction}
                submitLabel={t("common.save")}
                variant="outline"
                inline
                keepValues
              >
                <input type="hidden" name="batchId" value={batch.id} />
                <input type="hidden" name="rowId" value={row.id} />
                <Select
                  key={row.action}
                  name="action"
                  defaultValue={row.action ?? "skip"}
                  aria-label={t("io.choice")}
                  className="w-44"
                >
                  {choicesFor(row.matchReason).map((c) => (
                    <option key={c} value={c}>
                      {t(`io.action.${c}`)}
                    </option>
                  ))}
                </Select>
              </ActionForm>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

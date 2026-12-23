import Link from "next/link";
import { ExportLinks } from "@/components/io/export-links";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { formatDate, formatNumber, type MessageKey, t } from "@/i18n";
import { IMPORT_KINDS, listImports } from "@/modules/io";
import { requireViewer } from "@/platform/auth";
import { can } from "@/platform/authz";
import { getDatabase } from "@/platform/db";

const UPLOAD_ERRORS = ["size", "type", "zip", "bomb", "empty", "denied", "failed"];

export default async function ImportsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { ctx } = await requireViewer();
  const { error } = await searchParams;
  if (!can(ctx, "import:run")) {
    return <p className="text-sm text-muted-foreground">{t("io.noImport")}</p>;
  }
  const batches = await listImports(getDatabase(), ctx);
  return (
    <div className="space-y-6">
      <h1 className="text-xl font-bold">{t("io.title")}</h1>
      <section className="space-y-3 rounded-lg border bg-card p-4">
        <h2 className="font-semibold">{t("io.upload")}</h2>
        <p className="text-sm text-muted-foreground">{t("io.uploadHint")}</p>
        <form
          action="/api/imports"
          method="post"
          encType="multipart/form-data"
          className="flex flex-wrap items-center gap-2"
        >
          <Select name="kind" aria-label={t("io.kind")} className="w-48">
            {IMPORT_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`io.kind.${k}`)}
              </option>
            ))}
          </Select>
          <input
            type="file"
            name="file"
            accept=".xlsx,.csv"
            required
            aria-label={t("io.file")}
            className="text-sm"
          />
          <Button type="submit">{t("io.upload")}</Button>
        </form>
        {error && UPLOAD_ERRORS.includes(error) ? (
          <p role="alert" className="text-sm text-destructive">
            {t(`io.error.${error}` as MessageKey)}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-4">
          {IMPORT_KINDS.map((k) => (
            <ExportLinks
              key={k}
              href={`/api/imports/template?kind=${k}`}
              label={`${t("io.template")} ${t(`io.kind.${k}`)}`}
            />
          ))}
        </div>
      </section>
      <section className="space-y-2">
        <h2 className="font-semibold">{t("io.history")}</h2>
        {batches.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("io.none")}</p>
        ) : (
          <ul className="divide-y rounded-lg border bg-card text-sm">
            {batches.map(({ batch, fileName }) => (
              <li key={batch.id} className="flex flex-wrap items-center gap-3 p-3">
                <Link href={`/imports/${batch.id}`} className="text-primary underline">
                  {fileName}
                </Link>
                <span>{t(`io.kind.${batch.kind}`)}</span>
                <span>{t(`io.batch.${batch.status}`)}</span>
                <span className="text-muted-foreground">
                  {formatNumber(batch.stats.total ?? 0)} {t("io.rows")}
                </span>
                <span className="ms-auto text-muted-foreground">{formatDate(batch.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

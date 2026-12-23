import { ActionForm } from "@/components/auth/action-form";
import { Field } from "@/components/auth/field";
import { Select } from "@/components/ui/select";
import { formatDateTime, formatNumber, t } from "@/i18n";
import {
  DIRECTIONS,
  type getActivity,
  INTERACTION_KINDS,
  RATING_CRITERIA,
} from "@/modules/interactions";

type Action = (state: { error?: string }, data: FormData) => Promise<{ error?: string }>;
type Data = Awaited<ReturnType<typeof getActivity>>;
type Kind = (typeof INTERACTION_KINDS)[number];

const list = "divide-y rounded-lg border bg-card";
const muted = "text-sm text-muted-foreground";
const textarea = "w-full rounded-md border bg-card px-3 py-2 text-sm";

export function Activity({
  supplierId,
  data,
  userId,
  members,
  can,
  actions,
}: {
  supplierId: string;
  data: Data;
  userId: string;
  members: { userId: string; name: string }[];
  can: {
    log: boolean;
    followUp: boolean;
    /** Any follow-up, or only those assigned to the viewer. */
    updateAll: boolean;
    updateOwn: boolean;
    rate: boolean;
  };
  actions: { note: Action; log: Action; followUp: Action; status: Action; rate: Action };
}) {
  const hidden = <input type="hidden" name="supplierId" value={supplierId} />;
  return (
    <>
      <section className="space-y-3">
        <h2 className="font-semibold">{t("crm.followUps")}</h2>
        {data.followUps.length === 0 ? (
          <p className={muted}>{t("crm.noFollowUps")}</p>
        ) : (
          <ul className={list}>
            {data.followUps.map((f) => (
              <li
                key={f.id}
                data-testid="follow-up"
                className="flex flex-wrap items-center gap-3 p-2 text-sm"
              >
                <span className="font-medium">{f.title}</span>
                <span>{formatDateTime(f.dueAt)}</span>
                <span className="text-muted-foreground">{f.assigneeName}</span>
                <span className="rounded bg-muted px-1.5 text-xs">{t(`followUp.${f.status}`)}</span>
                {f.overdue ? (
                  <span className="text-xs font-semibold text-destructive">{t("crm.overdue")}</span>
                ) : null}
                <span className="flex-1" />
                {can.updateAll || (can.updateOwn && f.assigneeId === userId) ? (
                  <ActionForm
                    key={f.status}
                    action={actions.status}
                    submitLabel={t(f.status === "open" ? "crm.done" : "crm.reopen")}
                    variant="outline"
                    inline
                  >
                    <input type="hidden" name="id" value={f.id} />
                    <input
                      type="hidden"
                      name="status"
                      value={f.status === "open" ? "done" : "open"}
                    />
                  </ActionForm>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {can.followUp ? (
          <ActionForm action={actions.followUp} submitLabel={t("crm.addFollowUp")} inline>
            {hidden}
            <Field label={t("crm.followUpTitle")} name="title" required />
            <Field label={t("crm.due")} name="dueAt" type="datetime-local" required />
            <Select name="assigneeId" aria-label={t("suppliers.assignee")} className="w-40">
              {members.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.name}
                </option>
              ))}
            </Select>
          </ActionForm>
        ) : null}
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold">{t("crm.timeline")}</h2>
        {can.log ? (
          <>
            <ActionForm action={actions.log} submitLabel={t("crm.log")} inline>
              {hidden}
              <Select name="kind" aria-label={t("crm.kind")} className="w-36">
                {INTERACTION_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {t(`interaction.${k}`)}
                  </option>
                ))}
              </Select>
              <Select name="direction" aria-label={t("crm.direction")} className="w-28">
                {DIRECTIONS.map((d) => (
                  <option key={d} value={d}>
                    {t(`direction.${d}`)}
                  </option>
                ))}
              </Select>
              <Field label={t("crm.summary")} name="summary" required />
              <Field label={t("crm.outcome")} name="outcome" />
              <Field label={t("crm.when")} name="occurredAt" type="datetime-local" />
            </ActionForm>
            <ActionForm action={actions.note} submitLabel={t("crm.addNote")} inline>
              {hidden}
              <textarea
                name="body"
                rows={2}
                aria-label={t("crm.note")}
                required
                className={textarea}
              />
            </ActionForm>
          </>
        ) : null}
        {data.timeline.length === 0 ? (
          <p className={muted}>{t("crm.noTimeline")}</p>
        ) : (
          <ol className={list}>
            {data.timeline.map((e) => (
              <li key={e.id} data-testid="timeline-entry" className="space-y-1 p-2 text-sm">
                <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                  <span className="font-semibold">
                    {e.type === "note"
                      ? t("crm.note")
                      : `${t(`interaction.${e.kind as Kind}`)} · ${t(`direction.${e.direction}`)}`}
                  </span>
                  <span>{formatDateTime(e.at)}</span>
                  <span>{e.by}</span>
                </div>
                <p className="whitespace-pre-wrap">{e.text}</p>
                {e.type === "interaction" && e.outcome ? (
                  <p className="text-muted-foreground">
                    {t("crm.outcome")}: {e.outcome}
                  </p>
                ) : null}
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold">{t("crm.rating")}</h2>
        {data.ratings.count === 0 ? (
          <p className={muted}>{t("crm.noRating")}</p>
        ) : (
          <div data-testid="rating" className="flex flex-wrap gap-4 text-sm">
            {RATING_CRITERIA.map((key) => (
              <span key={key}>
                {t(`rating.${key}`)}:{" "}
                <strong>
                  {formatNumber(Math.round((data.ratings.averages[key] ?? 0) * 10) / 10)}
                </strong>
              </span>
            ))}
            <span className="text-muted-foreground">
              {t("crm.ratingCount", { count: formatNumber(data.ratings.count) })}
            </span>
          </div>
        )}
        {data.ratings.comments.map((c) => (
          <p key={c.id} className="text-sm">
            <span className="text-muted-foreground">{c.by}: </span>
            {c.comment}
          </p>
        ))}
        {can.rate ? (
          <ActionForm
            action={actions.rate}
            submitLabel={t("crm.saveRating")}
            variant="outline"
            inline
            keepValues
          >
            {hidden}
            {RATING_CRITERIA.map((key) => (
              <label key={key} className="flex items-center gap-1 text-sm">
                {t(`rating.${key}`)}
                <Select
                  name={key}
                  defaultValue={data.ratings.mine?.criteria[key] ?? 3}
                  className="w-16"
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {formatNumber(n)}
                    </option>
                  ))}
                </Select>
              </label>
            ))}
            <Field
              label={t("crm.comment")}
              name="comment"
              defaultValue={data.ratings.mine?.comment ?? ""}
            />
          </ActionForm>
        ) : null}
      </section>
    </>
  );
}

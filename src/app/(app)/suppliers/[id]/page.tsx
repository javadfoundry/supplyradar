import Link from "next/link";
import type { ReactNode } from "react";
import { ActionForm } from "@/components/auth/action-form";
import { Field } from "@/components/auth/field";
import { CityPicker } from "@/components/projects/city-picker";
import { Activity } from "@/components/suppliers/activity";
import { buttonVariants } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { formatDate, type MessageKey, t } from "@/i18n";
import { listCities, listProducts } from "@/modules/catalog";
import { getActivity } from "@/modules/interactions";
import { listSources } from "@/modules/leads";
import { listProjectOwners } from "@/modules/projects";
import { listMergeCandidates, type SUPPLIER_TYPES } from "@/modules/suppliers";
import { requireViewer } from "@/platform/auth";
import { can } from "@/platform/authz";
import { CONTACT_KINDS, type ContactKind } from "@/platform/contact";
import { getDatabase } from "@/platform/db";
import {
  addNoteAction,
  createFollowUpAction,
  followUpStatusAction,
  logInteractionAction,
  saveRatingAction,
} from "../../../crm-actions";
import {
  addAddressAction,
  addContactAction,
  addOfferingAction,
  archiveSupplierAction,
  mergeSuppliersAction,
  removeAddressAction,
  removeContactAction,
  removeOfferingAction,
  restoreSupplierAction,
} from "../../../supplier-actions";
import { loadSupplier } from "../load-supplier";

type Action = (state: { error?: string }, data: FormData) => Promise<{ error?: string }>;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Remove({
  action,
  supplierId,
  itemId,
}: {
  action: Action;
  supplierId: string;
  itemId: string;
}) {
  return (
    <ActionForm action={action} submitLabel={t("common.delete")} variant="outline" inline>
      <input type="hidden" name="supplierId" value={supplierId} />
      <input type="hidden" name="itemId" value={itemId} />
    </ActionForm>
  );
}

const list = "divide-y rounded-lg border bg-card";
const row = "flex flex-wrap items-center gap-3 p-2 text-sm";
const muted = "text-sm text-muted-foreground";

export default async function SupplierPage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx } = await requireViewer();
  const { id } = await params;
  const data = await loadSupplier(ctx, id);
  const { supplier } = data;
  const archived = Boolean(supplier.archivedAt);
  const canEdit = can(ctx, "supplier:update") && !archived;
  const database = getDatabase();
  const [cities, catalog] = canEdit
    ? await Promise.all([listCities(database), listProducts(database, ctx)])
    : [[], []];
  const activity = await getActivity(database, ctx, supplier.id);
  const members = await listProjectOwners(database, ctx);
  const sources = await listSources(database, ctx, supplier.id);
  members.sort((a, b) => Number(b.userId === ctx.userId) - Number(a.userId === ctx.userId));
  const mergeable =
    !archived && can(ctx, "supplier:merge")
      ? await listMergeCandidates(database, ctx, supplier.id)
      : [];
  const hidden = <input type="hidden" name="supplierId" value={supplier.id} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-bold">{supplier.name}</h1>
        <span className="rounded bg-muted px-2 py-0.5 text-xs">
          {t(`supplierType.${supplier.type as (typeof SUPPLIER_TYPES)[number]}`)}
        </span>
        <span className="rounded bg-muted px-2 py-0.5 text-xs">
          {t(`supplierStatus.${supplier.status}`)}
        </span>
        <span className="flex-1" />
        {canEdit ? (
          <Link
            href={`/suppliers/${supplier.id}/edit`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            {t("common.edit")}
          </Link>
        ) : null}
        {can(ctx, "supplier:archive") ? (
          <ActionForm
            key={String(archived)}
            action={archived ? restoreSupplierAction : archiveSupplierAction}
            submitLabel={t(archived ? "projects.restore" : "projects.archive")}
            variant="outline"
            inline
          >
            {hidden}
          </ActionForm>
        ) : null}
      </div>
      {supplier.doNotContact ? (
        <p className="rounded-md border border-destructive p-3 text-sm font-semibold text-destructive">
          {t("suppliers.dnc")}: {supplier.doNotContactReason}
        </p>
      ) : null}
      {archived ? <p className={muted}>{t("suppliers.archived")}</p> : null}

      <dl className="grid max-w-2xl grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
        {(
          [
            ["suppliers.legalName", supplier.legalName],
            ["suppliers.assignee", data.assigneeName],
            ["suppliers.categories", data.categories.map((c) => c.name).join("، ")],
            ["suppliers.tags", data.tags.join("، ")],
            ["suppliers.description", supplier.description],
          ] as const
        )
          .filter(([, value]) => value)
          .map(([key, value]) => (
            <div key={key} className="contents">
              <dt className="text-muted-foreground">{t(key).replace(/ \(.*\)$/, "")}</dt>
              <dd className="whitespace-pre-wrap">{value}</dd>
            </div>
          ))}
      </dl>

      <Section title={t("suppliers.contacts")}>
        {data.contacts === null ? (
          <p className={muted}>{t("suppliers.contactsHidden")}</p>
        ) : data.contacts.length === 0 ? (
          <p className={muted}>{t("suppliers.noContacts")}</p>
        ) : (
          <ul className={list}>
            {data.contacts.map((c) => (
              <li key={c.id} data-testid="contact" className={row}>
                <span className="text-muted-foreground">
                  {t(`contactKind.${c.kind as ContactKind}`)}
                </span>
                <span dir="ltr" className="font-medium">
                  {c.valueRaw}
                </span>
                <span>{c.label}</span>
                {c.isPrimary ? (
                  <span className="rounded bg-muted px-1.5 text-xs">{t("suppliers.primary")}</span>
                ) : null}
                {!c.valueNorm && c.kind !== "other" ? (
                  <span className="text-xs text-destructive">{t("suppliers.unverifiedValue")}</span>
                ) : null}
                <span className="flex-1" />
                {canEdit ? (
                  <Remove action={removeContactAction} supplierId={supplier.id} itemId={c.id} />
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {canEdit && data.contacts !== null ? (
          <ActionForm action={addContactAction} submitLabel={t("suppliers.addContact")} inline>
            {hidden}
            <Select name="kind" aria-label={t("suppliers.contactKind")} className="w-32">
              {CONTACT_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(`contactKind.${k}`)}
                </option>
              ))}
            </Select>
            <Field label={t("suppliers.contactValue")} name="value" dir="ltr" required />
            <Field label={t("suppliers.contactLabel")} name="label" />
            <label className="flex items-center gap-1 text-sm">
              <input type="checkbox" name="isPrimary" />
              {t("suppliers.primary")}
            </label>
          </ActionForm>
        ) : null}
      </Section>

      <Section title={t("suppliers.addresses")}>
        {data.addresses.length === 0 ? (
          <p className={muted}>{t("suppliers.noAddresses")}</p>
        ) : (
          <ul className={list}>
            {data.addresses.map((a) => (
              <li key={a.id} data-testid="address" className={row}>
                {a.city ? (
                  <span className="font-medium">
                    {a.city} <span className="text-muted-foreground">({a.province})</span>
                  </span>
                ) : null}
                <span>{a.addressText}</span>
                <span dir="ltr">{a.postalCode}</span>
                <span className="flex-1" />
                {canEdit ? (
                  <Remove action={removeAddressAction} supplierId={supplier.id} itemId={a.id} />
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {canEdit ? (
          <ActionForm
            action={addAddressAction}
            submitLabel={t("suppliers.addAddress")}
            inline
            keepValues
          >
            {hidden}
            <CityPicker cities={cities} emptyLabel={t("suppliers.noCity")} />
            <Field label={t("suppliers.address")} name="addressText" />
            <Field label={t("suppliers.postalCode")} name="postalCode" dir="ltr" />
          </ActionForm>
        ) : null}
      </Section>

      <Section title={t("suppliers.offerings")}>
        {data.offerings.length === 0 ? (
          <p className={muted}>{t("suppliers.noOfferings")}</p>
        ) : (
          <ul className={list}>
            {data.offerings.map((o) => (
              <li key={o.id} data-testid="offering" className={row}>
                <span className="font-medium">{o.text}</span>
                <span className="flex-1 text-muted-foreground">{o.notes}</span>
                {canEdit ? (
                  <Remove action={removeOfferingAction} supplierId={supplier.id} itemId={o.id} />
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {canEdit ? (
          <ActionForm action={addOfferingAction} submitLabel={t("suppliers.addOffering")} inline>
            {hidden}
            <Field label={t("suppliers.offeringText")} name="text" required />
            <label className="flex items-center gap-2 text-sm">
              {t("projects.fromCatalog")}
              <Select name="productId" className="w-48">
                <option value="">{t("projects.freeProduct")}</option>
                {catalog.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </label>
            <Field label={t("projects.notes")} name="notes" />
          </ActionForm>
        ) : null}
      </Section>

      <Activity
        supplierId={supplier.id}
        data={activity}
        userId={ctx.userId}
        members={members}
        can={{
          log: !archived && can(ctx, "interaction:create"),
          followUp: !archived && can(ctx, "follow_up:create"),
          updateAll: can(ctx, "follow_up:update"),
          updateOwn: can(ctx, "follow_up:update", { isOwn: true }),
          rate: !archived && can(ctx, "rating:create"),
        }}
        actions={{
          note: addNoteAction,
          log: logInteractionAction,
          followUp: createFollowUpAction,
          status: followUpStatusAction,
          rate: saveRatingAction,
        }}
      />

      {sources.length > 0 ? (
        <Section title={t("sources.title")}>
          <ul data-testid="sources" className={list}>
            {sources.map((source) => (
              <li key={source.id} className={row}>
                <span>{source.value}</span>
                <span className={muted}>
                  {t(`discovery.connector.${source.sourceKind}` as MessageKey)} ·{" "}
                  {formatDate(source.observedAt)}
                </span>
                {source.sourceUrl ? <bdi dir="ltr">{source.sourceUrl}</bdi> : null}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {mergeable.length > 0 ? (
        <Section title={t("merge.title")}>
          <p className={muted}>{t("merge.help")}</p>
          <ActionForm
            action={mergeSuppliersAction}
            submitLabel={t("merge.run")}
            variant="destructive"
            inline
          >
            <input type="hidden" name="winnerId" value={supplier.id} />
            <Select name="loserId" aria-label={t("merge.pick")} className="w-72">
              {mergeable.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.likely ? `${m.name} — ${t("merge.likely")}` : m.name}
                </option>
              ))}
            </Select>
            <label className="flex items-center gap-1 text-xs text-muted-foreground">
              <input type="checkbox" required />
              {t("team.confirm")}
            </label>
          </ActionForm>
        </Section>
      ) : null}
    </div>
  );
}

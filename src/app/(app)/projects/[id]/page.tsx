import Link from "next/link";
import { ActionForm } from "@/components/auth/action-form";
import { Field } from "@/components/auth/field";
import { ExportLinks } from "@/components/io/export-links";
import { Board } from "@/components/pipeline/board";
import { QuotesTab } from "@/components/pipeline/quotes-tab";
import { CityPicker } from "@/components/projects/city-picker";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Select } from "@/components/ui/select";
import { formatDate, formatNumber, t } from "@/i18n";
import { listCities, listProducts } from "@/modules/catalog";
import { listCampaigns } from "@/modules/discovery";
import { LEAD_STATUSES, leadFilter, listLeads } from "@/modules/leads";
import { getBoard, listAddable } from "@/modules/pipeline";
import type { SUPPLIER_TYPES } from "@/modules/projects";
import { compareQuotes } from "@/modules/quotes";
import { getSettings } from "@/modules/workspace";
import { requireViewer } from "@/platform/auth";
import { can } from "@/platform/authz";
import { getDatabase } from "@/platform/db";
import {
  addQuoteAction,
  addToPipelineAction,
  deleteQuoteAction,
  moveStageAction,
  removeFromPipelineAction,
} from "../../../pipeline-actions";
import {
  addProjectCityAction,
  addProjectProductAction,
  archiveProjectAction,
  removeProjectCityAction,
  removeProjectProductAction,
  restoreProjectAction,
} from "../../../project-actions";
import { loadProject } from "../load-project";

const TABS = [
  "overview",
  "suppliers",
  "campaigns",
  "leads",
  "quotes",
  "activity",
  "report",
] as const;

export default async function ProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { ctx } = await requireViewer();
  const { id } = await params;
  const data = await loadProject(ctx, id);
  const { project } = data;
  const requested = (await searchParams).tab;
  const tab = TABS.find((x) => x === requested) ?? "overview";
  const archived = project.status === "archived";
  const canEdit = can(ctx, "project:update") && !archived;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-bold">{project.title}</h1>
        <span className="rounded bg-muted px-2 py-0.5 text-xs">
          {t(`projectStatus.${project.status}`)}
        </span>
        <span className="flex-1" />
        {canEdit ? (
          <Link
            href={`/projects/${project.id}/edit`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            {t("common.edit")}
          </Link>
        ) : null}
        {can(ctx, "project:archive") ? (
          <ActionForm
            key={project.status}
            action={archived ? restoreProjectAction : archiveProjectAction}
            submitLabel={t(archived ? "projects.restore" : "projects.archive")}
            variant="outline"
            inline
          >
            <input type="hidden" name="projectId" value={project.id} />
          </ActionForm>
        ) : null}
      </div>
      {archived ? <p className="text-sm text-muted-foreground">{t("projects.archived")}</p> : null}

      <nav className="flex flex-wrap gap-1 border-b text-sm">
        {TABS.map((x) => (
          <Link
            key={x}
            href={x === "overview" ? `/projects/${project.id}` : `?tab=${x}`}
            aria-current={x === tab ? "page" : undefined}
            className={
              x === tab ? "border-b-2 border-primary px-3 py-2 font-semibold" : "px-3 py-2"
            }
          >
            {t(`projectTab.${x}`)}
          </Link>
        ))}
      </nav>

      {tab === "overview" ? (
        <Overview data={data} canEdit={canEdit} ctx={ctx} />
      ) : tab === "suppliers" ? (
        <Suppliers projectId={project.id} archived={archived} ctx={ctx} />
      ) : tab === "campaigns" ? (
        <Campaigns projectId={project.id} ctx={ctx} />
      ) : tab === "leads" ? (
        <Leads projectId={project.id} ctx={ctx} />
      ) : tab === "quotes" ? (
        <Quotes data={data} archived={archived} ctx={ctx} />
      ) : (
        <EmptyState title={t(`projectTab.${tab}`)} description={t("projects.tabNotImplemented")} />
      )}
    </div>
  );
}

type ViewerCtx = Awaited<ReturnType<typeof requireViewer>>["ctx"];

async function Campaigns({ projectId, ctx }: { projectId: string; ctx: ViewerCtx }) {
  const all = await listCampaigns(getDatabase(), ctx);
  const mine = all.filter((c) => c.campaign.projectId === projectId);
  return (
    <div className="space-y-2 text-sm">
      <Link href="/discovery" className="text-primary underline">
        {t("discovery.newCampaign")}
      </Link>
      {mine.length === 0 ? <p>{t("discovery.noCampaigns")}</p> : null}
      <ul className="space-y-1">
        {mine.map(({ campaign }) => (
          <li key={campaign.id}>
            <Link href={`/discovery/${campaign.id}`} className="text-primary underline">
              {campaign.name}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

async function Leads({ projectId, ctx }: { projectId: string; ctx: ViewerCtx }) {
  const database = getDatabase();
  const counts = await Promise.all(
    LEAD_STATUSES.map(async (status) => ({
      status,
      total: (await listLeads(database, ctx, leadFilter.parse({ status, projectId }))).total,
    })),
  );
  return (
    <ul data-testid="project-leads" className="space-y-1 text-sm">
      {counts.map(({ status, total }) => (
        <li key={status}>
          <Link
            href={`/leads?status=${status}&projectId=${projectId}`}
            className="text-primary underline"
          >
            {t(`leads.status.${status}`)}
          </Link>
          : {formatNumber(total)}
        </li>
      ))}
    </ul>
  );
}

async function Overview({
  data,
  canEdit,
  ctx,
}: {
  data: Awaited<ReturnType<typeof loadProject>>;
  canEdit: boolean;
  ctx: Awaited<ReturnType<typeof requireViewer>>["ctx"];
}) {
  const { project } = data;
  const { criteria } = project;
  const database = getDatabase();
  const [catalog, allCities] = canEdit
    ? await Promise.all([listProducts(database, ctx), listCities(database)])
    : [[], []];
  const facts: [string, string | null][] = [
    [t("projects.description"), project.description],
    [t("projects.owner"), data.ownerName],
    [
      t("projects.target"),
      project.targetSupplierCount ? formatNumber(project.targetSupplierCount) : null,
    ],
    [t("projects.dueShort"), project.dueAt ? formatDate(project.dueAt) : null],
    [
      t("projects.supplierTypes"),
      criteria.supplierTypes
        .map((s) => t(`supplierType.${s as (typeof SUPPLIER_TYPES)[number]}`))
        .join("، "),
    ],
    [t("projects.ships"), criteria.shipsToOtherCities ? "✓" : null],
    [
      t("projects.maxMinimumOrder"),
      criteria.maxMinimumOrder ? formatNumber(criteria.maxMinimumOrder) : null,
    ],
    [t("projects.notes"), criteria.notes ?? null],
  ];
  return (
    <div className="space-y-6">
      <dl className="grid max-w-2xl grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
        {facts
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="whitespace-pre-wrap">{value}</dd>
            </div>
          ))}
      </dl>

      <section className="space-y-3">
        <h2 className="font-semibold">{t("projects.products")}</h2>
        {data.products.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("projects.noProducts")}</p>
        ) : (
          <ul className="divide-y rounded-lg border bg-card">
            {data.products.map((p) => (
              <li
                key={p.id}
                data-testid="project-product"
                className="flex flex-wrap items-center gap-3 p-2 text-sm"
              >
                <span className="font-medium">{p.name}</span>
                <span>
                  {p.estQuantity ? formatNumber(p.estQuantity) : null} {p.unit}
                </span>
                <span className="flex-1 text-muted-foreground">{p.notes}</span>
                {canEdit ? (
                  <ActionForm
                    action={removeProjectProductAction}
                    submitLabel={t("common.delete")}
                    variant="outline"
                    inline
                  >
                    <input type="hidden" name="projectId" value={project.id} />
                    <input type="hidden" name="itemId" value={p.id} />
                  </ActionForm>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {canEdit ? (
          <ActionForm
            action={addProjectProductAction}
            submitLabel={t("projects.addProduct")}
            inline
          >
            <input type="hidden" name="projectId" value={project.id} />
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
            <Field label={t("projects.productName")} name="name" />
            <Field label={t("catalog.unit")} name="unit" />
            <Field label={t("projects.quantity")} name="estQuantity" inputMode="decimal" />
            <Field label={t("projects.notes")} name="notes" />
          </ActionForm>
        ) : null}
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold">{t("projects.cities")}</h2>
        {data.cities.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("projects.noCities")}</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {data.cities.map((c) => (
              <li
                key={c.code}
                data-testid="project-city"
                className="flex items-center gap-2 rounded-lg border bg-card px-2 py-1 text-sm"
              >
                <span>
                  {c.name} <span className="text-muted-foreground">({c.province})</span>
                </span>
                {canEdit ? (
                  <ActionForm
                    action={removeProjectCityAction}
                    submitLabel={t("common.delete")}
                    variant="outline"
                    inline
                  >
                    <input type="hidden" name="projectId" value={project.id} />
                    <input type="hidden" name="cityCode" value={c.code} />
                  </ActionForm>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {canEdit ? (
          <ActionForm
            action={addProjectCityAction}
            submitLabel={t("projects.addCity")}
            inline
            keepValues
          >
            <input type="hidden" name="projectId" value={project.id} />
            <CityPicker cities={allCities} />
          </ActionForm>
        ) : null}
      </section>
    </div>
  );
}

type Viewer = Awaited<ReturnType<typeof requireViewer>>["ctx"];

async function Suppliers({
  projectId,
  archived,
  ctx,
}: {
  projectId: string;
  archived: boolean;
  ctx: Viewer;
}) {
  const database = getDatabase();
  const canMove = !archived && can(ctx, "pipeline:move");
  const [board, addable] = await Promise.all([
    getBoard(database, ctx, projectId),
    canMove ? listAddable(database, ctx, projectId) : [],
  ]);
  return (
    <div className="space-y-3">
      {canMove && addable.length > 0 ? (
        <ActionForm action={addToPipelineAction} submitLabel={t("pipeline.add")} inline>
          <input type="hidden" name="projectId" value={projectId} />
          <Select name="supplierId" aria-label={t("quotes.supplier")} className="w-64">
            {addable.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </ActionForm>
      ) : null}
      <Board
        stages={board.stages}
        cards={board.cards}
        canMove={canMove}
        move={moveStageAction}
        remove={removeFromPipelineAction}
      />
    </div>
  );
}

async function Quotes({
  data,
  archived,
  ctx,
}: {
  data: Awaited<ReturnType<typeof loadProject>>;
  archived: boolean;
  ctx: Viewer;
}) {
  const database = getDatabase();
  const { id } = data.project;
  const canAdd = !archived && can(ctx, "quote:create");
  const [groups, settings, board, addable] = await Promise.all([
    compareQuotes(database, ctx, id),
    getSettings(database, ctx),
    canAdd ? getBoard(database, ctx, id) : null,
    canAdd ? listAddable(database, ctx, id) : [],
  ]);
  // Suppliers already on the board come first.
  const suppliers = [
    ...(board?.cards.map((c) => ({ id: c.supplierId, name: c.name })) ?? []),
    ...addable,
  ];
  return (
    <div className="space-y-3">
      {can(ctx, "export:run") && groups.length > 0 ? (
        <ExportLinks href={`/api/export/quotes?project=${id}`} />
      ) : null}
      <QuotesTab
        projectId={id}
        groups={groups}
        suppliers={suppliers}
        products={data.products}
        display={settings.currencyDisplay === "rial" ? "rial" : "toman"}
        today={new Date().toISOString().slice(0, 10)}
        canAdd={canAdd}
        canDelete={!archived && can(ctx, "quote:update")}
        actions={{ add: addQuoteAction, remove: deleteQuoteAction }}
      />
    </div>
  );
}

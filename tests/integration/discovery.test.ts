import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import type { PgBoss } from "pg-boss";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditFilter, listAuditEvents } from "@/modules/audit";
import {
  addKeyword,
  approveKeywords,
  CONNECTORS,
  type Connector,
  cancelRun,
  capture,
  generateKeywords,
  getCampaign,
  saveCampaign,
  startRun,
} from "@/modules/discovery";
import { registerDiscoveryHandler } from "@/modules/discovery/handler";
import { runCampaign } from "@/modules/discovery/run";
import { createBoss } from "@/modules/jobs";
import {
  approveLead,
  dismissDuplicate,
  getLead,
  leadFilter,
  listLeads,
  listSources,
  mergeLead,
  rejectLeads,
} from "@/modules/leads";
import { getBoard } from "@/modules/pipeline";
import { createProject } from "@/modules/projects";
import { createSupplier, getSupplier, mergeSuppliers } from "@/modules/suppliers";
import { createWorkspace } from "@/modules/workspace";
import type { Ctx } from "@/platform/context";
import type { Database } from "@/platform/db";
import { Conflict, Forbidden, NotFound } from "@/platform/errors";
import { uuidv7 } from "@/platform/ids";
import { createLogger } from "@/platform/logger";
import { APP_URL, appDatabase, migrateTestDb, ownerPool } from "../helpers/db";

let owner: Pool;
let database: Database;
let boss: PgBoss;

const POSTS = [
  "پخش عمده پارچه البرز\nتهران، بازار\nموبایل 09121000001",
  "تولیدی ملحفه کاوه\nموبایل 09121000002",
  // The first business again, from another page.
  "پخش عمده پارچه البرز\nموبایل ۰۹۱۲۱۰۰۰۰۰۱\nwww.alborz-fabric.ir",
];
/** A searchable source that exists only in tests; `failOn` makes one query fail. */
const fixture: Connector = {
  id: "web-search",
  policy: {
    status: "implemented",
    accessMode: "official_api",
    automationAllowed: true,
    notes: "test",
  },
  capabilities: { search: true, ingestFile: false, manualCapture: false },
  async *search(task) {
    if (task.query === "خطا") throw new Error("rate limited");
    for (const [i, payload] of POSTS.entries()) {
      yield { sourceUrl: `https://example.ir/p/${i}`, contentType: "text/plain", payload };
    }
  },
};

async function setup(): Promise<Ctx> {
  const userId = uuidv7();
  await owner.query('INSERT INTO "user" (id, name, email) VALUES ($1, $2, $3)', [
    userId,
    "کاربر",
    `d-${userId}@example.com`,
  ]);
  const { workspaceId } = await createWorkspace(database, userId, { name: "تیم" });
  return { workspaceId, userId, role: "owner", requestId: randomUUID(), source: "ui" };
}

async function campaign(ctx: Ctx) {
  const project = await createProject(database, ctx, {
    title: "پروژه",
    products: [],
    cityCodes: [],
    criteria: {},
  } as never);
  const { id } = await saveCampaign(database, ctx, {
    projectId: project.id,
    name: "پارچه",
    products: "پارچه: منسوجات\nملحفه",
    supplierTypes: ["wholesaler"],
  });
  return { id, projectId: project.id };
}

const queue = async (ctx: Ctx, query: Record<string, string> = {}) =>
  (await listLeads(database, ctx, leadFilter.parse(query))).rows.map((r) => r.lead);

beforeAll(async () => {
  await migrateTestDb();
  owner = ownerPool();
  database = appDatabase();
  await owner.query("DELETE FROM pgboss.job WHERE name = 'discovery.run'");
  boss = createBoss(APP_URL);
  boss.on("error", () => {});
  await boss.start();
  await registerDiscoveryHandler(
    { boss, database, log: createLogger({ level: "silent" }) },
    { pollingIntervalSeconds: 0.5, connectors: [fixture] },
  );
});
afterAll(async () => {
  await boss.stop({ graceful: true, timeout: 5000 });
  await owner.end();
  await database.close();
});

describe("campaign runs", () => {
  it("generates keywords and runs only what a person approved", async () => {
    const ctx = await setup();
    const { id, projectId } = await campaign(ctx);
    await expect(startRun(database, boss, ctx, id)).rejects.toThrow(Conflict);
    await generateKeywords(database, ctx, id);
    const { terms } = await getCampaign(database, ctx, id);
    expect(terms.map((k) => k.term)).toContain("پخش منسوجات");
    expect(terms.every((k) => !k.approved)).toBe(true);
    await approveKeywords(database, ctx, id, [terms[0]?.id ?? ""]);
    await addKeyword(database, ctx, id, "خطا");

    await startRun(database, boss, ctx, id);
    let data = await getCampaign(database, ctx, id);
    for (let i = 0; i < 100 && ["queued", "running"].includes(data.runs[0]?.status ?? ""); i++) {
      await new Promise((r) => setTimeout(r, 200));
      data = await getCampaign(database, ctx, id);
    }
    // One query failed, the other ran: the run is partial and says so.
    expect(data.runs[0]?.status).toBe("partial");
    expect(data.runs[0]?.stats).toMatchObject({ done: 1, failed: 1, new: 2, attached: 1 });
    expect(data.tasks.map((t) => t.status).sort()).toEqual(["done", "failed"]);

    const found = await queue(ctx, { campaignId: id });
    expect(found).toHaveLength(2);
    expect(found.map((l) => l.name)).toEqual(
      expect.arrayContaining(["پخش عمده پارچه البرز", "تولیدی ملحفه کاوه"]),
    );
    expect(found.every((l) => l.projectId === projectId)).toBe(true);
    const alborz = found.find((l) => l.name.includes("البرز"));
    expect(alborz?.sourceCount).toBe(2);
  });

  it("reports sources without automation as blocked", async () => {
    const ctx = await setup();
    const { id } = await campaign(ctx);
    await addKeyword(database, ctx, id, "پارچه عمده");
    await approveKeywords(
      database,
      ctx,
      id,
      (await getCampaign(database, ctx, id)).terms.map((k) => k.id),
    );
    const runId = uuidv7();
    await owner
      .query("INSERT INTO campaign_runs (id, workspace_id, campaign_id) VALUES ($1, $2, $3)", [
        runId,
        ctx.workspaceId,
        id,
      ])
      .catch(async () => {
        // FORCE RLS applies to the owner too.
        await database.withWorkspace(ctx, async (tx) => {
          const { campaignRuns } = await import("@/db/schema/discovery");
          await tx
            .insert(campaignRuns)
            .values({ id: runId, workspaceId: ctx.workspaceId, campaignId: id });
        });
      });
    await runCampaign({ database, connectors: CONNECTORS }, ctx, runId);
    const data = await getCampaign(database, ctx, id);
    expect(data.runs[0]).toMatchObject({ status: "completed", stats: { blocked: 1 } });
    expect(await queue(ctx)).toEqual([]);
  });

  it("resumes an interrupted run without duplicating leads, and stops when cancelled", async () => {
    const ctx = await setup();
    const { id } = await campaign(ctx);
    for (const term of ["یک", "دو"]) await addKeyword(database, ctx, id, term);
    await approveKeywords(
      database,
      ctx,
      id,
      (await getCampaign(database, ctx, id)).terms.map((k) => k.id),
    );
    const { campaignRuns } = await import("@/db/schema/discovery");
    const newRun = async () => {
      const runId = uuidv7();
      await database.withWorkspace(ctx, (tx) =>
        tx.insert(campaignRuns).values({ id: runId, workspaceId: ctx.workspaceId, campaignId: id }),
      );
      return runId;
    };
    const runId = await newRun();
    // The worker dies while the second query is being read.
    const stop = new AbortController();
    let calls = 0;
    const dying: Connector = {
      ...fixture,
      async *search(task, signal) {
        if (++calls === 2) {
          stop.abort();
          throw new Error("killed");
        }
        yield* fixture.search?.(task, signal) ?? [];
      },
    };
    await expect(
      runCampaign({ database, connectors: [dying], signal: stop.signal }, ctx, runId),
    ).rejects.toThrow();
    await runCampaign({ database, connectors: [fixture] }, ctx, runId);
    const data = await getCampaign(database, ctx, id);
    expect(data.runs[0]).toMatchObject({ status: "completed", stats: { done: 2, new: 2 } });
    expect(await queue(ctx)).toHaveLength(2);

    // A second run of the same campaign finds nothing new.
    const again = await newRun();
    await runCampaign({ database, connectors: [fixture] }, ctx, again);
    expect((await getCampaign(database, ctx, id)).runs[0]?.stats).toMatchObject({ seen: 6 });

    const cancelled = await newRun();
    await cancelRun(database, ctx, cancelled);
    await runCampaign({ database, connectors: [fixture] }, ctx, cancelled);
    expect((await getCampaign(database, ctx, id)).runs[0]?.status).toBe("cancelled");
  });
});

describe("capture, review and promotion", () => {
  const post = "پخش عمده پارچه البرز\nآدرس: تبریز، بازار\nموبایل 09121000001\nپارچه نخی";

  it("promotes a lead with its provenance, once", async () => {
    const ctx = await setup();
    const { projectId } = await campaign(ctx);
    const first = await capture(database, ctx, { text: post, url: "https://t.me/alborz/5" });
    expect(first.outcome).toBe("new");
    expect(
      (await capture(database, ctx, { text: post, url: "https://t.me/alborz/5" })).outcome,
    ).toBe("seen");
    const leadId = first.leadId ?? "";
    const detail = await getLead(database, ctx, leadId);
    expect(detail.city).toBe("تبریز");
    expect(detail.evidence.map((e) => e.evidence.field)).toEqual(
      expect.arrayContaining(["name", "mobile", "address", "city"]),
    );

    const { supplierId } = await approveLead(database, ctx, { leadId, projectId });
    const supplier = await getSupplier(database, ctx, supplierId);
    expect(supplier.contacts?.map((c) => c.valueNorm)).toContain("+989121000001");
    expect(supplier.addresses[0]?.city).toBe("تبریز");
    expect((await getBoard(database, ctx, projectId)).cards).toHaveLength(1);
    const sources = await listSources(database, ctx, supplierId);
    expect(sources.every((s) => s.sourceKind === "manual-capture")).toBe(true);
    expect(sources.map((s) => s.field)).toContain("mobile");
    await expect(approveLead(database, ctx, { leadId })).rejects.toThrow(Conflict);

    // The same business seen again is recognised as a supplier, not offered as a lead.
    const again = await capture(database, ctx, { text: `${post}\nتحویل فوری` });
    expect(again.outcome).toBe("known_supplier");

    // Provenance follows a supplier merge.
    const other = await createSupplier(database, ctx, { name: "دیگری", type: "other" });
    if (other.status !== "created") throw new Error("setup");
    const before = await listSources(database, ctx, supplierId);
    expect(before.length).toBeGreaterThan(sources.length);
    await mergeSuppliers(database, ctx, { winnerId: other.id, loserId: supplierId });
    expect(await listSources(database, ctx, other.id)).toHaveLength(before.length);
  });

  it("refuses to promote onto an existing contact, and merges instead", async () => {
    const ctx = await setup();
    const lead = await capture(database, ctx, { text: "فروشگاه نور\nموبایل 09121000009" });
    // Entered by hand after the lead was found: the check inside the transaction sees it.
    const made = await createSupplier(database, ctx, {
      name: "کاملا متفاوت",
      type: "other",
      mobile: "09121000009",
    });
    if (made.status !== "created") throw new Error("setup");
    await expect(approveLead(database, ctx, { leadId: lead.leadId ?? "" })).rejects.toMatchObject({
      details: { supplierId: made.id },
    });

    const second = await capture(database, ctx, {
      text: "الکتریکی بهمن\nموبایل 09121000009\nwww.bahman.ir",
    });
    expect(second.outcome).toBe("review");
    const { duplicates } = await getLead(database, ctx, second.leadId ?? "");
    const match = duplicates.find((d) => d.otherType === "supplier");
    expect(match?.reasons).toContain("shared_phone_different_name");
    await expect(approveLead(database, ctx, { leadId: second.leadId ?? "" })).rejects.toThrow(
      Conflict,
    );
    await mergeLead(database, ctx, { leadId: second.leadId ?? "", otherId: made.id });
    const supplier = await getSupplier(database, ctx, made.id);
    expect(supplier.contacts?.map((c) => c.kind).sort()).toEqual(["mobile", "website"]);
    expect((await getLead(database, ctx, second.leadId ?? "")).lead.status).toBe("merged");
  });

  it("keeps a rejected business rejected until something new appears", async () => {
    const ctx = await setup();
    const lead = await capture(database, ctx, { text: "خرده فروشی مهر\nموبایل 09121000020" });
    const leadId = lead.leadId ?? "";
    await rejectLeads(database, ctx, { leadIds: [leadId], reason: "retail" });
    expect((await capture(database, ctx, { text: "مهر\nموبایل 09121000020 " })).outcome).toBe(
      "attached",
    );
    expect((await getLead(database, ctx, leadId)).lead.status).toBe("rejected");
    await capture(database, ctx, { text: "مهر\nموبایل 09121000020\nwww.mehr.ir" });
    expect((await getLead(database, ctx, leadId)).lead.status).toBe("needs_review");

    const same = await capture(database, ctx, { text: "فروشگاه نسیم\nتلگرام: @nasim_a" });
    const near = await capture(database, ctx, { text: "فروشگاه نسیم\nتلگرام: @nasim_b" });
    expect(near.outcome).toBe("review");
    await dismissDuplicate(database, ctx, {
      leadId: near.leadId ?? "",
      otherId: same.leadId ?? "",
    });
    expect((await getLead(database, ctx, near.leadId ?? "")).lead.status).toBe("needs_review");

    const { events } = await listAuditEvents(database, ctx, auditFilter.parse({}));
    expect(events.map((e) => e.action)).toEqual(
      expect.arrayContaining(["lead.capture", "lead.reject", "lead.update"]),
    );
  });

  it("keeps other workspaces and roles out, and raw results unchangeable", async () => {
    const [ctx, other] = [await setup(), await setup()];
    const lead = await capture(database, ctx, { text: post });
    const leadId = lead.leadId ?? "";
    expect(await queue(other)).toEqual([]);
    await expect(getLead(database, other, leadId)).rejects.toThrow(NotFound);
    await expect(approveLead(database, other, { leadId })).rejects.toThrow(NotFound);
    for (const role of ["sales", "analyst", "viewer"] as const) {
      await expect(capture(database, { ...ctx, role }, { text: post })).rejects.toThrow(Forbidden);
      await expect(approveLead(database, { ...ctx, role }, { leadId })).rejects.toThrow(Forbidden);
    }
    const viewer = await getLead(database, { ...ctx, role: "viewer" }, leadId);
    expect(viewer.contacts).toBeNull();
    expect(viewer.evidence).toEqual([]);
    await expect(
      database.withWorkspace(ctx, (tx) => tx.execute("UPDATE raw_results SET payload = 'x'")),
    ).rejects.toThrow();
  });
});

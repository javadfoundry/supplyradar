import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import type { PgBoss } from "pg-boss";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rawResults } from "@/db/schema/discovery";
import {
  getSiteSettings,
  listSiteFetches,
  requestSiteFetch,
  saveSiteSettings,
} from "@/modules/discovery";
import { registerSiteHandler } from "@/modules/discovery/handler";
import { createBoss } from "@/modules/jobs";
import { getLead } from "@/modules/leads";
import { createWorkspace } from "@/modules/workspace";
import type { Ctx } from "@/platform/context";
import type { Database } from "@/platform/db";
import { Conflict, Forbidden, ValidationFailed } from "@/platform/errors";
import { uuidv7 } from "@/platform/ids";
import { createLogger } from "@/platform/logger";
import { APP_URL, appDatabase, migrateTestDb, ownerPool } from "../helpers/db";
import { startSite } from "../helpers/site";

let owner: Pool;
let database: Database;
let boss: PgBoss;
let site: Awaited<ReturnType<typeof startSite>>;
const operator = { disabled: [] as string[], deny: ["blocked.test"] };

beforeAll(async () => {
  await migrateTestDb();
  owner = ownerPool();
  database = appDatabase();
  site = await startSite();
  site.reset();
  boss = createBoss(APP_URL, { worker: true });
  await boss.start();
  await registerSiteHandler(
    { boss, database, log: createLogger({ level: "silent" }) },
    { http: site.http, operator, pollingIntervalSeconds: 0.5 },
  );
}, 60_000);

afterAll(async () => {
  await boss.stop({ graceful: true, timeout: 5000 });
  await site.close();
  await database.close();
  await owner.end();
});

async function setup(): Promise<Ctx> {
  const userId = uuidv7();
  await owner.query('INSERT INTO "user" (id, name, email) VALUES ($1, $2, $3)', [
    userId,
    "کاربر",
    `s-${userId}@example.com`,
  ]);
  const { workspaceId } = await createWorkspace(database, userId, { name: "تیم" });
  return { workspaceId, userId, role: "owner", requestId: randomUUID(), source: "ui" };
}

async function finished(ctx: Ctx) {
  for (let i = 0; i < 150; i++) {
    const [latest] = await listSiteFetches(database, ctx);
    if (latest && latest.status !== "queued") return latest;
    await new Promise((done) => setTimeout(done, 200));
  }
  throw new Error("the site read did not finish");
}

const request = (ctx: Ctx, url: string) => requestSiteFetch(database, boss, ctx, { url }, operator);

describe("company website reads", { timeout: 40_000 }, () => {
  it("turns a site into a lead that shows where each value came from", async () => {
    const ctx = await setup();
    await request(ctx, site.url());
    const row = await finished(ctx);
    expect(row).toMatchObject({ status: "done", outcome: "new", pages: 3 });
    const detail = await getLead(database, ctx, row.leadId as string);
    expect(detail.lead).toMatchObject({ name: "تولیدی پارچه سپهر", type: "manufacturer" });
    const contacts = (detail.contacts ?? []).map((c) => c.kind);
    expect(contacts).toEqual(expect.arrayContaining(["mobile", "instagram", "website"]));
    const sources = await database.withWorkspace(ctx, (tx) => tx.select().from(rawResults));
    expect(sources).toMatchObject([{ connectorId: "company-site", sourceUrl: site.url() }]);
  });

  it("records why a site was not read", async () => {
    const ctx = await setup();
    await request(ctx, site.url("/", "internal.test"));
    expect(await finished(ctx)).toMatchObject({ status: "failed", outcome: "address" });
  });

  it("refuses at once what needs no network, and respects both off switches", async () => {
    const ctx = await setup();
    await expect(request(ctx, "https://divar.ir/v/x")).rejects.toThrow(ValidationFailed);
    await expect(request(ctx, "https://blocked.test")).rejects.toThrow(ValidationFailed);

    await saveSiteSettings(database, ctx, { enabled: true, deny: "www.mine.ir، other.ir" });
    expect((await getSiteSettings(database, ctx, operator)).deny).toEqual(["mine.ir", "other.ir"]);
    await expect(request(ctx, "https://shop.mine.ir")).rejects.toThrow(ValidationFailed);

    await saveSiteSettings(database, ctx, { enabled: false, deny: "" });
    await expect(request(ctx, site.url())).rejects.toThrow(Conflict);
    await expect(
      requestSiteFetch(
        database,
        boss,
        await setup(),
        { url: site.url() },
        {
          disabled: ["company-site"],
          deny: [],
        },
      ),
    ).rejects.toThrow(Conflict);
    expect(await listSiteFetches(database, ctx)).toEqual([]);
  });

  it("keeps settings to admins and reads to the workspace", async () => {
    const ctx = await setup();
    await expect(
      saveSiteSettings(database, { ...ctx, role: "researcher" }, { enabled: false, deny: "" }),
    ).rejects.toThrow(Forbidden);
    await expect(request({ ...ctx, role: "viewer" }, site.url())).rejects.toThrow(Forbidden);
    expect(await listSiteFetches(database, await setup())).toEqual([]);
  });
});

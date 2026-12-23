import { randomUUID } from "node:crypto";
import { t } from "../../src/i18n";
import { expect, test } from "./fixtures";

test("campaign → keywords → run; capture → review → supplier; reject", async ({ page }) => {
  await page.goto("/register");
  await page.getByLabel(t("auth.name")).fill("پژوهشگر");
  await page.getByLabel(t("auth.email")).fill(`disc-${randomUUID()}@example.com`);
  await page.getByLabel(t("auth.password")).fill("correct-horse-battery");
  await page.getByRole("button", { name: t("auth.register") }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
  await page.getByLabel(t("workspace.name")).fill("فضای کشف");
  await page.getByRole("button", { name: t("workspace.create") }).click();
  await expect(page).toHaveURL(/\/$/);

  await page.goto("/projects");
  await page.getByRole("link", { name: t("projects.new") }).click();
  await page.getByLabel(t("projects.name")).fill("پارچه");
  await page.getByLabel(t("supplierType.wholesaler")).check();
  await page.getByRole("button", { name: t("projects.create") }).click();
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}/);

  await page.goto("/discovery");
  await page.getByLabel(t("discovery.name")).fill("کمپین پارچه");
  await page.getByLabel(t("discovery.products")).fill("پارچه: منسوجات");
  await page.getByRole("button", { name: t("discovery.create") }).click();
  await expect(page).toHaveURL(/\/discovery\/[0-9a-f-]{36}$/);
  await page.getByRole("button", { name: t("discovery.generate") }).click();
  await page.getByRole("checkbox", { name: "پارچه عمده", exact: true }).check();
  await page.getByRole("button", { name: t("discovery.saveApproval") }).click();
  await page.getByRole("button", { name: t("discovery.run") }).click();
  // No web source exists yet: the run finishes and says its query was blocked.
  await expect(page.getByTestId("run")).toContainText(t("discovery.run.completed"), {
    timeout: 30_000,
  });
  await expect(page.getByTestId("run")).toContainText(t("discovery.stat.blocked"));

  const paste = async (text: string) => {
    await page.goto("/discovery");
    await page.getByLabel(t("discovery.text")).fill(text);
    await page.getByRole("button", { name: t("discovery.submit") }).click();
    await expect(page.getByRole("status")).toContainText(t("discovery.outcome.new"));
  };
  await paste("پخش عمده پارچه البرز\nتبریز\nموبایل ۰۹۱۲۳۰۰۰۰۰۱");
  await page.getByRole("link", { name: t("discovery.open") }).click();
  await expect(page.getByText(t("leads.evidence"))).toBeVisible();
  await page.getByRole("button", { name: t("leads.approve") }).click();
  await expect(page.getByTestId("lead-status")).toContainText(t("leads.status.approved"));
  await page.getByRole("link", { name: t("discovery.open") }).click();
  await expect(page).toHaveURL(/\/suppliers\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId("contact")).toHaveCount(1);
  await expect(page.getByTestId("sources")).toContainText(t("discovery.connector.manual-capture"));

  await paste("خرده فروشی مهر\nموبایل 09123000002");
  await page.goto("/leads");
  await page.getByRole("checkbox", { name: `${t("leads.select")} خرده فروشی مهر` }).check();
  await page.getByRole("button", { name: t("leads.rejectSelected") }).click();
  await expect(page.getByText(t("leads.none"))).toBeVisible();
});

test("website read: platform refused at once, unreachable site reported by the worker", async ({
  page,
}) => {
  await page.goto("/register");
  await page.getByLabel(t("auth.name")).fill("پژوهشگر");
  await page.getByLabel(t("auth.email")).fill(`site-${randomUUID()}@example.com`);
  await page.getByLabel(t("auth.password")).fill("correct-horse-battery");
  await page.getByRole("button", { name: t("auth.register") }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
  await page.getByLabel(t("workspace.name")).fill("فضای سایت");
  await page.getByRole("button", { name: t("workspace.create") }).click();
  await expect(page).toHaveURL(/\/$/);

  await page.goto("/discovery");
  const url = page.getByLabel(t("site.url"));
  await url.fill("https://divar.ir/v/x");
  await page.getByRole("button", { name: t("site.submit") }).click();
  await expect(page.getByText(t("site.reason.platform"))).toBeVisible();

  // `.invalid` never resolves, so no outside network is involved.
  await url.fill("shop.invalid");
  await page.getByRole("button", { name: t("site.submit") }).click();
  const reads = page.getByTestId("site-reads");
  await expect(reads).toContainText("shop.invalid");
  await expect(async () => {
    await page.reload();
    await expect(reads).toContainText(t("site.reason.network"), { timeout: 1000 });
  }).toPass({ timeout: 30_000 });
});

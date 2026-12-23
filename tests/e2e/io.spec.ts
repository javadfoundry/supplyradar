import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { t } from "../../src/i18n";
import { expect, test } from "./fixtures";

test("upload → map → confirm → report → export → workspace zip", async ({ page }) => {
  await page.goto("/register");
  await page.getByLabel(t("auth.name")).fill("کاربر داده");
  await page.getByLabel(t("auth.email")).fill(`io-${randomUUID()}@example.com`);
  await page.getByLabel(t("auth.password")).fill("correct-horse-battery");
  await page.getByRole("button", { name: t("auth.register") }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
  await page.getByLabel(t("workspace.name")).fill("فضای داده");
  await page.getByRole("button", { name: t("workspace.create") }).click();
  await expect(page).toHaveURL(/\/$/);

  await page.goto("/imports");
  await page.getByLabel(t("io.file")).setInputFiles({
    name: "suppliers.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("عنوان شرکت,موبایل,شهر\nپخش البرز,09121234567,تبریز\nپخش دوم,09121234567,"),
  });
  await page.getByRole("button", { name: t("io.upload") }).click();
  await expect(page).toHaveURL(/\/imports\/[0-9a-f-]{36}$/);

  // The worker parses; the unknown header is mapped by hand.
  await expect(page.getByTestId("batch-status")).toContainText(t("io.batch.awaiting_mapping"), {
    timeout: 30_000,
  });
  await page.getByLabel(t("io.field.name"), { exact: true }).selectOption("0");
  await page.getByRole("button", { name: t("io.validate") }).click();
  await expect(page.getByTestId("summary-create")).toHaveText("۱", { timeout: 30_000 });
  await expect(page.getByTestId("duplicate")).toHaveCount(1);
  await page.getByRole("button", { name: t("io.confirm") }).click();
  await expect(page.getByTestId("done-created")).toHaveText("۱", { timeout: 30_000 });

  const save = async (click: () => Promise<void>) => {
    const [download] = await Promise.all([page.waitForEvent("download"), click()]);
    return { name: download.suggestedFilename(), data: await readFile(await download.path()) };
  };
  const report = await save(() => page.getByRole("link", { name: t("io.report") }).click());
  expect(report.data.toString("utf8")).toContain("پخش دوم");

  await page.goto("/suppliers");
  await expect(page.getByTestId("supplier-row")).toContainText("تبریز");
  const csv = await save(() => page.getByRole("link", { name: "CSV" }).click());
  expect(csv.name).toMatch(/^suppliers-.*\.csv$/);
  expect(csv.data.toString("utf8")).toContain("پخش البرز");

  await page.goto("/settings");
  const zip = await save(() =>
    page.getByRole("link", { name: t("io.workspaceExportButton") }).click(),
  );
  expect(zip.data.subarray(0, 2).toString()).toBe("PK");
});

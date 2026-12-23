import { randomUUID } from "node:crypto";
import { t } from "../../src/i18n";
import { expect, test } from "./fixtures";

test("create supplier → duplicate warning → contacts, address, offering → search", async ({
  page,
}) => {
  await page.goto("/register");
  await page.getByLabel(t("auth.name")).fill("کاربر فروش");
  await page.getByLabel(t("auth.email")).fill(`sup-${randomUUID()}@example.com`);
  await page.getByLabel(t("auth.password")).fill("correct-horse-battery");
  await page.getByRole("button", { name: t("auth.register") }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
  await page.getByLabel(t("workspace.name")).fill("فضای تأمین");
  await page.getByRole("button", { name: t("workspace.create") }).click();
  await expect(page).toHaveURL(/\/$/);

  const create = async (name: string, mobile: string) => {
    await page.goto("/suppliers/new");
    await page.getByLabel(t("suppliers.name")).fill(name);
    await page.getByLabel(t("suppliers.mobile")).fill(mobile);
    await page.getByRole("button", { name: t("suppliers.create"), exact: true }).click();
  };
  await create("نساجی کاوه", "09121234567");
  await expect(page).toHaveURL(/\/suppliers\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId("contact")).toHaveCount(1);

  // The same number blocks the create; a similar name only warns.
  await create("چیز دیگر", "۰۹۱۲۱۲۳۴۵۶۷");
  await expect(page.getByText(t("suppliers.duplicates"))).toBeVisible();
  await expect(page.getByRole("button", { name: t("suppliers.createAnyway") })).toHaveCount(0);
  await create("شرکت نساجی کاوه", "");
  await page.getByRole("button", { name: t("suppliers.createAnyway") }).click();
  await expect(page).toHaveURL(/\/suppliers\/[0-9a-f-]{36}$/);

  await page.getByLabel(t("suppliers.contactValue")).fill("09121234567");
  await page.getByRole("button", { name: t("suppliers.addContact") }).click();
  await expect(page.getByText(t("suppliers.contactTaken", { name: "نساجی کاوه" }))).toBeVisible();

  await page.getByLabel(t("suppliers.offeringText")).fill("پارچه مخمل");
  await page.getByRole("button", { name: t("suppliers.addOffering") }).click();
  await expect(page.getByTestId("offering")).toHaveCount(1);
  await page.getByLabel(t("suppliers.address"), { exact: true }).fill("بازار بزرگ");
  await page.getByRole("button", { name: t("suppliers.addAddress") }).click();
  await expect(page.getByTestId("address")).toHaveCount(1);

  await page.getByRole("link", { name: t("common.edit") }).click();
  await page.getByLabel(t("suppliers.dnc"), { exact: true }).check();
  await page.getByLabel(t("suppliers.dncReason")).fill("درخواست خودشان");
  await page.getByRole("button", { name: t("common.save") }).click();
  await expect(page.getByText("درخواست خودشان")).toBeVisible();

  await page.goto("/suppliers");
  await expect(page.getByTestId("supplier-row")).toHaveCount(2);
  await page.getByLabel(t("suppliers.search")).fill("مخمل");
  await page.getByRole("button", { name: t("suppliers.filter") }).click();
  await expect(page.getByTestId("supplier-row")).toHaveCount(1);
  await expect(page.getByTestId("supplier-row")).toContainText(t("suppliers.dnc"));

  // Save this filter, leave it, come back through the saved view.
  await page.getByLabel(t("views.name")).fill("مخملی‌ها");
  await page.getByRole("button", { name: t("views.save") }).click();
  await expect(page.getByTestId("saved-view")).toHaveCount(1);
  await page.goto("/suppliers");
  await expect(page.getByTestId("supplier-row")).toHaveCount(2);
  await page.getByRole("link", { name: "مخملی‌ها" }).click();
  await expect(page.getByTestId("supplier-row")).toHaveCount(1);
  await expect(page.getByLabel(t("suppliers.search"))).toHaveValue("مخمل");

  // Merge the other record into this one.
  await page.getByTestId("supplier-row").getByRole("link").click();
  await page.getByRole("checkbox", { name: t("team.confirm") }).check();
  await page.getByRole("button", { name: t("merge.run") }).click();
  await expect(page.getByTestId("contact")).toHaveCount(1);
  await page.goto("/suppliers");
  await expect(page.getByTestId("supplier-row")).toHaveCount(1);
});

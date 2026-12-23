import { randomUUID } from "node:crypto";
import { t } from "../../src/i18n";
import { expect, test } from "./fixtures";

test("catalog → create project → products and cities → archive", async ({ page }) => {
  await page.goto("/register");
  await page.getByLabel(t("auth.name")).fill("کاربر پروژه");
  await page.getByLabel(t("auth.email")).fill(`prj-${randomUUID()}@example.com`);
  await page.getByLabel(t("auth.password")).fill("correct-horse-battery");
  await page.getByRole("button", { name: t("auth.register") }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
  await page.getByLabel(t("workspace.name")).fill("فضای پروژه");
  await page.getByRole("button", { name: t("workspace.create") }).click();
  await expect(page).toHaveURL(/\/$/);

  await page.getByRole("link", { name: t("nav.catalog") }).click();
  await page.getByLabel(t("catalog.categoryName")).fill("پارچه");
  await page.getByRole("button", { name: t("catalog.addCategory") }).click();
  await expect(page.getByTestId("category")).toHaveCount(1);
  await page.getByLabel(t("catalog.productName")).fill("پارچه نخی");
  await page.getByLabel(t("catalog.unit")).fill("متر");
  await page.getByRole("button", { name: t("catalog.addProduct") }).click();
  await expect(page.getByTestId("product")).toHaveCount(1);

  await page.getByRole("link", { name: t("nav.projects") }).click();
  await page.getByRole("link", { name: t("projects.new") }).click();
  // A rejected submit keeps what was typed.
  await page.getByLabel(t("projects.name")).fill("عمده‌فروشان پارچه");
  await page.getByLabel(t("projects.target")).fill("صفر");
  await page.getByRole("button", { name: t("projects.create") }).click();
  await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toBeVisible();
  await expect(page.getByLabel(t("projects.name"))).toHaveValue("عمده‌فروشان پارچه");
  await page.getByLabel(t("projects.target")).fill("۲۰");
  await page.getByLabel(t("supplierType.wholesaler")).check();
  await page.getByRole("button", { name: t("projects.create") }).click();
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/);

  await page.locator("select[name=productId]").selectOption({ label: "پارچه نخی" });
  await page.getByLabel(t("projects.quantity")).fill("500");
  await page.getByRole("button", { name: t("projects.addProduct") }).click();
  await expect(page.getByTestId("project-product")).toContainText("پارچه نخی");

  await page.getByLabel(t("projects.province")).selectOption("اصفهان");
  await page.getByLabel(t("projects.city"), { exact: true }).selectOption({ label: "کاشان" });
  await page.getByRole("button", { name: t("projects.addCity") }).click();
  await expect(page.getByTestId("project-city")).toContainText("کاشان");

  await page.getByRole("link", { name: t("common.edit") }).click();
  await page.getByLabel(t("projects.status")).selectOption("active");
  await page.getByRole("button", { name: t("common.save") }).click();
  await expect(page.getByText(t("projectStatus.active"), { exact: true })).toBeVisible();
  await expect(page.getByTestId("project-city")).toHaveCount(1);

  await page.getByRole("link", { name: t("projectTab.activity"), exact: true }).click();
  await expect(page.getByText(t("projects.tabNotImplemented"))).toBeVisible();
  await page.getByRole("link", { name: t("projectTab.overview") }).click();

  await page.getByRole("button", { name: t("projects.archive") }).click();
  await expect(page.getByText(t("projects.archived"))).toBeVisible();
  await expect(page.getByRole("button", { name: t("projects.addCity") })).toHaveCount(0);
  await page.getByRole("link", { name: t("nav.projects") }).click();
  await expect(page.getByTestId("project-row")).toHaveCount(0);
});

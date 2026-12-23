import { randomUUID } from "node:crypto";
import { t } from "../../src/i18n";
import { expect, type Page, test } from "./fixtures";

async function newWorkspace(page: Page) {
  await page.goto("/register");
  await page.getByLabel(t("auth.name")).fill("کاربر CRM");
  await page.getByLabel(t("auth.email")).fill(`crm-${randomUUID()}@example.com`);
  await page.getByLabel(t("auth.password")).fill("correct-horse-battery");
  await page.getByRole("button", { name: t("auth.register") }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
  await page.getByLabel(t("workspace.name")).fill("فضای CRM");
  await page.getByRole("button", { name: t("workspace.create") }).click();
  await expect(page).toHaveURL(/\/$/);
}

test("supplier → pipeline (keyboard and mouse, RTL) → call → follow-up → quotes compare", async ({
  page,
}) => {
  await newWorkspace(page);
  for (const name of ["نساجی الف", "پخش بهار"]) {
    await page.goto("/suppliers/new");
    await page.getByLabel(t("suppliers.name")).fill(name);
    await page.getByRole("button", { name: t("suppliers.create"), exact: true }).click();
    await expect(page).toHaveURL(/\/suppliers\/[0-9a-f-]{36}$/);
  }

  // Log a call and a follow-up on the second supplier.
  await page.getByLabel(t("crm.summary")).fill("قیمت خواستیم");
  await page.getByRole("button", { name: t("crm.log") }).click();
  await expect(page.getByTestId("timeline-entry")).toContainText("قیمت خواستیم");
  await page.getByLabel(t("crm.followUpTitle")).fill("پیگیری قیمت");
  await page.getByLabel(t("crm.due")).fill("2020-01-01T10:00");
  await page.getByRole("button", { name: t("crm.addFollowUp") }).click();
  await expect(page.getByTestId("follow-up")).toContainText(t("crm.overdue"));
  await page.getByRole("button", { name: t("crm.saveRating") }).click();
  await expect(page.getByTestId("rating")).toBeVisible();
  await page.goto("/");
  await expect(page.getByTestId("my-follow-up")).toContainText("پیگیری قیمت");

  await page.goto("/projects/new");
  await page.getByLabel(t("projects.name")).fill("خرید پارچه");
  await page.getByRole("button", { name: t("projects.create") }).click();
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/);
  const project = page.url();
  await page.getByLabel(t("projects.productName")).fill("پارچه");
  await page.getByLabel(t("catalog.unit")).fill("متر");
  await page.getByRole("button", { name: t("projects.addProduct") }).click();
  await expect(page.getByTestId("project-product")).toHaveCount(1);

  await page.goto(`${project}?tab=suppliers`);
  await page.getByLabel(t("quotes.supplier")).selectOption({ label: "نساجی الف" });
  await page.getByRole("button", { name: t("pipeline.add") }).click();
  const columns = page.getByTestId("stage");
  const ready = () => expect(page.getByTestId("board")).toHaveAttribute("data-ready", "true");
  const over = async (column: number) => {
    const stage = (await columns.nth(column).getAttribute("aria-label")) ?? "";
    await expect(page.getByRole("status").getByText(t("pipeline.over", { stage }))).toBeAttached();
  };
  await expect(columns.nth(0).getByTestId("card")).toHaveCount(1);
  // Right-to-left: the first stage is the rightmost column.
  const first = await columns.nth(0).boundingBox();
  const second = await columns.nth(1).boundingBox();
  expect(first?.x).toBeGreaterThan(second?.x ?? Number.POSITIVE_INFINITY);

  // Keyboard: the left arrow goes to the next stage.
  const handle = () =>
    page.getByRole("button", { name: t("pipeline.drag", { name: "نساجی الف" }) });
  await ready();
  await handle().focus();
  await page.keyboard.press("Space");
  // The board shows a move before it is saved: reload only after the save has come back.
  const saved = () => page.waitForResponse((r) => r.request().method() === "POST");
  // Wait for each step to be announced before the next key.
  await over(0);
  await page.keyboard.press("ArrowLeft");
  await over(1);
  const byKeyboard = saved();
  await page.keyboard.press("Space");
  await (await byKeyboard).finished();
  await expect(columns.nth(1).getByTestId("card")).toHaveCount(1);
  await page.reload();
  await expect(columns.nth(1).getByTestId("card")).toHaveCount(1);

  // Mouse drag to the third column.
  await ready();
  const from = await handle().boundingBox();
  const to = await columns.nth(2).boundingBox();
  if (!from || !to) throw new Error("not visible");
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + 60, { steps: 12 });
  await over(2);
  const byMouse = saved();
  await page.mouse.up();
  await (await byMouse).finished();
  await expect(columns.nth(2).getByTestId("card")).toHaveCount(1);
  await page.reload();
  await expect(columns.nth(2).getByTestId("card")).toHaveCount(1);

  await page.goto(`${project}?tab=quotes`);
  for (const [supplier, price] of [
    ["نساجی الف", "۱۲۰,۰۰۰"],
    ["پخش بهار", "110000"],
  ] as const) {
    await page.getByLabel(t("quotes.supplier")).selectOption({ label: supplier });
    await page.getByLabel(t("quotes.price")).fill(price);
    await page.getByRole("button", { name: t("quotes.add") }).click();
    await expect(page.getByTestId("quote-row").filter({ hasText: supplier })).toHaveCount(1);
  }
  const rows = page.getByTestId("quote-row");
  await expect(rows.first()).toContainText("پخش بهار");
  await expect(rows.first()).toContainText(t("quotes.best"));
});

import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { t } from "../../src/i18n";

test("register → create workspace → switch → logout → login", async ({ page, context }) => {
  const email = `e2e-${randomUUID()}@example.com`;
  const password = "correct-horse-battery";
  const workspace = page.locator("select[name=workspaceId]");

  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);

  await page.getByRole("link", { name: t("auth.register") }).click();
  await page.getByLabel(t("auth.name")).fill("کاربر آزمایشی");
  await page.getByLabel(t("auth.email")).fill(email);
  await page.getByLabel(t("auth.password")).fill(password);
  await page.getByRole("button", { name: t("auth.register") }).click();

  await expect(page).toHaveURL(/\/onboarding$/);
  await page.getByLabel(t("workspace.name")).fill("فضای اول");
  await page.getByRole("button", { name: t("workspace.create") }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(workspace.locator("option:checked")).toHaveText("فضای اول");

  const workerState = page.getByTestId("worker-state");
  await expect(workerState).toBeVisible();
  // Only the compose stack runs a real worker; a local run sees whatever the test database holds.
  if (process.env.E2E_BASE_URL) await expect(workerState).toHaveText(t("worker.up"));

  const cookie = (await context.cookies()).find((c) => c.name.endsWith("session_token"));
  expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: "Lax" });

  await page.getByRole("link", { name: t("workspace.new") }).click();
  await page.getByLabel(t("workspace.name")).fill("فضای دوم");
  await page.getByRole("button", { name: t("workspace.create") }).click();
  await expect(workspace.locator("option:checked")).toHaveText("فضای دوم");

  await workspace.selectOption({ label: "فضای اول" });
  await page.getByRole("button", { name: t("workspace.switch") }).click();
  await expect(workspace.locator("option:checked")).toHaveText("فضای اول");
  await page.reload();
  await expect(workspace.locator("option:checked")).toHaveText("فضای اول");

  await page.getByRole("button", { name: t("auth.logout") }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);

  await page.getByLabel(t("auth.email")).fill(email);
  await page.getByLabel(t("auth.password")).fill("wrong-password-123");
  await page.getByRole("button", { name: t("auth.login") }).click();
  await expect(page.getByRole("alert").filter({ hasText: t("auth.badCredentials") })).toBeVisible();

  await page.getByLabel(t("auth.email")).fill(email);
  await page.getByLabel(t("auth.password")).fill(password);
  await page.getByRole("button", { name: t("auth.login") }).click();
  await expect(workspace).toBeVisible();
});

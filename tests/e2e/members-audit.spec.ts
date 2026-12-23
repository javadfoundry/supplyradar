import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import { t } from "../../src/i18n";

const PASSWORD = "correct-horse-battery";

async function fillRegistration(page: Page, name: string, email: string) {
  await page.getByLabel(t("auth.name")).fill(name);
  await page.getByLabel(t("auth.email")).fill(email);
  await page.getByLabel(t("auth.password")).fill(PASSWORD);
  await page.getByRole("button", { name: t("auth.register") }).click();
}

test("invite → accept → settings → audit log", async ({ page, browser }) => {
  await page.goto("/register");
  await fillRegistration(page, "مالک آزمایشی", `owner-${randomUUID()}@example.com`);
  await expect(page).toHaveURL(/\/onboarding$/);
  await page.getByLabel(t("workspace.name")).fill("فضای تیمی");
  await page.getByRole("button", { name: t("workspace.create") }).click();
  await expect(page).toHaveURL(/\/$/);

  await page.goto("/settings");
  await page.locator("select[name=role]").last().selectOption("viewer");
  await page.getByRole("button", { name: t("team.invite") }).click();
  const link = await page.getByTestId("invite-link").innerText();
  // The link is built from APP_URL; follow its path on the server under test.
  const path = new URL(link).pathname;

  const guest = await browser.newContext();
  const member = await guest.newPage();
  await member.goto(path);
  await member.getByRole("link", { name: t("auth.register") }).click();
  await fillRegistration(member, "عضو آزمایشی", `member-${randomUUID()}@example.com`);
  await expect(member).toHaveURL(new RegExp(`${path}$`));
  await member.getByRole("button", { name: t("invite.accept") }).click();
  await expect(member.locator("select[name=workspaceId] option:checked")).toHaveText("فضای تیمی");

  // A viewer gets neither the team controls nor the audit log.
  await member.goto("/settings");
  await expect(member.getByText(t("settings.ownerOnly"))).toBeVisible();
  await expect(member.getByRole("button", { name: t("team.invite") })).toHaveCount(0);
  await expect(member.getByRole("link", { name: t("audit.title") })).toHaveCount(0);
  expect((await member.goto("/audit"))?.status()).toBe(404);

  // The link works once.
  await member.goto(path);
  await expect(member.getByText(t("invite.invalid"))).toBeVisible();

  await page.reload();
  await expect(page.getByTestId("member")).toHaveCount(2);
  await page.getByLabel(t("settings.retention")).fill("90");
  await page.getByRole("button", { name: t("settings.save") }).click();
  await expect(page.getByRole("status")).toHaveText(t("settings.saved"));
  await expect(page.getByLabel(t("settings.retention"))).toHaveValue("90");

  await page.goto("/audit");
  const rows = page.getByTestId("audit-row");
  for (const action of [
    "workspace.create",
    "member.invite",
    "member.join",
    "workspace.settings_update",
  ] as const) {
    await expect(rows.filter({ hasText: t(`audit.action.${action}`) })).toHaveCount(1);
  }
  await page.locator("select[name=action]").selectOption("member.join");
  await page.getByRole("button", { name: t("audit.filter") }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("عضو آزمایشی");

  await guest.close();
});

import { randomInt } from "node:crypto";
import { test as base, expect } from "@playwright/test";

/**
 * Sign-up is limited per client address. Each test gets its own, so the suite does not exhaust
 * one bucket (the limit itself is covered by the unit and integration tests).
 */
export const test = base.extend({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright requires a destructured first argument.
  extraHTTPHeaders: async ({}, use) => {
    await use({ "x-forwarded-for": `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}` });
  },
});
export type { Page } from "@playwright/test";
export { expect };

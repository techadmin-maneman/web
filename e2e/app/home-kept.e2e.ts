// Which Home the phone keeps, in the browser with the real service worker (apps/app/sw/sw.ts): an answer asked for
// before the client signed out, or before what they just did, comes late and is not kept over it. Every order of answers,
// presses and openings is tried in test/dom/app-home-drawn.test.ts, on a phone's cache made for the test.

import type { BrowserContext, Page } from "@playwright/test";
import { PORTS } from "../../scripts/lib/local-stack.ts";
import { expect, test } from "../support.ts";
import { loggedIn } from "./profile-fixtures.ts";
import * as appCopy from "../../apps/app/src/content.ts";

test.use({ serviceWorkers: "allow" });

const HOME = "/api/me";

/** Whether the client is measured, as the Home kept on the phone has it; null with none kept. */
function keptMeasured(page: Page): Promise<boolean | null> {
  return page.evaluate(async (path) => {
    const kept = await caches.match(path);
    return kept === undefined ? null : ((await kept.json()) as { usage_measured: boolean }).usage_measured;
  }, HOME);
}

/** Has the service worker take the page, and keep its Home. */
async function keepHome(page: Page): Promise<void> {
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.reload();
  // Drawn, so the app hears the connection come back; the Home kept before the page was loaded again says nothing of it.
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect.poll(() => keptMeasured(page)).toBe(true);
}

/**
 * Home read again, as when the connection comes back, and answered by the API as it is now, with the answer held on its
 * way to the phone. The reads after it go through.
 */
async function lateHome(page: Page, context: BrowserContext): Promise<{ readonly arrives: () => Promise<void> }> {
  let letGo = (): void => undefined;
  const released = new Promise<void>((resolve) => {
    letGo = resolve;
  });
  let isAnswered = false;
  // The context's route reaches the service worker's own requests. Only the browser resolves app.localhost, so Home is
  // fetched from the app's server by its address.
  await context.route(
    `**${HOME}`,
    async (route) => {
      const response = await route.fetch({
        url: `http://127.0.0.1:${String(PORTS.app)}${HOME}`,
        headers: { ...route.request().headers(), host: `app.localhost:${String(PORTS.app)}` },
      });
      expect(response.status()).toBe(200);
      isAnswered = true;
      await released;
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  const asked = context.waitForEvent("request", (request) => {
    return request.serviceWorker() !== null && new URL(request.url()).pathname === HOME;
  });
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  const late = await asked;
  await expect.poll(() => isAnswered).toBe(true);
  return {
    arrives: async () => {
      letGo();
      await (await late.response())?.finished();
    },
  };
}

test("signed out with Home on its way, the app opens with no signal on the login", async ({ page, context }) => {
  await loggedIn(page);
  await keepHome(page);
  const late = await lateHome(page, context);

  await page.getByRole("button", { name: appCopy.profile.logout }).click();
  const login = page.getByRole("heading", { level: 1, name: appCopy.login.mobile.title });
  await expect(login).toBeVisible();
  await late.arrives();

  await context.setOffline(true);
  await page.goto("/");
  await expect(login).toBeVisible();
  expect(await keptMeasured(page)).toBeNull();
});

test("measurement turned off with Home on its way stays off on the phone, opened with no signal", async ({
  page,
  context,
}) => {
  await loggedIn(page, "privacy");
  await keepHome(page);
  const late = await lateHome(page, context);

  const measured = page.getByRole("switch", { name: appCopy.profile.usage.name });
  await measured.click();
  await expect(measured).toHaveAttribute("aria-checked", "false");
  await expect.poll(() => keptMeasured(page)).toBe(false);
  await late.arrives();

  await context.setOffline(true);
  await page.goto("/");
  await expect(page.getByRole("status").filter({ hasText: appCopy.states.offline })).toBeVisible();
  await expect(page.getByRole("heading", { name: appCopy.home.consultation.label })).toBeVisible();
  expect(await keptMeasured(page)).toBe(false);
});

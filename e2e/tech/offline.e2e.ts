// The service worker (apps/tech/sw/sw.ts): a technician in a basement closes
// the app, reopens it, and still sees the day and the queue.
//
// The other technician tests block service workers, because one would answer
// the requests page.route() means to fake. This file lets it run, and fakes the
// API on the browser context instead, because a worker's own calls reach
// browserContext.route() and not page.route().

import type { Page, Route } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { JOB_ID, ME } from "./fixtures.ts";
import { fakeTech } from "./fake-tech.ts";
import { expectKitMends } from "./wrong-part.ts";
import * as techCopy from "../../apps/tech/src/content.ts";

test.use({ serviceWorkers: "allow" });

/** The caches the service worker holds, by name, with the paths in each. */
const cachedPaths = (page: Page) =>
  page.evaluate(async () => {
    const kept: Record<string, string[]> = {};
    for (const name of await window.caches.keys()) {
      const cache = await window.caches.open(name);
      kept[name] = (await cache.keys()).map((request) => {
        const url = new URL(request.url);
        return url.pathname + url.search;
      });
    }
    return kept;
  });

/** Waits for the worker to be installed and in charge of the page. */
async function installed(page: Page): Promise<void> {
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, undefined, { timeout: 30_000 });
}

test("opens with no connection at all, from the shell and the day the phone kept", async ({ page, context }) => {
  const fake = await fakeTech(page, false, context);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible();

  // The worker installs on the first load and takes charge on the next one.
  await installed(page);
  await page.reload();
  await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible();

  const held = await cachedPaths(page);
  const shell = Object.entries(held).find(([name]) => name.startsWith("mm-tech-shell-"));
  expect(shell?.[1]).toContain("/");
  expect(shell?.[1]?.some((path) => path.startsWith("/assets/"))).toBe(true);
  // Fonts the app never draws with are not the phone's to keep (packages/web-kit/pwa.ts).
  expect(shell?.[1]?.filter((path) => /latin-ext|rupee/.test(path))).toEqual([]);
  // The day is the phone's own store's to keep; the worker holds the shell alone.
  expect(Object.keys(held).filter((name) => !name.startsWith("mm-tech-shell-"))).toEqual([]);

  // The basement: no signal, and the app closed and reopened.
  fake.online = false;
  await context.setOffline(true);
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible();
  await expect(page.getByText(techCopy.noSignal.line)).toBeVisible();

  expect(await axeViolations(page)).toEqual([]);
});

test("opens on a signal that never answers, from the shell and what the phone holds, without waiting on it", async ({
  page,
  context,
}) => {
  await fakeTech(page, false, context);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible();
  await installed(page);
  await page.reload();
  await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible();

  // "Lie-fi": the phone has a network, and nothing on it ever answers.
  await context.route("**/*", () => new Promise<void>(() => undefined));
  await page.goto("/", { timeout: 5_000 });

  await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(techCopy.noSignal.line)).toBeVisible();
});

// What shows nothing without signal is not the phone's to keep (docs/decisions/0284-the-first-screen-and-the-precache.md).
test("keeps no kit, which says there is no signal and comes once there is; the sign-in opens without any", async ({
  page,
  context,
}) => {
  const fake = await fakeTech(page, false, context);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible();
  await installed(page);
  const shell = Object.values(await cachedPaths(page)).flat();
  expect(shell.filter((path) => path.includes("/KitPart-"))).toEqual([]);

  // The browser's own copy is as good as the network, so it is refused here with the signal.
  const refuse = (route: Route) => route.abort("internetdisconnected");
  await context.route("**/assets/KitPart-*", refuse);
  fake.online = false;
  await context.setOffline(true);
  let opened = 0;
  page.on("framenavigated", () => {
    opened += 1;
  });
  await page.goto("/kit");
  // The app loads itself again, once, for the part it could not fetch (packages/web-kit/load-or-reload.ts): opened over
  // that, the next page is interrupted by it.
  await expect.poll(() => opened).toBe(2);
  await expect(page.getByRole("heading", { level: 1, name: techCopy.kit.title })).toBeVisible();
  await expect(page.getByRole("alert")).toBeVisible();

  fake.online = true;
  await context.unroute("**/assets/KitPart-*", refuse);
  await context.setOffline(false);
  await page.goto("/kit");
  await expect(page.getByRole("heading", { name: techCopy.kit.held.title })).toBeVisible();

  // Signed out, and every file but the phone's own gone: the sign-in is in the first script, which the phone keeps.
  fake.signedIn = false;
  await context.route("**/assets/**", refuse);
  await page.goto("/");
  await expect(page.getByRole("textbox", { name: techCopy.signIn.mobileLabel })).toBeVisible();
});

test("mends by itself a part the browser keeps the wrong answer of", async ({ page }) => {
  await expectKitMends(page);
});

// A release takes the last build's files off the network, and the app's page answers for them.
test("a phone on the last build goes on to the new one for a kit the release took away", async ({ page, context }) => {
  await fakeTech(page, false, context);
  // The last build's file is gone until the page has loaded again, on the new one.
  let isNew = false;
  await context.route("**/assets/KitPart-*", (route) =>
    isNew ? route.fallback() : route.fulfill({ contentType: "text/html", body: "<!doctype html>" }),
  );
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible();
  await installed(page);
  // The next release: a worker at another address for the same scope, which installs and waits as a new build does.
  await page.evaluate(async () => {
    const next = await navigator.serviceWorker.register("/sw.js?next-build");
    await new Promise<void>((resolve) => {
      const waits = setInterval(() => {
        if (next.waiting === null) return;
        clearInterval(waits);
        resolve();
      }, 50);
    });
  });
  let opened = 0;
  page.on("framenavigated", () => {
    opened += 1;
    isNew = opened > 1;
  });
  await page.goto("/kit");
  await expect(page.getByRole("heading", { name: techCopy.kit.held.title })).toBeVisible({ timeout: 15_000 });
  expect(opened).toBe(2);
  // Not merely loaded again, which would open the last build from the phone (packages/web-kit/load-or-reload.ts).
  expect(await page.evaluate(() => sessionStorage.getItem("mm-reloaded-for-code"))).toBeNull();
});

test("caches no API answer: no day, no card, nobody signed in, no photograph", async ({ page, context }) => {
  await fakeTech(page, false, context);
  await page.goto(`/jobs/${JOB_ID}`);
  await expect(page.getByRole("heading", { level: 1, name: "Rohit M." })).toBeVisible();
  await installed(page);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Rohit M." })).toBeVisible();

  const everything = Object.values(await cachedPaths(page)).flat();
  expect(everything.filter((path) => path.startsWith("/api/"))).toEqual([]);
});

test("an SOS that did not go is said over the sign-in with no connection at all", async ({ page, context }) => {
  const fake = await fakeTech(page, false, context);
  fake.signedIn = false;
  await page.goto("/");
  await expect(page.getByRole("textbox", { name: techCopy.signIn.mobileLabel })).toBeVisible();
  await installed(page);
  await page.evaluate(
    (mark) => {
      localStorage.setItem("mm-tech-unsent-sos", JSON.stringify(mark));
    },
    { at: new Date().toISOString(), job_id: JOB_ID, technician_id: ME.id, place: null, read: false },
  );
  fake.online = false;
  await context.setOffline(true);
  await page.goto("/");
  const sheet = page.getByRole("dialog", { name: techCopy.safety.title });
  await expect(sheet.getByRole("alert").filter({ hasText: techCopy.safety.failed })).toBeVisible();
  await expect(sheet.getByRole("link")).toHaveCount(2);
});

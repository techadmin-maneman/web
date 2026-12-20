// The technician app on a WebKit engine: technicians use any phone, iPhones
// among them.
//
// **This is not Safari on iOS, and nothing here proves what an iPhone does.**
// Playwright's WebKit is the same rendering and JavaScript engine behind a
// different browser: no Intelligent Tracking Prevention, no seven-day cap on
// script-writable storage, no Home Screen Web App, and its own answer to
// `navigator.storage.persist()`. What these tests prove is that the app's code
// paths run on the engine an iPhone uses and that nothing here is Chromium-only.
// What only a real iPhone can settle is the iPhone pass in
// docs/tech-field-test.md.
//
// The rest of the technician suite runs on Chromium (playwright.config.ts): a
// second engine over every screen would double the run for little, and the
// camera's fake device is Chromium's alone.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devices, type Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { JOB_ID, ONE_VISIT_CHECKLIST } from "./fixtures.ts";
import { fakeTech } from "./fake-tech.ts";
import { heldOnPhone, keepPhotographs, pageScrolls, queuedOnPhone } from "./on-phone.ts";
import * as techCopy from "../../apps/tech/src/content.ts";
import { ANGLES } from "../../apps/tech/src/lib/sets.ts";
import { startedThrough, stepAction } from "./steps-fixtures.ts";
import { signOut } from "./tabs.ts";

/** A 401 with no session: what an installed iOS app's own cookie jar produces on its first call. */
const noSession = { status: 401, json: { error: { code: "session_required", request_id: "test" } } };

/** Apple's own flag for a web app opened from the home screen, which older iPhones have and nothing else does. */
async function fromTheHomeScreen(page: Parameters<typeof fakeTech>[0]): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "standalone", { value: true, configurable: true });
  });
}

test("serves the manifest that makes a home-screen copy a standalone app", async ({ page }) => {
  await page.goto("/");

  // `display: standalone` is what separates an installed app from a bookmark
  // that opens in Safari, and only the installed one keeps its store.
  // The body is read as text and parsed here, not by the browser: an app served
  // without a manifest answers 404 with a page, and asking the engine to parse
  // that reports the parse it could not do and never the file that is missing.
  const served = await page.evaluate(async () => {
    const answer = await fetch("/manifest.webmanifest");
    return { status: answer.status, body: await answer.text() };
  });
  expect(served.status, "no manifest is served").toBe(200);
  expect(JSON.parse(served.body)).toMatchObject({ display: "standalone", start_url: "/", scope: "/" });
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);
});

// Safari puts the caret where the tap fell, after every event of it: a 5 typed before the 0 read 50, and was sent.
test("takes a grey typed in place of the 0 it opens with, wherever the box is tapped", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.type = "consultation";
  startedThrough(fake, "before_photos", "checklist", "consumables");
  await page.goto(`/jobs/${JOB_ID}/profile`);
  await page.getByRole("radio", { name: techCopy.profile.stages.IV, exact: true }).click();
  await stepAction(page).click();
  const grey = page.getByRole("textbox", { name: techCopy.profile.sections.grey });
  for (const x of [8, 300]) {
    await expect(grey).toHaveValue("0");
    await grey.click({ position: { x, y: 28 } });
    await page.keyboard.type("5");
    await expect(grey).toHaveValue("5");
    await grey.fill("20");
    await grey.press("Home");
    await grey.press("Delete");
    await page.keyboard.type("3");
    await expect(grey).toHaveValue("30");
    await grey.fill("");
  }
});

test("opens the route from Navigate, which the geo: link it replaced never did", async ({ page, context }) => {
  await fakeTech(page);
  // Nothing leaves the machine: the map is answered with a blank page.
  await context.route("https://www.google.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<title>map</title>" }),
  );
  await page.goto(`/jobs/${JOB_ID}`);

  const opening = context.waitForEvent("page");
  await page.getByRole("link", { name: techCopy.job.navigate }).click();
  const map = await opening;
  expect(map.url()).toBe("https://www.google.com/maps/dir/?api=1&destination=28.39%2C77.07");

  // And the app is still there behind it, which is what the technician comes back to.
  await expect(page.getByRole("link", { name: techCopy.job.navigate })).toBeVisible();
});

test("tells a technician why the app on their home screen is signed out", async ({ page }) => {
  await fromTheHomeScreen(page);
  await page.route("**/api/tech/me", (route) => route.fulfill(noSession));
  await page.goto("/");

  await expect(page.getByRole("heading", { level: 1, name: techCopy.signIn.title })).toBeVisible();
  await expect(page.getByText(/Sign in here once, then use the home-screen app/)).toBeVisible();
});

test("draws its screens without one refusal from its own security policy", async ({ page }) => {
  const refused: string[] = [];
  page.on("console", (message) => {
    if (/Content Security Policy|Refused to/i.test(message.text())) refused.push(message.text());
  });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      console.error(`Refused to load: ${event.violatedDirective} ${event.blockedURI}`);
    });
  });
  await fakeTech(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible();
  await page.goto(`/jobs/${JOB_ID}`);
  await expect(page.getByRole("link", { name: techCopy.job.navigate })).toBeVisible();
  await page.goto(`/jobs/${JOB_ID}/checklist`);
  await expect(page.getByRole("heading", { level: 1, name: techCopy.steps.titles.checklist })).toBeVisible();
  await page.goto("/waiting");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  // The sign-in, as a phone whose session ended sees it.
  await page.route("**/api/tech/me", (route) => route.fulfill(noSession));
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: techCopy.signIn.title })).toBeVisible();

  expect(refused).toEqual([]);
});

test("keeps a long checklist’s action at the foot of the screen, with its head in view", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.type = "first_fit";
  fake.oneVisit = true;
  fake.checklist = ONE_VISIT_CHECKLIST;
  const halfAnHourAgo = new Date(Date.now() - 30 * 60_000).toISOString();
  fake.progress = {
    ...fake.progress,
    checked_in_at: halfAnHourAgo,
    started_at: halfAnHourAgo,
    steps_done: ["before_photos"],
  };
  await page.goto(`/jobs/${JOB_ID}/checklist`);

  await expect(page.getByRole("heading", { level: 1, name: techCopy.oneVisit.checklist })).toBeInViewport({
    ratio: 1,
  });
  await expect(page.locator("main > div").last().getByRole("button")).toBeInViewport({ ratio: 1 });
  expect(await pageScrolls(page)).toBe(false);
});

test("opens on an engine that offers no StorageManager at all", async ({ page }) => {
  // Older WebKit has none, and a browser that cannot be asked has made no promise either.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "storage", { value: undefined, configurable: true });
  });
  await fakeTech(page);
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible();
});

test("wipes everything the phone holds when the technician signs out", async ({ page }) => {
  await fakeTech(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible();

  // What the engine held before, or the wipe below is a check on nothing.
  const before = await page.evaluate(() => indexedDB.databases().then((each) => each.map((one) => one.name)));
  expect(before).toContain("mm-tech");

  await signOut(page);
  await expect(page.getByRole("heading", { level: 1, name: techCopy.signIn.title })).toBeVisible();
  const after = await page.evaluate(() => indexedDB.databases().then((each) => each.map((one) => one.name)));
  expect(after).not.toContain("mm-tech");
});

/**
 * The app opened again with a set of photographs to send, in a browser whose profile is on disk, as a phone's is:
 * WebKit's private one keeps no file in IndexedDB, and only a browser opened again loses those of a record every time.
 */
const withPhotographs = test.extend({
  context: async ({ playwright, baseURL }, use) => {
    const profile = await mkdtemp(join(tmpdir(), "mm-tech-ios-"));
    const open = () =>
      playwright.webkit.launchPersistentContext(profile, {
        ...devices["iPhone 15"],
        baseURL,
        serviceWorkers: "block",
        reducedMotion: "reduce",
      });
    const taking = await open();
    const page = await taking.newPage();
    await fakeTech(page);
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible();
    await keepPhotographs(page, "before");
    await queuedOnPhone(page, [
      { id: "0198b1c2-5d3e-7a4f-8b6c-7d8e9f0a1b2c", kind: "before_photos", route: "photos", body: { phase: "before" } },
    ]);
    await taking.close();
    const context = await open();
    await use(context);
    await context.close();
    // Windows holds the profile's files a moment after the browser has gone.
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  },
});

/** Reads each file the app sends before it goes, as the network does: a faked answer never would. */
async function readsWhatItSends(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const send = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      if (init?.body instanceof Blob) await init.body.arrayBuffer();
      return send(input, init);
    };
  });
}

// WebKit loses the files of a photograph's record kept a second time, and the app then read each as no signal.
withPhotographs("sends every photograph of a set and its thumbnail, and the set after them", async ({ page }) => {
  const fake = await fakeTech(page);
  const halfAnHourAgo = new Date(Date.now() - 30 * 60_000).toISOString();
  fake.progress = { ...fake.progress, checked_in_at: halfAnHourAgo, started_at: halfAnHourAgo };
  await readsWhatItSends(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible();
  await expect.poll(() => heldOnPhone(page), { timeout: 15_000 }).toMatchObject({ outbox: 0, frames: 0 });
  expect(fake.photos).toEqual(ANGLES.map((angle) => `before-${angle}`));
  expect(fake.thumbnails).toEqual(fake.photos);
  expect(fake.writes.map((write) => write.path)).toEqual([`/api/tech/jobs/${JOB_ID}/photos`]);
});

// WebKit keeps a table its whole width where Chromium narrows it, and Sunday was cut off.
test("keeps a whole week of the leave calendar on the screen with the text at 130%", async ({ page }) => {
  await fakeTech(page);
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/leave");
  // The app's policy refuses a style tag; the property set from script is drawn as zoom draws larger text.
  await page.evaluate(() => {
    document.documentElement.style.setProperty("zoom", "1.3");
  });
  await page.locator("[data-period] button").click();
  const week = page.getByRole("dialog").getByRole("columnheader");
  await expect(week.first()).toBeInViewport({ ratio: 1 });
  await expect(week.last()).toBeInViewport({ ratio: 1 });
});

// A phone whose own store stops, as an iPhone's can after a sleep (apps/tech/src/store/db.ts): the visit goes on from
// the API's card, the app says nothing is being saved and claims nothing is, and loading it again mends it.

import type { Page } from "@playwright/test";
import {
  broken,
  capture,
  closeOut,
  me,
  notHome,
  profile,
  queue,
  session,
  signIn,
  steps,
  today,
  unsaved,
  visit,
} from "../../apps/tech/src/content.ts";
import { axeViolations } from "../a11y.ts";
import { expect, test } from "../support.ts";
import { JOB_ID, ROHITS_PIECE, ROHITS_PROFILE } from "./fixtures.ts";
import { fakeTech, type Fake } from "./fake-tech.ts";
import { atTheDoor, keepPhotographsThatWillNotGoUp, silence } from "./on-phone.ts";
import { startedThrough, stepAction, writesTo } from "./steps-fixtures.ts";

/** From here until the page is loaded again, the store refuses every ask. */
function refuse(): void {
  const refused = () => {
    throw new DOMException("the store is gone", "UnknownError");
  };
  const asks = { get: refused, getAll: refused, getKey: refused };
  Object.assign(IDBObjectStore.prototype, asks, { put: refused, add: refused, delete: refused });
  Object.assign(IDBIndex.prototype, asks);
}

/** Holds the phone's whole store for a moment, as a slow phone does: every ask waits its turn behind this one. */
async function holdTheStore(page: Page, ms: number): Promise<void> {
  await page.evaluate(
    (held) =>
      new Promise<void>((resolve) => {
        const request = indexedDB.open("mm-tech");
        request.onsuccess = () => {
          const db = request.result;
          const transaction = db.transaction([...db.objectStoreNames], "readwrite");
          const until = Date.now() + held;
          const again = () => {
            resolve();
            if (Date.now() < until) transaction.objectStore("device").count().onsuccess = again;
            else db.close();
          };
          again();
        };
      }),
    ms,
  );
}

const unsavedLine = (page: Page) => page.getByRole("alert").filter({ hasText: unsaved.line });

async function onThePlan(page: Page): Promise<Fake> {
  const fake = await fakeTech(page);
  fake.type = "consultation";
  fake.profile = ROHITS_PROFILE;
  startedThrough(fake, "before_photos", "checklist");
  await page.goto(`/jobs/${JOB_ID}/plan`);
  await expect(stepAction(page).last()).toBeVisible();
  return fake;
}

test("opens the next step all the same, its head whole, and says the phone is not saving", async ({ page }) => {
  const fake = await onThePlan(page);
  await page.evaluate(silence);
  await stepAction(page).last().click();
  // The store's own time runs out first: three seconds, then two.
  await expect(page.getByRole("heading", { level: 1, name: steps.titles.profile })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(visit.step(3, 4))).toBeVisible();
  const said = unsavedLine(page);
  await expect(said).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);

  // Nothing is sent that the phone could not keep, and what they chose stays on the screen.
  await stepAction(page).click();
  await page.getByRole("radio", { name: profile.colours["2"], exact: true }).click();
  await stepAction(page).click();
  await page.waitForTimeout(3_000);
  await expect(page.getByRole("radio", { name: profile.colours["2"], exact: true })).toBeChecked();
  await expect(said).toBeVisible();
  expect(writesTo(fake, "profile")).toEqual([]);

  await said.getByRole("button", { name: broken.reload }).click();
  await expect(said).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: steps.titles.profile })).toBeVisible();
  await stepAction(page).click();
  await stepAction(page).click();
  await expect.poll(() => writesTo(fake, "profile").length).toBe(1);
});

/** Another of the app's screens, opened without loading the app again. */
async function openWithin(page: Page, path: string): Promise<void> {
  await page.evaluate((to) => {
    window.history.pushState(null, "", to);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, path);
}

test("opens Today on the day's jobs, and no screen says all is synced, uploaded or saved", async ({ page }) => {
  const fake = await onThePlan(page);
  await page.evaluate(silence);
  await openWithin(page, "/");
  await expect(page.getByRole("heading", { level: 1, name: today.jobs(3) })).toBeVisible();
  await expect(unsavedLine(page)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(today.sync.synced, { exact: true })).toHaveCount(0);

  await openWithin(page, "/waiting");
  await expect(page.getByText(broken.message, { exact: true })).toBeVisible();
  await expect(page.getByText(queue.nothing, { exact: true })).toHaveCount(0);
  await expect(page.getByText(queue.noneWaiting, { exact: true })).toHaveCount(0);
  // Loading the app again is the one way on, and the line above says it.
  await expect(page.getByRole("main").getByRole("button", { name: queue.retry })).toHaveCount(0);

  await openWithin(page, "/me");
  await expect(page.getByRole("link", { name: me.pending })).toHaveText(me.pending);
  await page.getByRole("button", { name: me.signOut }).click();
  const leaving = page.getByRole("dialog", { name: me.sheet.title });
  await expect(leaving).toContainText(me.sheet.unknown);
  await expect(leaving).not.toContainText(me.sheet.uploaded);
  await leaving.getByRole("button", { name: me.sheet.cancel }).click();

  startedThrough(fake);
  await openWithin(page, `/jobs/${JOB_ID}/before-photos`);
  await expect(page.getByRole("button", { name: capture.take })).toBeVisible();
  await expect(page.getByText(capture.saved, { exact: true })).toHaveCount(0);
});

test("says so above the sign-in, where it cannot tell who they are without signal", async ({ page }) => {
  await onThePlan(page);
  await page.addInitScript(silence);
  await page.route("**/api/**", (route) => route.abort());
  await page.reload();
  await expect(unsavedLine(page)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("heading", { level: 1, name: signIn.title })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
});

test("says it of a store that refuses, as of one that does not answer, and of no signal says that alone", async ({
  page,
  context,
}) => {
  const fake = await onThePlan(page);
  await page.evaluate(refuse);
  await openWithin(page, "/");
  await expect(unsavedLine(page)).toBeVisible();

  fake.online = false;
  await context.setOffline(true);
  for (const path of ["/", "/me", `/jobs/${JOB_ID}/before-photos`]) {
    await openWithin(page, path);
    await expect(page.getByText(today.offline.title, { exact: true }).first()).toBeVisible();
    await expect(page.getByText(today.offline.bar, { exact: true })).toHaveCount(0);
  }
  expect(await axeViolations(page)).toEqual([]);
});

test("still shows the visits ops sent back, and says how much signing out would lose", async ({ page }) => {
  const fake = await onThePlan(page);
  fake.sentBack = [{ kind: "checklist", reason: "Tick the scalp check.", sent_at: new Date().toISOString() }];
  await keepPhotographsThatWillNotGoUp(page, "before");
  await page.goto("/me");
  await expect(page.getByRole("link", { name: me.pending })).toContainText("1");

  await page.evaluate(silence);
  await openWithin(page, "/");
  await expect(unsavedLine(page)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(today.toFix(1))).toBeVisible();
  await openWithin(page, "/me");
  await page.getByRole("button", { name: me.signOut }).click();
  await expect(page.getByRole("dialog", { name: me.sheet.title })).toContainText(me.sheet.lost(1));
});

test("says a way to finish the work was not kept, and leaves it unchosen", async ({ page, context }) => {
  const fake = await onThePlan(page);
  startedThrough(fake, "before_photos", "checklist", "consumables", "after_photos", "outcome");
  fake.progress = { ...fake.progress, outcome: "partial" };
  await page.goto(`/jobs/${JOB_ID}/done`);
  const finish = page.getByRole("region", { name: closeOut.finish.title });
  const call = finish.getByRole("button", { name: closeOut.finish.asks.ops_call });
  await expect(call).toBeEnabled();

  await page.evaluate(silence);
  fake.online = false;
  await context.setOffline(true);
  await call.click();
  // Not chosen twice while the phone is asked.
  await expect(call).toBeDisabled();
  await expect(finish.getByRole("status")).toHaveText(closeOut.finish.failed, { timeout: 15_000 });
  await expect(call).toHaveAttribute("aria-pressed", "false");
});

test("says a label was not checked, and not that it was saved", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.type = "replacement";
  fake.pieces = [ROHITS_PIECE];
  startedThrough(fake, "before_photos");
  await page.goto(`/jobs/${JOB_ID}/piece`);
  await page.getByRole("button", { name: steps.piece.typeCode }).click();
  await page.evaluate(silence);
  fake.online = false;
  await page.getByRole("textbox", { name: steps.piece.typedLabel }).fill("MM-STD-7193-C");
  await stepAction(page).click();
  await expect(page.getByText(steps.piece.offlineUnsaved, { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(steps.piece.offline, { exact: true })).toHaveCount(0);
});

test("asks for the photograph of the door again where the phone did not keep it", async ({ page }) => {
  await fakeTech(page);
  await atTheDoor(page);
  await page.goto(`/jobs/${JOB_ID}`);
  await page.getByRole("button", { name: notHome.arrived.action }).click();
  await page.getByRole("button", { name: notHome.door.take, exact: true }).click();
  const shutter = page.getByRole("button", { name: notHome.camera.shutter });
  await expect(shutter).toBeEnabled({ timeout: 10_000 });

  await page.evaluate(silence);
  await shutter.click();
  await expect(shutter).toBeDisabled();
  await expect(page.getByText(notHome.camera.missed, { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(shutter).toBeEnabled();
  // The camera covers the app's own line, so it says why as well, with the way on.
  const camera = page.getByRole("dialog", { name: notHome.camera.title });
  await expect(camera.getByText(unsaved.line)).toBeVisible();
  await expect(camera.getByRole("button", { name: broken.reload })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
});

test("a step's action and the camera's say they are working while a slow phone keeps the tap", async ({ page }) => {
  const fake = await onThePlan(page);
  await page.goto(`/jobs/${JOB_ID}/profile`);
  await stepAction(page).click();
  await expect(page.getByRole("radio", { name: profile.colours["2"], exact: true })).toBeVisible();
  await holdTheStore(page, 2_000);
  await stepAction(page).click();
  await expect(stepAction(page)).toHaveAttribute("aria-busy", "true");
  await expect.poll(() => writesTo(fake, "profile").length).toBe(1);

  startedThrough(fake);
  await page.goto(`/jobs/${JOB_ID}/before-photos`);
  const shutter = page.getByRole("button", { name: capture.take });
  await expect(shutter).toBeEnabled({ timeout: 10_000 });
  await holdTheStore(page, 2_000);
  await shutter.click();
  await expect(shutter).toBeDisabled();
  await expect(page.getByRole("button", { name: capture.retake })).toBeEnabled({ timeout: 10_000 });
});

test("says it is signing out until the phone is cleared", async ({ page }) => {
  await fakeTech(page);
  await page.goto("/me");
  await page.evaluate(() => {
    IDBFactory.prototype.deleteDatabase = () => new EventTarget() as unknown as IDBOpenDBRequest;
  });
  await page.getByRole("button", { name: me.signOut, exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: me.signOut, exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: session.signingOut })).toBeVisible();
  await expect(page.getByRole("button")).toHaveCount(0);
  expect(await axeViolations(page)).toEqual([]);
  await expect(page.getByRole("heading", { level: 1, name: signIn.title })).toBeVisible({ timeout: 15_000 });
});

// An SOS that did not reach ops, is slow to, or went with its sheet closed (docs/decisions/0248-safety.md): said over whatever screen or panel the
// technician is on by then, after the app was closed, over the sign-in, and hours later, with when it was tried; and
// there to hold again at any time. One whose answer was lost is never said not to have gone where the API holds it.

import type { Page, Request, Route } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { JOB_ID, SECOND_JOB_ID, secondCard, todayInIndia } from "./fixtures.ts";
import { fakeTech, type Fake } from "./fake-tech.ts";
import { atTheDoor } from "./on-phone.ts";
import { startedThrough } from "./steps-fixtures.ts";
import { tab } from "./tabs.ts";
import { closeUnsent } from "./unsent-sos.ts";
import * as techCopy from "../../apps/tech/src/content.ts";

const { safety } = techCopy;

const sheet = (page: Page) => page.getByRole("dialog", { name: safety.title });
const failed = (page: Page) => sheet(page).getByRole("alert").filter({ hasText: safety.failed });

async function hold(page: Page): Promise<void> {
  await page.getByRole("button", { name: new RegExp(`^${safety.sos}`) }).hover();
  await page.mouse.down();
  await page.waitForTimeout(3400);
  await page.mouse.up();
}

/** A visit's step, its shield in the head. */
async function onAStep(page: Page): Promise<Fake> {
  const fake = await fakeTech(page);
  await atTheDoor(page);
  startedThrough(fake, "before_photos");
  await page.goto(`/jobs/${JOB_ID}/checklist`);
  return fake;
}

/** At the door, checked in, its shield in the head. */
async function onTheDoor(page: Page): Promise<Fake> {
  const fake = await fakeTech(page);
  await atTheDoor(page);
  await page.goto(`/jobs/${JOB_ID}`);
  await page.getByRole("button", { name: techCopy.notHome.arrived.action }).click();
  await expect(page.getByRole("heading", { level: 1, name: techCopy.notHome.door.title })).toBeVisible();
  return fake;
}

/**
 * An SOS held on a visit's step, or where `open` leaves them, and its sheet closed: no answer comes until `answer`, which says whether it went, was
 * lost, or was lost with the API holding it.
 */
async function raisedAndLeft(
  page: Page,
  open = onAStep,
): Promise<{ fake: Fake; answer: (how: "goes" | "lost" | "kept") => void }> {
  const fake = await open(page);
  await page.getByRole("button", { name: safety.open }).click();
  const { promise, resolve } = Promise.withResolvers<"goes" | "lost" | "kept">();
  await page.route("**/api/tech/sos", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    const how = await promise;
    if (how === "goes") return route.fallback();
    if (how === "kept") {
      fake.sos = { id: "5e000000-0000-4000-8000-000000000001", sent_at: new Date().toISOString(), safe: false };
    }
    return route.abort("internetdisconnected");
  });
  await hold(page);
  await expect(page.getByRole("status").filter({ hasText: safety.sending })).toBeVisible();
  await closeUnsent(page);
  return { fake, answer: resolve };
}

const closeSheet = (page: Page) =>
  sheet(page).getByRole("button", { name: safety.close, exact: true }).click({ timeout: 500 });

/** Its cross pressed until it counts, whatever stays open beneath. */
async function closeOver(page: Page): Promise<void> {
  await expect(async () => {
    if (await sheet(page).isVisible()) await closeSheet(page);
    await expect(sheet(page)).toHaveCount(0, { timeout: 300 });
  }).toPass();
}

/** Back to Today by the screens' own way back, the app never read again. */
async function toToday(page: Page): Promise<void> {
  const today = page.getByRole("heading", { name: "3 jobs today" });
  await expect(async () => {
    // Slow to go, it says so meanwhile.
    if (await sheet(page).isVisible()) await closeSheet(page);
    if (!(await today.isVisible()))
      await page.getByRole("button", { name: techCopy.steps.back }).click({ timeout: 500 });
    await expect(today).toBeVisible({ timeout: 500 });
  }).toPass();
  await expect(page.getByRole("button", { name: safety.open })).toHaveCount(0);
}

test("is said on Today, where there is no shield; closed, it is not said again", async ({ page }) => {
  const { answer } = await raisedAndLeft(page);
  await toToday(page);
  answer("lost");
  await expect(failed(page)).toContainText(/Not sent, \d{1,2}:\d{2}\s[ap]m/);
  await expect(sheet(page).getByRole("link", { name: safety.call112 })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);

  await closeUnsent(page);
  await page.reload();
  await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

for (const over of ["today", "kit"] as const) {
  test(`stays on ${over} through a tap outside, a drag, Escape and Back, and goes by its cross`, async ({ page }) => {
    const { answer } = await raisedAndLeft(page);
    await toToday(page);
    if (over === "kit") {
      await tab(page, techCopy.tabs.kit).click();
      await expect(page).toHaveURL(/\/kit$/);
    }
    const at = page.url();
    answer("lost");
    await expect(failed(page)).toBeVisible();
    const box = await sheet(page).boundingBox();
    if (box === null) throw new Error("No sheet");

    await page.mouse.click(box.x + box.width / 2, box.y / 2);
    await expect(failed(page)).toBeVisible();

    await page.mouse.move(box.x + box.width / 2, box.y + 10);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height, { steps: 8 });
    await page.mouse.up();
    await expect(failed(page)).toBeVisible();
    await expect.poll(async () => (await sheet(page).boundingBox())?.y).toBe(box.y);

    // The second Escape a browser would close it on, whatever the page says.
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(failed(page)).toBeVisible();

    await page.goBack();
    await page.goBack();
    await expect(failed(page)).toBeVisible();
    expect(page.url()).toBe(at);

    await closeUnsent(page);
    expect(page.url()).toBe(at);
  });
}

for (const over of ["today", "kit"] as const) {
  test(`is said on ${over} to have gone, its sheet closed before it did`, async ({ page }) => {
    const { fake, answer } = await raisedAndLeft(page);
    await toToday(page);
    if (over === "kit") {
      await expect(async () => {
        if (await sheet(page).isVisible()) await closeSheet(page);
        await tab(page, techCopy.tabs.kit).click({ timeout: 500 });
      }).toPass();
      await expect(page).toHaveURL(/\/kit$/);
    }
    answer("goes");
    await expect(sheet(page).getByRole("status")).toContainText(/SOS sent \d{1,2}:\d{2}\s[ap]m/);
    await expect(sheet(page)).toContainText(safety.sentBody);
    expect(await axeViolations(page)).toEqual([]);
    await closeUnsent(page);
    expect(fake.sos?.safe).toBe(false);
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
}

for (const how of ["lost", "goes"] as const) {
  test(`comes over the door's camera, which takes its photograph as it closes, where it ${how}`, async ({ page }) => {
    const { answer } = await raisedAndLeft(page, onTheDoor);
    const { door, camera } = techCopy.notHome;
    await page.getByRole("button", { name: door.take, exact: true }).click();
    const title = page.getByRole("heading", { level: 2, name: camera.title });
    await expect(title).toBeVisible();
    answer(how);
    const said = how === "lost" ? failed(page) : sheet(page).getByRole("status");
    await expect(said).toContainText(how === "lost" ? safety.failed : /SOS sent \d{1,2}:\d{2}\s[ap]m/);
    await expect(title).toBeAttached();
    await closeOver(page);
    await expect(title).toBeVisible();
    const shutter = page.getByRole("button", { name: techCopy.onePhoto.shutter });
    await expect(shutter).toBeEnabled({ timeout: 10_000 });
    await expect(async () => {
      if (await shutter.isVisible()) await shutter.click({ timeout: 500 });
      await expect(page.getByText(/^Taken \d{1,2}:\d{2}\s[ap]m$/)).toBeVisible({ timeout: 1000 });
    }).toPass();
  });
}

test("is said over a sheet that is open, which stays as it was", async ({ page }) => {
  const { answer } = await raisedAndLeft(page);
  await toToday(page);
  const beneath = page.getByRole("dialog", { name: techCopy.me.language });
  // It says once that it is slow; out of the way, another sheet is opened. A press may land as its time runs out, so
  // what counts is the sheet, and one that is open is not asked for again.
  await expect(async () => {
    if (await sheet(page).isVisible()) await closeSheet(page);
    if (!page.url().endsWith("/me")) await tab(page, techCopy.tabs.me).click({ timeout: 500 });
    if (!(await beneath.isVisible()))
      await page.getByRole("button", { name: new RegExp(`^${techCopy.me.language}`) }).click({ timeout: 500 });
    await expect(beneath).toBeVisible({ timeout: 500 });
  }).toPass();
  answer("lost");
  await expect(failed(page)).toBeVisible();
  // On top: what a finger in the middle of the sheet meets is the SOS.
  await expect(sheet(page).getByRole("button", { name: new RegExp(`^${safety.sos}`) })).toBeInViewport();
  await sheet(page)
    .getByRole("button", { name: new RegExp(`^${safety.sos}`) })
    .click({ trial: true });

  await closeOver(page);
  await expect(beneath.getByRole("radio").first()).toBeVisible();
  // A phone's Back closes that sheet and stays on the screen, as before.
  await page.goBack();
  await expect(beneath).toHaveCount(0);
  await expect(page).toHaveURL(/\/me$/);
});

/** The day read again, as the app does when it comes back to the front, until its answer has been drawn. */
async function readAgain(page: Page): Promise<void> {
  // A second read is begun only once the first has been taken in, so the first is on the page if it is to be.
  for (let nth = 0; nth < 2; nth += 1) {
    const read = page.waitForResponse((one) => one.url().includes(`/api/tech/jobs?date=${todayInIndia()}`));
    await page.evaluate(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await read;
  }
}

test("Today stands still beneath it, whatever the day read again says, and is the newest as it closes", async ({
  page,
}) => {
  const { fake, answer } = await raisedAndLeft(page);
  await toToday(page);
  answer("lost");
  await expect(failed(page)).toBeVisible();
  const today = page.locator("main");
  const before = await today.innerText();
  const stood = await sheet(page).boundingBox();
  fake.progress = { ...fake.progress, outcome: "done" };
  await readAgain(page);
  expect(await today.innerText()).toBe(before);
  expect(await sheet(page).boundingBox()).toEqual(stood);
  expect(await sheet(page).evaluate((dialog) => dialog.contains(document.activeElement))).toBe(true);
  await closeUnsent(page);
  await expect(page.getByRole("heading", { level: 1, name: "2 jobs left" })).toBeVisible();
});

/** Today's sheet of words to send, open on Vikram, whose visit is next, and the SOS lost over it. */
async function overWords(page: Page) {
  const { fake, answer } = await raisedAndLeft(page);
  const second = secondCard(todayInIndia());
  await page.route(`**/api/tech/jobs/${SECOND_JOB_ID}`, (route) => route.fulfill({ status: 200, json: second }));
  await toToday(page);
  // Rohit's visit closed, Vikram's is next, and their client may be told.
  fake.progress = { ...fake.progress, outcome: "done" };
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  const words = page.getByRole("dialog", { name: techCopy.job.tell.title("Vikram") });
  await expect(async () => {
    if (await sheet(page).isVisible()) await closeSheet(page);
    if (!(await words.isVisible()))
      await page.getByRole("button", { name: techCopy.today.message("Vikram") }).click({ timeout: 500 });
    await expect(words).toBeVisible({ timeout: 500 });
  }).toPass();
  answer("lost");
  await expect(failed(page)).toBeVisible();
  return words;
}

async function closeSos(page: Page): Promise<void> {
  await expect(async () => {
    if (await sheet(page).isVisible()) await closeSheet(page);
    await expect(sheet(page)).toHaveCount(0, { timeout: 300 });
  }).toPass();
}

test("comes over Today's sheet of words to send, which keeps its client and is there as it closes", async ({
  page,
}) => {
  const { tell, changed } = techCopy.job;
  const words = await overWords(page);
  await closeSos(page);
  await expect(words.getByRole("button", { name: tell.onTheWay(20) })).toBeEnabled();
  await expect(words.getByText(changed.title)).toHaveCount(0);
  // The phone's Back closes that sheet alone, then.
  await page.goBack();
  await expect(words).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "2 jobs left" })).toBeVisible();
});

const UNAVAILABLE = { status: 503, json: { error: { code: "unavailable", request_id: "test" } } };

for (const [how, ends, fails] of [
  ["has no signal", "requestfailed", (route: Route) => route.abort("internetdisconnected")],
  ["fails", "requestfinished", (route: Route) => route.fulfill(UNAVAILABLE)],
] as const)
  test(`a visit given away beneath it is said to have changed as it closes, though the last read ${how}`, async ({
    page,
  }) => {
    const { tell, changed } = techCopy.job;
    const words = await overWords(page);
    const path = `/api/tech/jobs?date=${todayInIndia()}`;
    const day = await page.evaluate(async (from) => {
      const answer = await fetch(from);
      return (await answer.json()) as { jobs: { id: string }[] };
    }, path);
    const jobs = day.jobs.filter((job) => job.id !== SECOND_JOB_ID);
    await page.route(`**${path}`, (route) => route.fulfill({ status: 200, json: { ...day, jobs } }));
    await readAgain(page);
    await expect(words.getByText(changed.title)).toHaveCount(0);

    await page.route(`**${path}`, fails);
    const read = (request: Request) => request.url().endsWith(path);
    const isRead = ends === "requestfailed" ? page.waitForEvent(ends, read) : page.waitForEvent(ends, read);
    await page.evaluate(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await isRead;
    await page.evaluate(() => new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn))));
    await closeSos(page);
    await expect(words.getByText(changed.title)).toBeVisible();
    await expect(words.getByRole("button", { name: tell.onTheWay(20) })).toBeDisabled();
  });

test("slow to go, its sheet closed, says on Today that it is on its way still, with both calls", async ({ page }) => {
  const { fake, answer } = await raisedAndLeft(page);
  await toToday(page);
  await expect(sheet(page).getByRole("status").filter({ hasText: safety.sending })).toBeVisible();
  await expect(sheet(page).getByRole("link")).toHaveCount(2);
  expect(await axeViolations(page)).toEqual([]);
  // Held again meanwhile, another goes at once.
  const second = page.waitForRequest((one) => one.url().endsWith("/api/tech/sos") && one.method() === "POST");
  await hold(page);
  await second;
  expect(fake.sos).toBeNull();
  answer("lost");
  await expect(failed(page)).toBeVisible();
});

test("is said over the sign-in, the app closed since and the session ended, until its cross", async ({ page }) => {
  const { fake } = await raisedAndLeft(page);
  await page.goto("about:blank");
  fake.signedIn = false;
  await page.goto("/");
  await expect(failed(page)).toContainText(/Not sent, \d{1,2}:\d{2}\s[ap]m/);
  await expect(sheet(page).getByRole("link")).toHaveCount(2);
  await expect(sheet(page).getByRole("button", { name: new RegExp(`^${safety.sos}`) })).toHaveCount(0);
  expect(await axeViolations(page)).toEqual([]);
  await closeUnsent(page);
  await page.reload();
  await expect(page.getByRole("textbox", { name: techCopy.signIn.mobileLabel })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("is said on Kit, and goes at the second try in the same sheet", async ({ page }) => {
  const { fake, answer } = await raisedAndLeft(page);
  await toToday(page);
  await tab(page, techCopy.tabs.kit).click();
  await expect(page).toHaveURL(/\/kit$/);
  answer("lost");
  await expect(failed(page)).toBeVisible();

  await page.unroute("**/api/tech/sos");
  await hold(page);
  await expect(sheet(page)).toContainText(safety.sentBody);
  await expect(failed(page)).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(1);
  // For the visit it was first raised on.
  expect(fake.writes.find((write) => write.path === "/api/tech/sos")?.body).toMatchObject({ job_id: JOB_ID });
});

test("is said as the app opens again hours later, closed while it went, with when it was tried", async ({ page }) => {
  await page.clock.install({ time: new Date(`${todayInIndia()}T04:05:00.000Z`) });
  await raisedAndLeft(page);
  await page.goto("about:blank");
  await page.clock.fastForward(3 * 60 * 60_000);
  await page.goto("/kit");
  await expect(failed(page)).toContainText(/Not sent, 9:3\d\sam/);
});

test("is said to have gone where its answer was lost and the API holds it", async ({ page }) => {
  const { answer } = await raisedAndLeft(page);
  await toToday(page);
  answer("kept");
  await expect(sheet(page)).toContainText(safety.sentBody);
  await expect(failed(page)).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.goto(`/jobs/${JOB_ID}/checklist`);
  await page.getByRole("button", { name: safety.open }).click();
  await expect(sheet(page)).toContainText(safety.sentBody);
});

// The offline outbox: what the technician does in a basement is held on the
// phone and replayed in order when the signal returns, and a job that FSM
// changed underneath says what changed rather than a generic error.

import type { Page } from "@playwright/test";
import { LOCAL_LOGIN_CODE } from "../../scripts/lib/local-stack.ts";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { card, JOB_ID, ONE_VISIT_CHECKLIST, SECOND_JOB_ID, todayInIndia } from "./fixtures.ts";
import { fakeTech, type Fake } from "./fake-tech.ts";
import { atTheDoor, heldOnPhone, keepPhotographs, keepPhotographsThatWillNotGoUp, keptOnPhone } from "./on-phone.ts";
import * as techCopy from "../../apps/tech/src/content.ts";
import { askToSignOut, openPending } from "./tabs.ts";
import { ago, holding, shots, startedThrough, stepAction, throughTheTasks, writesTo } from "./steps-fixtures.ts";

/**
 * Opens the day, checks in at the door, then takes the signal away. The app
 * stays open throughout, as it does on a technician's phone walking into a
 * basement; that it also reopens with no connection is e2e/tech/offline.e2e.ts.
 */
async function intoTheBasement(page: Page, context: { setOffline: (offline: boolean) => Promise<void> }, fake: Fake) {
  await atTheDoor(page);
  await page.goto(`/jobs/${JOB_ID}`);
  await page.getByRole("button", { name: techCopy.notHome.arrived.action }).click();
  await expect(page.getByRole("button", { name: techCopy.job.start })).toBeVisible();
  // The check-in was made with signal: it has left the phone before the signal goes. Start job shows as soon as
  // the phone records the check-in, which can be before its write lands, and a run under load then held two.
  await expect.poll(async () => (await heldOnPhone(page)).outbox).toBe(0);

  fake.online = false;
  await context.setOffline(true);
}

test("holds a step taken with no signal, and replays it when the signal returns", async ({ page, context }) => {
  const fake = await fakeTech(page);
  await intoTheBasement(page, context, fake);
  const already = fake.writes.length;

  // No signal, and the job starts anyway.
  await page.getByRole("button", { name: techCopy.job.start }).click();
  await expect(page.getByText(techCopy.capture.before)).toBeVisible();

  expect(await heldOnPhone(page)).toMatchObject({ outbox: 1 });
  expect(fake.writes.length).toBe(already);

  // Back on the road.
  fake.online = true;
  await context.setOffline(false);
  await expect.poll(() => fake.writes.length, { timeout: 15_000 }).toBe(already + 1);

  const write = fake.writes.at(-1);
  expect(write?.path).toBe(`/api/tech/jobs/${JOB_ID}/start`);
  // The client-generated event ID the backend makes each write idempotent on.
  expect(write?.eventId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  await expect.poll(async () => (await heldOnPhone(page)).outbox).toBe(0);
});

/** Takes the five angles of the set the capture screen is on, from the first still to take, and finishes it. */
async function photograph(page: Page, from = 1): Promise<void> {
  const capture = page.getByRole("button", { name: techCopy.capture.take });
  await expect(capture).toBeEnabled();
  for (let angle = from; angle <= 5; angle += 1) {
    await capture.click();
    await expect(page.getByText(shots(angle), { exact: true })).toBeVisible();
  }
  await page.getByRole("button", { name: techCopy.capture.finish }).click();
}

/** A service visit worked from Start job to the outcome, as the technician does it. */
async function workTheJob(page: Page): Promise<void> {
  await page.getByRole("button", { name: techCopy.job.start }).click();
  await photograph(page);
  await expect(page.getByRole("heading", { level: 1, name: techCopy.steps.titles.checklist })).toBeVisible();
  await throughTheTasks(page);
  await stepAction(page).click();
  await expect(page.getByRole("heading", { level: 1, name: techCopy.steps.titles.consumables })).toBeVisible();
  await page.getByRole("button", { name: "One more tape strips" }).click();
  await stepAction(page).click();
  await expect(page.getByRole("heading", { level: 1, name: techCopy.capture.after })).toBeVisible();
  await photograph(page);
  await expect(page.getByRole("heading", { level: 1, name: techCopy.steps.titles.outcome })).toBeVisible();
  await page.getByRole("radio", { name: techCopy.steps.outcome.done, exact: true }).click();
  await stepAction(page).click();
}

// A whole job worked with no signal, from Start job to the outcome, reaches the API in the order it was
// done once the signal returns, each write once, with the photographs behind it.
test("replays a whole job worked with no signal, in the order it was done, once the signal returns", async ({
  page,
  context,
}) => {
  const fake = await fakeTech(page);
  await intoTheBasement(page, context, fake);
  await workTheJob(page);

  // All of it is on the phone, and none of it has reached the API but the check-in made before the basement.
  const sentBefore = fake.writes.map((write) => write.path);
  expect(sentBefore).toEqual([`/api/tech/jobs/${JOB_ID}/checkin`]);
  // The outcome is queued as the screen moves on, so the count is waited for, not read the instant Next is tapped.
  await expect.poll(() => heldOnPhone(page)).toMatchObject({ outbox: 6, frames: 10 });

  fake.online = true;
  await context.setOffline(false);
  await expect.poll(async () => (await heldOnPhone(page)).outbox, { timeout: 30_000 }).toBe(0);

  const sent = fake.writes.map((write) => write.path.replace(`/api/tech/jobs/${JOB_ID}`, ""));
  expect(sent).toEqual(["/checkin", "/start", "/photos", "/checklist", "/consumables", "/photos", "/outcome"]);
  expect(new Set(fake.writes.map((write) => write.eventId)).size).toBe(fake.writes.length);
  await expect.poll(() => fake.photos.length, { timeout: 30_000 }).toBe(10);
  expect(fake.progress.outcome).toBe("done");
});

// A refused set could not be retaken, and the only way out deleted the whole job's work.
test("a photograph the API refused is taken again on a job closed on the phone, and the rest of the job follows", async ({
  page,
  context,
}) => {
  const fake = await fakeTech(page);
  fake.refusedPhoto = "before-top";
  await intoTheBasement(page, context, fake);
  await workTheJob(page);
  await expect.poll(() => heldOnPhone(page)).toMatchObject({ outbox: 6, frames: 10 });

  // Back on signal: the other four before photographs go up, and the set and what follows it wait.
  fake.online = true;
  await context.setOffline(false);
  const stopped = page.getByRole("alert").filter({ hasText: "The photos wouldn’t upload." });
  await expect(stopped).toBeVisible({ timeout: 30_000 });
  expect(fake.photos.filter((slot) => slot.startsWith("before-"))).toHaveLength(4);
  expect(fake.writes.map((write) => write.path.split("/").at(-1))).toEqual(["checkin", "start"]);

  await stopped.getByRole("link", { name: techCopy.changed.open }).click();
  // A stopped set has no line, as the prototype draws it: how far it went is said beside its count.
  await expect(
    page.getByText(`${techCopy.queue.photos(5)} · ${techCopy.queue.sentOf(4, 5)}`, { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: techCopy.queue.forget.open })).toBeVisible();
  await page.getByRole("button", { name: techCopy.queue.retake }).click();

  // Only the refused angle is asked for: the four that reached us count.
  await expect(page.getByRole("heading", { level: 1, name: techCopy.capture.before })).toBeVisible();
  await expect(page.getByText("The top photo wouldn’t upload. Take it again.")).toBeVisible();
  // The fifth shot is the refused one, the top.
  await expect(page.getByText(techCopy.capture.taking(5, "top"), { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: techCopy.capture.retake })).toBeDisabled();
  fake.refusedPhoto = null;
  await photograph(page, 5);

  await expect.poll(async () => (await heldOnPhone(page)).outbox, { timeout: 30_000 }).toBe(0);
  const sent = fake.writes.map((write) => write.path.replace(`/api/tech/jobs/${JOB_ID}`, ""));
  expect(sent).toEqual(["/checkin", "/start", "/photos", "/checklist", "/consumables", "/photos", "/outcome"]);
  await expect.poll(() => fake.photos.length, { timeout: 30_000 }).toBe(10);
  expect(fake.photos).toContain("before-top");
  expect(await heldOnPhone(page)).toMatchObject({ frames: 0 });
});

// A technician ops switch off keeps the work their phone has not sent, for them alone, and the clients' cards go.
test("keeps a switched-off technician’s unsent step, and sends it once they are back on and sign in", async ({
  page,
  context,
}) => {
  const fake = await fakeTech(page);
  await intoTheBasement(page, context, fake);
  const already = fake.writes.length;
  await page.getByRole("button", { name: techCopy.job.start }).click();
  await expect(page.getByText(techCopy.capture.before)).toBeVisible();
  expect(await heldOnPhone(page)).toMatchObject({ outbox: 1 });

  // Ops switch them off while they are underground, and the phone hears it as the signal returns.
  fake.switchedOff = true;
  fake.online = true;
  await context.setOffline(false);

  await expect(page.getByRole("heading", { level: 1, name: techCopy.signIn.title })).toBeVisible();
  await expect(page.getByText(techCopy.session.workKept)).toBeVisible();
  expect(await heldOnPhone(page)).toMatchObject({ outbox: 1 });
  // What the check-in measured, and the start it saw, stay with the work; the clients' cards go.
  const withTheWork = (key: string) => key.startsWith("arrivals:") || key.startsWith("starts:");
  expect((await keptOnPhone(page)).filter((key) => !withTheWork(key))).toEqual([]);

  fake.switchedOff = false;
  fake.signedIn = false;
  await page.getByRole("textbox", { name: techCopy.signIn.mobileLabel }).fill("9811000000");
  await page.getByRole("button", { name: techCopy.signIn.sendCode }).click();
  // The sixth digit sends the code.
  await page.getByRole("textbox", { name: techCopy.signIn.codeLabel }).fill(LOCAL_LOGIN_CODE);

  await expect.poll(() => fake.writes.length, { timeout: 15_000 }).toBe(already + 1);
  expect(fake.writes.at(-1)?.path).toBe(`/api/tech/jobs/${JOB_ID}/start`);
  await expect.poll(async () => (await heldOnPhone(page)).outbox).toBe(0);
});

test("warns when the phone will not promise to keep the queue, and says how long it has waited", async ({
  page,
  context,
}) => {
  // WebKit grants persistent storage on heuristics and may refuse; this is that
  // refusal, which the app must meet by saying so (apps/tech/src/store/persist.ts).
  await page.addInitScript(() => {
    const storage = navigator.storage as { persist?: () => Promise<boolean> } | undefined;
    if (storage !== undefined) storage.persist = () => Promise.resolve(false);
  });
  const fake = await fakeTech(page);
  await intoTheBasement(page, context, fake);

  await page.getByRole("button", { name: techCopy.job.start }).click();
  await expect(page.getByText(techCopy.capture.before)).toBeVisible();
  await page.getByRole("button", { name: techCopy.capture.close }).click();
  // From a step, the way back is the visit’s plan, then the job.
  await expect(page.getByRole("list", { name: techCopy.visit.plan.title })).toBeVisible();
  await page.getByRole("button", { name: techCopy.queue.back }).click();
  await page.getByRole("button", { name: techCopy.queue.back }).click();

  await expect(page.getByText(techCopy.atRisk.title)).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);

  // The queue names how long the work has been on the phone alone; the warning is Today's alone, as drawn.
  await openPending(page);
  await expect(page.getByText(/^Waiting since /)).toBeVisible();
  await expect(page.getByText(techCopy.atRisk.title)).toHaveCount(0);

  expect(await axeViolations(page)).toEqual([]);
});

test("says nothing about keeping the queue when the phone has promised to", async ({ page, context }) => {
  await page.addInitScript(() => {
    const storage = navigator.storage as { persist?: () => Promise<boolean> } | undefined;
    if (storage !== undefined) storage.persist = () => Promise.resolve(true);
  });
  const fake = await fakeTech(page);
  await intoTheBasement(page, context, fake);

  await page.getByRole("button", { name: techCopy.job.start }).click();
  await expect(page.getByText(techCopy.capture.before)).toBeVisible();
  await page.getByRole("button", { name: techCopy.capture.close }).click();
  // From a step, the way back is the visit’s plan, then the job.
  await expect(page.getByRole("list", { name: techCopy.visit.plan.title })).toBeVisible();
  await page.getByRole("button", { name: techCopy.queue.back }).click();
  await page.getByRole("button", { name: techCopy.queue.back }).click();

  await expect(page.getByText(techCopy.today.sync.offline(1))).toBeVisible();
  await expect(page.getByText(techCopy.atRisk.title)).toHaveCount(0);
});

test("accounts plainly for what has not reached us, and says what changed on a supersede", async ({
  page,
  context,
}) => {
  const fake = await fakeTech(page);
  await intoTheBasement(page, context, fake);

  await page.getByRole("button", { name: techCopy.job.start }).click();
  await expect(page.getByText(techCopy.capture.before)).toBeVisible();

  // Today says what is waiting, without a number of bytes or a spinner. Every
  // move here is a link inside the app: with no signal there is no navigation.
  await page.getByRole("button", { name: techCopy.capture.close }).click();
  // From a step, the way back is the visit’s plan, then the job.
  await expect(page.getByRole("list", { name: techCopy.visit.plan.title })).toBeVisible();
  await page.getByRole("button", { name: techCopy.queue.back }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Rohit M." })).toBeVisible();
  await page.getByRole("button", { name: techCopy.queue.back }).click();
  await expect(page.getByText(techCopy.today.sync.offline(1))).toBeVisible();
  await openPending(page);
  await expect(page.getByRole("heading", { name: techCopy.queue.title })).toBeVisible();
  await expect(page.getByText("Rohit M.")).toBeVisible();

  // Ops gave the job to Sameer at 10:40 while the phone was in the basement.
  // The replay meets a 409, and the screen says whom it went to and when, by
  // first name, never a generic error (open point 92).
  fake.supersede = ["technician"];
  fake.wentTo = { technician: "Sameer", at: `${todayInIndia()}T05:10:00.000Z` };
  fake.online = true;
  await context.setOffline(false);

  const movedToSameer = "Ops moved this job to Sameer at 10:40 am.";
  await expect(page.getByText(movedToSameer).first()).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);

  // Not only here: every screen says so, and the card offers nothing to press on with.
  await page.getByRole("button", { name: techCopy.queue.back }).click();
  // Today's head says a write failed, in the error's colour, not that all is synced.
  await expect(page.getByText(/^\d+\suploads? failed$/)).toBeVisible();
  await expect(
    page.getByRole("alert").filter({ hasText: `9:30 am service visit · Sector 65: ${movedToSameer}` }),
  ).toBeVisible();
  // And once, over the first screen past Pending uploads, which says it job by job (ADR 0246).
  const told = page.getByRole("dialog", { name: / moved to Sameer$/ });
  await expect(told).toBeVisible();
  await told.getByRole("button", { name: techCopy.interrupted.today }).click();
  await page.getByText("Rohit M.").first().click();
  await expect(page.getByRole("heading", { level: 2, name: techCopy.job.changed.title })).toBeVisible();
  await expect(page.getByRole("button", { name: techCopy.job.continueJob })).toHaveCount(0);
  await expect(page.getByRole("button", { name: techCopy.job.start })).toHaveCount(0);
  const changed = page
    .getByRole("alert")
    .filter({ has: page.getByRole("heading", { name: techCopy.job.changed.title }) });
  await expect(changed).toContainText(movedToSameer);
  await page.goto(`/jobs/${JOB_ID}/before-photos`);
  await expect(page.getByRole("alert").filter({ hasText: movedToSameer })).toBeVisible();

  // Read and dealt with: the job's queue goes, and nothing is left waiting.
  await page.goto("/waiting");
  await page.getByRole("button", { name: techCopy.queue.forget.open }).click();
  await page.getByRole("button", { name: techCopy.queue.forget.delete }).click();
  await expect(page.getByText(techCopy.queue.nothing)).toBeVisible();
  expect(await heldOnPhone(page)).toMatchObject({ outbox: 0 });
  await expect(page.getByRole("alert").filter({ hasText: movedToSameer })).toHaveCount(0);
});

// Which job moved, by the time the technician knew, and the time it moved to from the card read again.
test("says which job moved to another time, and to when", async ({ page }) => {
  const fake = await fakeTech(page);
  await atTheDoor(page);
  await page.goto(`/jobs/${JOB_ID}`);
  await page.getByRole("button", { name: techCopy.notHome.arrived.action }).click();
  await expect(page.getByRole("button", { name: techCopy.job.start })).toBeVisible();
  await expect.poll(() => fake.writes.length).toBe(1);

  // Ops move the 9:30 visit an hour on, and the phone's write still carries the old time.
  fake.movedTo = new Date(Date.parse(fake.writes[0]?.startsAt ?? "") + 3_600_000).toISOString();
  await page.getByRole("button", { name: techCopy.job.start }).click();

  // Start job has gone on to the before photos, where the banner says it.
  const movedLine = "Ops moved this job to today, 10:30 am.";
  await expect(
    page.getByRole("alert").filter({ hasText: `9:30 am service visit · Sector 65: ${movedLine}` }),
  ).toBeVisible();

  await page.goto(`/jobs/${JOB_ID}`);
  const changed = page
    .getByRole("alert")
    .filter({ has: page.getByRole("heading", { name: techCopy.job.changed.title }) });
  await expect(changed).toContainText(movedLine);
});

test("a job ops gave away while its photographs waited says whom to, and asks before deleting them", async ({
  page,
  context,
}) => {
  const fake = await fakeTech(page);
  await atTheDoor(page);
  await page.goto(`/jobs/${JOB_ID}`);
  await page.getByRole("button", { name: techCopy.notHome.arrived.action }).click();
  await page.getByRole("button", { name: techCopy.job.start }).click();
  const capture = page.getByRole("button", { name: techCopy.capture.take });
  await expect(capture).toBeEnabled();
  await expect.poll(() => fake.writes.length).toBe(2);

  // Underground for the before set.
  fake.online = false;
  await context.setOffline(true);
  for (let angle = 1; angle <= 5; angle += 1) {
    await capture.click();
    await expect(page.getByText(shots(angle), { exact: true })).toBeVisible();
  }
  await page.getByRole("button", { name: techCopy.capture.finish }).click();

  // Nothing has gone up, and the queue says so: no bar full of frames that are only waiting. The way back from the
  // step after is the visit's plan, then the job, then Today.
  await page.getByRole("button", { name: techCopy.queue.back }).click();
  await page.getByRole("button", { name: techCopy.queue.back }).click();
  await page.getByRole("button", { name: techCopy.queue.back }).click();
  await openPending(page);
  await expect(page.getByText(techCopy.today.offline.bar)).toBeVisible();
  await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuetext", techCopy.queue.sentOf(0, 5));
  await expect(page.getByRole("button", { name: techCopy.queue.retry })).toHaveCount(0);

  // Ops gave the job to Sameer at 10:40 while the phone was underground. The
  // photographs' link says whom it went to, as a refused write does (open point 92).
  fake.moved = true;
  fake.wentTo = { technician: "Sameer", at: `${todayInIndia()}T05:10:00.000Z` };
  fake.online = true;
  await context.setOffline(false);

  await expect(page.getByText("Ops moved this job to Sameer at 10:40 am.").first()).toBeVisible();
  await expect(page.getByText(/would not upload|no longer on your list/)).toHaveCount(0);
  expect(await axeViolations(page)).toEqual([]);

  // Deleting never throws away photographs on one tap, and the question opens on the safe answer.
  await page.getByRole("button", { name: techCopy.queue.forget.open }).click();
  await expect(page.getByText(techCopy.queue.forget.what(5, 0))).toBeVisible();
  await expect(page.getByRole("button", { name: techCopy.queue.forget.keep })).toBeFocused();
  // It answers a key once it could be read, and a key pressed does not wait for that as a click does.
  await expect(page.locator("dialog[data-unread]")).toHaveCount(0);
  await page.keyboard.press("Enter");
  expect(await heldOnPhone(page)).toMatchObject({ frames: 5 });

  await page.getByRole("button", { name: techCopy.queue.forget.open }).click();
  await page.getByRole("button", { name: techCopy.queue.forget.delete }).click();
  await expect(page.getByText(techCopy.queue.nothing)).toBeVisible();
  expect(await heldOnPhone(page)).toMatchObject({ frames: 0, outbox: 0 });
});

test("names a set whose photographs all went up, its write refused, on the delete sheet", async ({ page, context }) => {
  const fake = await fakeTech(page);
  await atTheDoor(page);
  await page.goto(`/jobs/${JOB_ID}`);
  await page.getByRole("button", { name: techCopy.notHome.arrived.action }).click();
  await page.getByRole("button", { name: techCopy.job.start }).click();
  const capture = page.getByRole("button", { name: techCopy.capture.take });
  await expect(capture).toBeEnabled();
  await expect.poll(() => fake.writes.length).toBe(2);

  fake.online = false;
  await context.setOffline(true);
  for (let angle = 1; angle <= 5; angle += 1) {
    await capture.click();
    await expect(page.getByText(shots(angle), { exact: true })).toBeVisible();
  }
  await page.getByRole("button", { name: techCopy.capture.finish }).click();
  for (let back = 0; back < 3; back += 1) await page.getByRole("button", { name: techCopy.queue.back }).click();
  await openPending(page);

  // Ops closed the job meanwhile: the photographs go up, and only then is the set's write refused.
  fake.closedByOps = true;
  fake.online = true;
  await context.setOffline(false);
  await expect.poll(async () => (await heldOnPhone(page)).frames).toBe(0);
  await page.getByRole("button", { name: techCopy.queue.forget.open }).click();
  await expect(page.getByText(techCopy.queue.forget.what(0, 1))).toBeVisible();
});

test("counts a set as sent only as its photographs go up", async ({ page, context }) => {
  const fake = await fakeTech(page);
  await intoTheBasement(page, context, fake);
  await page.getByRole("button", { name: techCopy.job.start }).click();
  const capture = page.getByRole("button", { name: techCopy.capture.take });
  await expect(capture).toBeEnabled();
  for (let angle = 1; angle <= 5; angle += 1) {
    await capture.click();
    await expect(page.getByText(shots(angle), { exact: true })).toBeVisible();
  }
  await page.getByRole("button", { name: techCopy.capture.finish }).click();
  // Every move here is a link inside the app: with no signal there is no navigation. From a step, the way back is the
  // visit's plan, then the job, then Today.
  await page.getByRole("button", { name: techCopy.queue.back }).click();
  await page.getByRole("button", { name: techCopy.queue.back }).click();
  await page.getByRole("button", { name: techCopy.queue.back }).click();

  // The set is one upload wherever it is counted, beside the start that waits with it: its own write is not another.
  await askToSignOut(page);
  await expect(page.getByRole("dialog")).toContainText(techCopy.me.sheet.lost(2));
  await page.getByRole("dialog").getByRole("button", { name: techCopy.me.sheet.cancel }).click();
  await expect(page.getByText(techCopy.today.sync.offline(2))).toBeVisible();
  await openPending(page);
  await expect(page.getByText(techCopy.queue.events(1), { exact: true })).toBeVisible();

  // The line counts what reached us, and says so to a screen reader.
  await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuetext", techCopy.queue.sentOf(0, 5));
  const width = await page.locator("[data-bar] > div").evaluate((bar) => bar.getBoundingClientRect().width);
  expect(width).toBe(0);

  fake.online = true;
  await context.setOffline(false);
  await expect(page.getByText(techCopy.queue.nothing)).toBeVisible({ timeout: 15_000 });
  expect(fake.photos).toHaveLength(5);
});

// One photograph that did not go up put the whole app offline, with signal.
test("a photograph that will not go up never reads as no signal, and goes by itself half a minute later", async ({
  page,
}) => {
  const fake = await fakeTech(page);
  await page.clock.install();
  await atTheDoor(page);
  await page.goto(`/jobs/${JOB_ID}`);
  await page.getByRole("button", { name: techCopy.notHome.arrived.action }).click();
  let tried = 0;
  await page.route("**/api/tech/photos/**", (route) => {
    tried += 1;
    return route.abort();
  });
  await page.getByRole("button", { name: techCopy.job.start }).click();
  await photograph(page);
  await expect(page.getByRole("heading", { level: 1, name: techCopy.steps.titles.checklist })).toBeVisible();
  await expect.poll(() => tried).toBeGreaterThan(0);

  await page.getByRole("button", { name: techCopy.queue.back }).click();
  await page.getByRole("button", { name: techCopy.queue.back }).click();
  await page.getByRole("button", { name: techCopy.queue.back }).click();
  await openPending(page);
  await expect(page.getByText(techCopy.queue.states.uploading)).toBeVisible();
  await expect(page.getByText(techCopy.today.offline.bar)).toHaveCount(0);
  expect(await heldOnPhone(page)).toMatchObject({ outbox: 1, frames: 5 });

  await page.unroute("**/api/tech/photos/**");
  await page.clock.fastForward(30_000);
  await expect(page.getByText(techCopy.queue.nothing)).toBeVisible({ timeout: 15_000 });
  expect(fake.photos).toHaveLength(5);
});

test("photographs of one visit that will not go up hold back no other visit", async ({ page }) => {
  const fake = await fakeTech(page);
  await atTheDoor(page);
  const next = { ...card(todayInIndia(), fake.progress), id: SECOND_JOB_ID };
  await page.route(`**/api/tech/jobs/${SECOND_JOB_ID}`, (route) => route.fulfill({ json: next }));
  await page.goto(`/jobs/${SECOND_JOB_ID}`);
  await expect(page.getByRole("button", { name: techCopy.notHome.arrived.action })).toBeVisible();
  await keepPhotographsThatWillNotGoUp(page, "before");
  await page.getByRole("button", { name: techCopy.notHome.arrived.action }).click();

  await expect(page.getByRole("heading", { level: 1, name: techCopy.notHome.door.title })).toBeVisible();
  await expect(page.getByText(/^Booked for /)).toBeVisible();
  await expect(page.getByText(techCopy.notHome.door.fromTap)).toHaveCount(0);
  expect(fake.writes.map((write) => write.path)).toEqual([`/api/tech/jobs/${SECOND_JOB_ID}/checkin`]);
  expect(await heldOnPhone(page)).toMatchObject({ outbox: 1, frames: 5 });
});

test("photographs of one visit that stall never read as no signal at the next visit’s door", async ({
  page,
  context,
}) => {
  const fake = await fakeTech(page);
  await atTheDoor(page);
  const next = { ...card(todayInIndia(), fake.progress, { startsAt: ago(5) }), id: SECOND_JOB_ID };
  await page.route(`**/api/tech/jobs/${SECOND_JOB_ID}`, (route) => route.fulfill({ json: next }));
  await page.goto(`/jobs/${SECOND_JOB_ID}`);
  const checkIn = page.getByRole("button", { name: techCopy.notHome.arrived.action });
  await expect(checkIn).toBeVisible();
  await keepPhotographsThatWillNotGoUp(page, "before", "stall");
  await checkIn.click();
  await page.getByRole("button", { name: techCopy.job.atTheDoor }).click();

  await expect(page.getByRole("heading", { level: 1, name: techCopy.notHome.door.title })).toBeVisible();
  await expect(page.getByText(/^Booked for /)).toBeVisible();
  await expect(page.getByText(techCopy.notHome.door.fromTap)).toHaveCount(0);
  expect(fake.writes).toEqual([]);

  await context.setOffline(true);
  await expect(page.getByText(techCopy.notHome.door.fromTap)).toBeVisible();
});

/** Brings the app to the front, which sends what the phone holds, until what was waited for has landed. */
async function sendsAgain(page: Page, landed: () => boolean): Promise<void> {
  await expect(async () => {
    await page.evaluate(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect.poll(landed, { timeout: 1_000 }).toBe(true);
  }).toPass({ timeout: 15_000 });
}

/** The photographs and the ask behind them are still on the phone: the panel and the foot say so, not that a client is waited for. */
async function saysItIsHeld(page: Page, waiting: string): Promise<void> {
  const held = page.getByText(techCopy.today.sync.sending(2), { exact: true });
  await expect(held).toHaveCount(2);
  await expect(page.getByRole("status").filter({ has: held })).toBeVisible();
  await expect(page.getByText(waiting, { exact: true })).toBeHidden();
}

/** The ask has gone, and the panel says who is waited for. */
async function saysItWent(page: Page, waiting: string): Promise<void> {
  await expect(page.getByText(waiting, { exact: true })).toBeVisible();
  await expect(page.getByText(/ to upload$/)).toHaveCount(0);
}

// An ask waits behind the visit's photographs, and the client has not been asked until it goes.
test("says an ask for the client’s payment is still on the phone, and checks no payment before it goes", async ({
  page,
}) => {
  const fake = await fakeTech(page);
  fake.type = "first_fit";
  fake.oneVisit = true;
  fake.payBeforeFit = true;
  fake.checklist = ONE_VISIT_CHECKLIST;
  fake.kitHairSystems = holding("natural", "MM-NAT-5120-A");
  startedThrough(fake, "before_photos");
  await page.goto(`/jobs/${JOB_ID}/piece`);
  await page.getByRole("radio", { name: "Mane Man Natural", exact: true }).click();
  const letThemUp = await keepPhotographsThatWillNotGoUp(page, "before");
  await stepAction(page).click();
  const check = page.getByRole("button", { name: techCopy.fitApproval.check, exact: true });
  await saysItIsHeld(page, techCopy.fitApproval.waiting);
  await expect(check).toBeDisabled();
  expect(await axeViolations(page)).toEqual([]);

  await letThemUp();
  await sendsAgain(page, () => writesTo(fake, "fit-approval").length === 1);
  await saysItWent(page, techCopy.fitApproval.waiting);
  await expect(check).toBeEnabled();
});

test("says an ask for sign-off is still on the phone until it goes, counting no other visit's work", async ({
  page,
}) => {
  const fake = await fakeTech(page);
  fake.type = "first_fit";
  startedThrough(fake, "before_photos", "piece", "checklist", "consumables", "after_photos");
  await page.goto(`/jobs/${JOB_ID}/sign-off`);
  await expect(page.getByRole("heading", { level: 1, name: techCopy.visit.screens.sign_off })).toBeVisible();
  await keepPhotographs(page, "before", SECOND_JOB_ID);
  const letThemUp = await keepPhotographsThatWillNotGoUp(page, "after");
  await stepAction(page).click();
  await saysItIsHeld(page, techCopy.signOff.waiting);
  expect(await axeViolations(page)).toEqual([]);

  await letThemUp();
  await sendsAgain(page, () => writesTo(fake, "sign-off-request").length === 1);
  await saysItWent(page, techCopy.signOff.waiting);
});

test("asks before a sign-out would lose unsent work, keeps it on Cancel, and signs nobody out without signal", async ({
  page,
}) => {
  const fake = await fakeTech(page);
  await atTheDoor(page);
  await page.goto(`/jobs/${JOB_ID}`);
  await page.getByRole("button", { name: techCopy.notHome.arrived.action }).click();
  await expect(page.getByRole("button", { name: techCopy.job.start })).toBeVisible();

  // The signal goes, though the phone still believes it has a network, and the job starts anyway.
  fake.online = false;
  await page.getByRole("button", { name: techCopy.job.start }).click();
  await expect(page.getByText(techCopy.capture.before)).toBeVisible();
  await page.getByRole("button", { name: techCopy.capture.close }).click();
  // From a step, the way back is the visit’s plan, then the job.
  await expect(page.getByRole("list", { name: techCopy.visit.plan.title })).toBeVisible();
  await page.getByRole("button", { name: techCopy.queue.back }).click();
  await page.getByRole("button", { name: techCopy.queue.back }).click();
  // Nothing answered, so the phone reads as offline, and says what it holds.
  await expect(page.getByText(techCopy.today.sync.offline(1))).toBeVisible();

  // One tap on Sign out no longer wipes the phone: it says what would be lost, as the prototype does.
  await askToSignOut(page);
  await expect(page.getByRole("dialog")).toContainText(techCopy.me.sheet.lost(1));
  expect(await axeViolations(page)).toEqual([]);

  // With no signal the API cannot end the session, so the phone wipes nothing and says so.
  await page.getByRole("dialog").getByRole("button", { name: techCopy.me.signOut, exact: true }).click();
  await expect(page.getByText(techCopy.leaving.stayed)).toBeVisible();
  expect(await heldOnPhone(page)).toMatchObject({ outbox: 1 });

  // Signal again: Cancel keeps the work, which sends itself the next time the app comes to the front, and only then
  // is there nothing to lose.
  fake.online = true;
  await page.getByRole("button", { name: techCopy.me.signOut, exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: techCopy.me.sheet.cancel }).click();
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(page.getByText(techCopy.today.sync.synced)).toBeVisible();
  expect(fake.writes.at(-1)?.path).toBe(`/api/tech/jobs/${JOB_ID}/start`);
  await page.getByRole("button", { name: techCopy.me.signOut, exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: techCopy.me.signOut, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: techCopy.signIn.title })).toBeVisible();
});

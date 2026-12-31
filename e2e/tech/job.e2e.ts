// The job and At the door (docs/decisions/0243-job-and-the-door.md): check in, wait, and either start the visit or close
// it as a no-show. A charge-bearing close is never one unconfirmed tap, and it waits for the WhatsApp's state, a call
// and the door's photograph as well as the wait. A started job offers nothing but its next step, and the wait counts
// whether or not the phone has signal.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { SECOND_TAPS, tapTwice } from "../tap-twice.ts";
import { axeViolations } from "../a11y.ts";
import { holds, named } from "../holds.ts";
import { ANSWERS, JOB_ID, ROHITS_PIECE, ROHITS_PROFILE, TOMORROW_JOB_ID } from "./fixtures.ts";
import { fakeTech, type Fake } from "./fake-tech.ts";
import { atTheDoor, pageScrolls } from "./on-phone.ts";
import * as techCopy from "../../apps/tech/src/content.ts";
import { stepAction, throughTheTasks, shots } from "./steps-fixtures.ts";
import { plainDate } from "../../packages/web-kit/plain-date.ts";

const door = techCopy.notHome.door;

/** The action bar at the foot of the screen, which the job hands on stage by stage. */
const foot = (page: Page) => page.locator("main > div").last().getByRole("button");

/** Opens the job and checks in at the door, which opens At the door. */
async function arrive(page: Page): Promise<void> {
  await atTheDoor(page);
  await page.goto(`/jobs/${JOB_ID}`);
  await page.getByRole("button", { name: techCopy.notHome.arrived.action }).click();
  await expect(page.getByRole("heading", { level: 1, name: door.title })).toBeVisible();
}

/** What a no-show needs besides the wait: the call made from the door, and its photograph, each offered until done. */
async function gatherEvidence(page: Page): Promise<void> {
  // A tel: link the browser cannot follow; the tap is what the phone keeps.
  await page.getByRole("link", { name: door.call("Rohit") }).dispatchEvent("click");
  await expect(page.getByText(door.called, { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: door.call("Rohit") })).toHaveCount(0);
  await page.getByRole("button", { name: door.take, exact: true }).click();
  await expect(page.getByRole("heading", { level: 2, name: techCopy.notHome.camera.title })).toBeVisible();
  const shutter = page.getByRole("button", { name: techCopy.onePhoto.shutter });
  await expect(shutter).toBeEnabled({ timeout: 10_000 });
  await expect(page.getByText(techCopy.notHome.camera.prompt)).toBeVisible();
  await shutter.click();
  await expect(page.getByText(/^Taken \d{1,2}:\d{2}\s[ap]m$/)).toBeVisible();
  await expect(page.getByRole("button", { name: door.take, exact: true })).toHaveCount(0);
}

test("sends Navigate to a route any phone opens, by the pin when the address has one", async ({ page }) => {
  await fakeTech(page);
  await page.goto(`/jobs/${JOB_ID}`);

  const navigate = page.getByRole("link", { name: techCopy.job.navigate });
  // ADR 0054: a Maps URL, which needs no key and — unlike `geo:` — opens on an iPhone.
  await expect(navigate).toHaveAttribute("href", "https://www.google.com/maps/dir/?api=1&destination=28.39%2C77.07");
  // A new tab, so the technician still has the app open behind the map.
  await expect(navigate).toHaveAttribute("target", "_blank");
});

test("gives Navigate, Call and Message as three tiles of one height, each naming the client to a screen reader", async ({
  page,
}) => {
  await fakeTech(page);
  await page.goto(`/jobs/${JOB_ID}`);
  const call = page.getByRole("link", { name: techCopy.job.call("Rohit"), exact: true });
  const tiles = [
    page.getByRole("link", { name: techCopy.job.navigate }),
    call,
    page.getByRole("button", { name: techCopy.job.message("Rohit"), exact: true }),
  ];
  await expect(call).toHaveAttribute("href", "tel:+919810000000");
  const heights = await Promise.all(tiles.map((tile) => tile.evaluate((each) => each.clientHeight)));
  expect(new Set(heights).size).toBe(1);
});

test("sends the client an update from the Message sheet, once, and says what went", async ({ page }) => {
  const fake = await fakeTech(page);
  await page.goto(`/jobs/${JOB_ID}`);
  await page.getByRole("button", { name: techCopy.job.message("Rohit") }).click();

  const sheet = page.getByRole("dialog", { name: techCopy.job.tell.title("Rohit") });
  await sheet.getByRole("radio", { name: techCopy.job.tell.minute(30) }).click();
  await sheet.getByRole("button", { name: techCopy.job.tell.onTheWay(30) }).click();
  const sent = page.getByText(techCopy.job.tell.sent(techCopy.job.tell.onTheWay(30)));
  await expect(page.locator("main p").and(sent)).toBeVisible();
  await expect.poll(() => fake.writes.filter((write) => write.path.endsWith("/updates")).length).toBe(1);
  expect(fake.writes.find((write) => write.path.endsWith("/updates"))?.body).toEqual({
    preset: "on_the_way",
    minutes: 30,
  });
});

test("says a job that is no longer theirs is off their list, with the way back to Today at the top", async ({
  page,
}) => {
  const fake = await fakeTech(page);
  fake.moved = true;
  await page.goto(`/jobs/${JOB_ID}`);

  await expect(page.getByText(techCopy.job.gone)).toBeVisible();
  await expect(page.getByRole("button", { name: techCopy.job.retry })).toHaveCount(0);
  await page.getByRole("button", { name: techCopy.job.backToToday }).first().click();
  await expect(page).toHaveURL(/\/$/);
});

test("sends Navigate to the typed address when it was saved without a pin, and says it has none", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.pin = false;
  await page.goto(`/jobs/${JOB_ID}`);

  await expect(page.getByRole("link", { name: techCopy.job.navigate })).toHaveAttribute(
    "href",
    "https://www.google.com/maps/dir/?api=1&destination=Tower%20C%2C%2014th%20floor%2C%20Sector%2065%2C%20Gurgaon%20122018",
  );
  await expect(page.getByText(techCopy.job.noPin, { exact: true })).toBeVisible();
});

test("shows the flat, floor, tower, building and landmark, the way in with Copy, and the client's note", async ({
  page,
}) => {
  const fake = await fakeTech(page);
  fake.address = {
    line1: "Emerald Heights",
    building: "Emerald Heights",
    tower: "C",
    floor: "14th floor",
    flat: "1402",
    landmark: "Opposite the water tank",
  };
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(`/jobs/${JOB_ID}`);

  // As the client app writes it, narrowest first (apps/app/src/profile/AddressSection.tsx).
  await expect(page.getByText("1402, 14th floor, C, Emerald Heights, Sector 65, Gurgaon 122018")).toBeVisible();
  // As the client typed it, never "Near Opposite the water tank".
  await expect(page.getByText("Opposite the water tank", { exact: true })).toBeVisible();
  await expect(page.getByText(/Near Opposite/)).toHaveCount(0);
  // A map finds the building, not the flat.
  await expect(page.getByRole("link", { name: techCopy.job.navigate })).toHaveAttribute("href", /destination=28\.39/);

  await page.getByRole("button", { name: techCopy.job.copyWayIn }).click();
  await expect(page.getByRole("status").filter({ hasText: techCopy.job.copied })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("Gate code 4417 · visitor bay B");
  expect(await axeViolations(page)).toEqual([]);
});

// The prototype's client block for each kind: the piece's record is the hair system step's, and the last visit's
// photographs are the handoff's and the history's.
test("heads a service's hair profile with its last visit, and leaves the piece to the hair system step", async ({
  page,
}) => {
  const fake = await fakeTech(page);
  fake.pieces = [ROHITS_PIECE];
  fake.lastVisit = true;
  fake.profile = ROHITS_PROFILE;
  await page.goto(`/jobs/${JOB_ID}`);

  const block = page.getByRole("region", { name: techCopy.job.profileTitle });
  await expect(block).toContainText(techCopy.job.lastVisitOn("22 Aug"));
  for (const label of ["tier", "base", "colour", "fixing", "skin"] as const) {
    await expect(block).toContainText(techCopy.profile.card[label]);
  }
  await expect(page.getByText(ROHITS_PIECE.piece_code)).toHaveCount(0);
  await expect(page.getByRole("img", { name: "Last visit’s after photo" })).toHaveCount(0);
});

test("heads a first fit's profile as from the consultation, dated, with what the client chose", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.type = "first_fit";
  fake.service = { tier: "natural", name: "Mane Man Natural" };
  fake.profile = ROHITS_PROFILE;
  await page.goto(`/jobs/${JOB_ID}`);

  const block = page.getByRole("region", { name: techCopy.job.fromConsultation });
  await expect(block).toContainText("1 Jul");
  await expect(block).toContainText(`${techCopy.profile.card.chose}Mane Man Essential`);
  await expect(block).toContainText(`${techCopy.profile.card.norwood}IV`);
  await expect(block).not.toContainText(techCopy.profile.card.skin);
  // What was paid for, and a profile naming another product, are the hair system step's to say.
  await expect(page.getByText(techCopy.job.piece.rows.paidFor)).toHaveCount(0);
});

// Waiting at the door for the client, the job reads so on Today, which the day's list alone never says.
test("marks a job they checked in at as at the door on Today, and opens At the door from the job", async ({ page }) => {
  await fakeTech(page);
  await arrive(page);

  await page.goto("/");
  await expect(page.getByText(techCopy.job.states.atTheDoor)).toBeVisible();
  await page.goto(`/jobs/${JOB_ID}`);
  await foot(page).click();
  await expect(page.getByRole("heading", { level: 1, name: door.title })).toBeVisible();
});

// On a slow network the job said Loading… each time it opened, though the phone held it.
test("opens a job the phone holds at once on a slow network", async ({ page }) => {
  const fake = await fakeTech(page);
  await page.goto(`/jobs/${JOB_ID}`);
  await expect(page.getByRole("link", { name: "Call Rohit" })).toBeVisible();
  fake.slowCardMs = 5000;
  await page.reload();
  await expect(page.getByRole("link", { name: "Call Rohit" })).toBeVisible({ timeout: 2000 });
});

test("gives a consultation its booking: where it was made and how it is paid, and no hair profile", async ({
  page,
}) => {
  const fake = await fakeTech(page);
  fake.type = "consultation";
  fake.profile = ROHITS_PROFILE;
  fake.bookedVia = "site";
  await page.goto(`/jobs/${JOB_ID}`);

  const block = page.getByRole("region", { name: techCopy.job.booking.title });
  await expect(block).toContainText(`${techCopy.job.booking.bookedVia}${techCopy.job.booking.via.site}`);
  await expect(block).toContainText(`${techCopy.job.booking.payment}${techCopy.badges.prepaid}`);
  await expect(page.getByRole("region", { name: techCopy.job.profileTitle })).toHaveCount(0);

  // One booked before the API kept where says only how it is paid.
  fake.bookedVia = null;
  await page.reload();
  await expect(block).not.toContainText(techCopy.job.booking.bookedVia);
  await expect(block).toContainText(techCopy.job.booking.payment);
});

// The questions before a visit (docs/decisions/0385-the-questions-before-a-visit.md).
test("puts what the client answered above a consultation's booking", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.type = "consultation";
  fake.profile = ANSWERS;
  await page.goto(`/jobs/${JOB_ID}`);

  const answers = page.getByRole("region", { name: techCopy.job.fromClient });
  await expect(answers).toContainText("31 Aug");
  await expect(answers).toContainText(`${techCopy.profile.card.norwood}V`);
  await expect(answers).toContainText(`${techCopy.profile.history.remedies}Minoxidil, Finasteride`);
  await expect(answers).toContainText(`${techCopy.profile.card.skin}Allergic to latex`);
  await expect(page.getByRole("region")).toHaveText([/^From the client/, new RegExp(`^${techCopy.job.booking.title}`)]);
  expect(await axeViolations(page)).toEqual([]);

  // Not sure of their stage, with nothing to say of their skin: the one line there is.
  fake.profile = {
    ...ANSWERS,
    fit: { ...ANSWERS.fit, norwood_stage: null },
    history: { remedies: ["none"], transplant_year: null, skin_and_allergies: null },
  };
  await page.reload();
  await expect(answers).toHaveText(
    `${techCopy.job.fromClient}${plainDate("2030-08-31")}${techCopy.profile.history.remedies}None`,
  );

  // A service visit shows the hair profile as it always has.
  fake.type = "service";
  await page.reload();
  await expect(page.getByRole("link", { name: "Call Rohit" })).toBeVisible();
  await expect(answers).toHaveCount(0);
});

test("puts what the client answered above a first fit's measurements, its stage said once", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.type = "first_fit";
  fake.profile = { ...ROHITS_PROFILE, recorded_at: ANSWERS.recorded_at, history: ANSWERS.history };
  await page.goto(`/jobs/${JOB_ID}`);

  const answers = page.getByRole("region", { name: techCopy.job.fromClient });
  await expect(answers).toContainText("Allergic to latex");
  await expect(answers).not.toContainText(techCopy.profile.card.norwood);
  const measured = page.getByRole("region", { name: techCopy.job.fromConsultation });
  await expect(measured).toContainText("1 Jul");
  await expect(measured).toContainText(`${techCopy.profile.card.norwood}IV`);

  // Never measured: their answers alone, the stage with them.
  fake.profile = ANSWERS;
  await page.reload();
  await expect(answers).toContainText(`${techCopy.profile.card.norwood}V`);
  await expect(measured).toHaveCount(0);
});

test("keeps a long answer of the client's within the phone's width, the text at 130%", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.type = "consultation";
  fake.profile = {
    ...ANSWERS,
    history: { remedies: ["none"], transplant_year: null, skin_and_allergies: `Allergic to ${"latex".repeat(30)}` },
  };
  await page.goto(`/jobs/${JOB_ID}`);
  await expect(page.getByRole("region", { name: techCopy.job.fromClient })).toContainText("latexlatex");
  for (const size of [360, 390].map((width) => ({ width, zoom: 1.3 }))) await holds(page, size, named(size));
});

test("opens a consultation’s Options: each package and what it costs, and the client’s looks", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.type = "consultation";
  await page.goto(`/jobs/${JOB_ID}`);
  await page.getByRole("link", { name: techCopy.options.link }).click();

  await expect(page.getByRole("heading", { level: 1, name: techCopy.options.title })).toBeVisible();
  const essential = page.getByRole("listitem").filter({ hasText: "Mane Man Essential" });
  await expect(essential.getByRole("term")).toHaveText([
    techCopy.options.firstFit,
    techCopy.options.service(30),
    techCopy.options.replacement(6),
  ]);
  await expect(essential.getByRole("definition")).toHaveText(["Rs. 37,760", "Rs. 2,360", techCopy.options.noPrice]);
  await expect(page.getByRole("img", { name: techCopy.options.look("20 Sep") })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
});

test("checks in at the door, and records the time and the distance", async ({ page }) => {
  const fake = await fakeTech(page);
  // Booked to start ten minutes ago, so the wait runs from the check-in, whatever time of day the test runs.
  fake.startsAt = new Date(Date.now() - 10 * 60_000).toISOString();
  await atTheDoor(page);
  await page.goto(`/jobs/${JOB_ID}`);

  // The radius ops set is said only when a check-in is refused for it, not above the action.
  await expect(page.getByText("Check in within 150 m of the door.")).toHaveCount(0);
  await expect(foot(page)).toHaveText(techCopy.notHome.arrived.action);
  await foot(page).click();

  await expect(page.getByRole("heading", { level: 1, name: door.title })).toBeVisible();
  // Said once, over the door, as the prototype does: how far the check-in was measured.
  await expect(page.getByText(door.arrived("40 m"), { exact: true })).toBeVisible();
  await expect(page.getByText(door.waitingFor("Rohit"))).toBeVisible();
  await expect(page.getByText(door.of(15))).toBeVisible();
  // Checked in after the booked start, the wait runs from the check-in: never "the booked start" for a moment.
  await expect(page.getByText(/the booked start/)).toHaveCount(0);
  const checkIn = fake.writes.find((write) => write.path.endsWith("/checkin"));
  expect(checkIn?.body).toMatchObject({ lat: 28.39, lng: 77.07 });
  // Every write carries the job's start as the phone holds it, so a job ops moved is refused.
  expect(checkIn?.startsAt).toBe(fake.startsAt);

  expect(await axeViolations(page)).toEqual([]);
});

test("says how far they checked in clear of Close as no-show, on a phone 390 by 844", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const fake = await fakeTech(page);
  fake.startsAt = new Date(Date.now() - 10 * 60_000).toISOString();
  await atTheDoor(page);
  await page.goto(`/jobs/${JOB_ID}`);
  await foot(page).click();
  const said = page.getByText(door.arrived("40 m"), { exact: true });
  await expect(said).toBeVisible();
  const close = page.getByRole("button", { name: door.close });
  // Measured once the message has risen to its place.
  await said.evaluate((words) =>
    Promise.all((words.closest('[class*="message"]') ?? words).getAnimations().map(({ finished }) => finished)),
  );
  const top = await said.evaluate((words) => words.closest('[class*="message"]')?.getBoundingClientRect().top ?? 0);
  const button = await close.boundingBox();
  expect(button).not.toBeNull();
  expect(top).toBeGreaterThanOrEqual((button?.y ?? 0) + (button?.height ?? 0));
});

test("refuses a check-in from away, and says how far, with Try again and no way to close a no-show", async ({
  page,
}) => {
  const fake = await fakeTech(page);
  fake.checkIn = { passed: false, distance_m: 1400 };
  await atTheDoor(page, 28.42, 77.12);
  await page.goto(`/jobs/${JOB_ID}`);

  await page.getByRole("button", { name: techCopy.notHome.arrived.action }).click();
  await expect(page.getByText(techCopy.notHome.failed.title)).toBeVisible();
  await expect(
    page.getByText(`${techCopy.notHome.failed.away("1.4 km")} ${techCopy.notHome.arrived.body(150)}`),
  ).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/jobs/${JOB_ID}$`));
  await expect(page.getByRole("button", { name: door.close })).toHaveCount(0);
  await expect(foot(page)).toHaveText(techCopy.job.retry);

  expect(await axeViolations(page)).toEqual([]);
});

/** What the door still needs, marked as missing. */
const marked = (page: Page) => page.locator("li[data-missing]");
const question = (page: Page) => page.getByRole("dialog", { name: techCopy.notHome.confirm.title });

test("keeps Close as no-show off until the wait has run, then goes to what is missing", async ({ page }) => {
  const fake = await fakeTech(page);
  // Booked to start ten minutes ago, so the wait runs from the check-in, whatever time of day the test runs.
  fake.startsAt = new Date(Date.now() - 10 * 60_000).toISOString();
  fake.waitLeftMs = 4_000;
  await arrive(page);

  const close = page.getByRole("button", { name: door.close });
  await expect(close).toBeDisabled();
  await expect(foot(page)).toHaveText(techCopy.job.start);

  // The wait's end is said, not only drawn; then the call and the photograph are what is missing.
  await expect(page.getByRole("status").filter({ hasText: door.over })).toBeAttached({ timeout: 15_000 });
  await expect(close).toBeEnabled();
  await expect(marked(page)).toHaveCount(0);
  await close.click();
  await expect(marked(page)).toHaveCount(2);
  await expect(page.getByRole("link", { name: door.call("Rohit") })).toBeFocused();
  await expect(question(page)).toHaveCount(0);
  expect(await axeViolations(page)).toEqual([]);
  expect(fake.writes.filter((write) => write.path.endsWith("/no-show"))).toEqual([]);
});

const starts = (fake: Fake) => fake.writes.filter((write) => write.path.endsWith("/start"));

test("a second tap on No, as the question closes, starts no visit beneath it", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.waitLeftMs = 1_000;
  fake.reminderDelivered = new Date().toISOString();
  await arrive(page);
  await gatherEvidence(page);
  const sure = page.getByRole("dialog", { name: techCopy.notHome.confirm.title });
  for (const after of SECOND_TAPS) {
    await page.getByRole("button", { name: door.close }).click();
    await tapTwice(page, sure.getByRole("button", { name: techCopy.notHome.confirm.no }), after);
    await expect(sure).toBeHidden();
    // A visit begun leaves the door for its first step.
    await page.waitForTimeout(600);
    await expect(page.getByRole("heading", { level: 1, name: door.title })).toBeVisible();
  }
  expect(starts(fake)).toEqual([]);
  await page.getByRole("button", { name: techCopy.job.start }).click();
  await expect.poll(() => starts(fake).length).toBe(1);
});

test("a finger tapping on at the shutter starts no visit as the door comes back", async ({ page }) => {
  const fake = await fakeTech(page);
  await arrive(page);
  await page.getByRole("button", { name: door.take, exact: true }).click();
  const shutter = page.getByRole("button", { name: techCopy.onePhoto.shutter });
  await expect(shutter).toBeEnabled({ timeout: 10_000 });
  const box = await shutter.boundingBox();
  if (box === null) throw new Error("no shutter");
  // Its lower half lies over Start.
  const spot = [box.x + box.width / 2, box.y + box.height * 0.8] as const;
  const taken = page.getByText(/^Taken \d{1,2}:\d{2}\s[ap]m$/);
  while (!(await taken.isVisible())) await page.mouse.click(...spot);
  await page.mouse.click(...spot);
  await page.waitForTimeout(600);
  expect(starts(fake)).toEqual([]);
  await page.mouse.click(...spot);
  await expect.poll(() => starts(fake).length).toBe(1);
});

test.describe("under a finger", () => {
  test.use({ hasTouch: true });

  test("one already down as the camera closes starts no visit as it is lifted", async ({ page }) => {
    const fake = await fakeTech(page);
    await arrive(page);
    await page.getByRole("button", { name: door.take, exact: true }).click();
    const shutter = page.getByRole("button", { name: techCopy.onePhoto.shutter });
    await expect(shutter).toBeEnabled({ timeout: 10_000 });
    const box = await shutter.boundingBox();
    if (box === null) throw new Error("no shutter");
    const at = { x: box.x + box.width / 2, y: box.y + box.height * 0.8 };
    const touch = await page.context().newCDPSession(page);
    const finger = (type: "touchStart" | "touchEnd") =>
      touch.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchStart" ? [at] : [] });
    await finger("touchStart");
    await finger("touchEnd");
    await finger("touchStart");
    await expect(page.getByText(/^Taken \d{1,2}:\d{2}\s[ap]m$/)).toBeVisible();
    await finger("touchEnd");
    await page.waitForTimeout(600);
    await expect(page.getByRole("heading", { level: 1, name: door.title })).toBeVisible();
    expect(starts(fake)).toEqual([]);
  });
});

test("a second tap on At the door starts no visit on the screen it opens", async ({ page }) => {
  const fake = await fakeTech(page);
  await arrive(page);
  const atTheDoorAgain = page.getByRole("button", { name: techCopy.job.atTheDoor });
  for (const after of SECOND_TAPS) {
    await page.goto(`/jobs/${JOB_ID}`);
    await tapTwice(page, atTheDoorAgain, after);
    await page.waitForTimeout(600);
    await expect(page.getByRole("heading", { level: 1, name: door.title })).toBeVisible();
  }
  expect(starts(fake)).toEqual([]);
});

test("asks nothing of a no-show with the call alone, goes to the photograph, and keeps the call through a reload", async ({
  page,
}) => {
  const fake = await fakeTech(page);
  fake.waitLeftMs = 1_000;
  await arrive(page);
  const close = page.getByRole("button", { name: door.close });
  await expect(close).toBeEnabled({ timeout: 10_000 });
  await close.click();
  await expect(marked(page)).toHaveCount(2);

  // The row's mark goes as the call is made, and the other's stays.
  await page.getByRole("link", { name: door.call("Rohit") }).dispatchEvent("click");
  await expect(page.getByText(door.called, { exact: true })).toBeVisible();
  await expect(marked(page)).toHaveText([new RegExp(door.photo)]);
  await close.click();
  await expect(page.getByRole("button", { name: door.take, exact: true })).toBeFocused();
  await expect(question(page)).toHaveCount(0);

  // The call is kept on the phone: a reload still has it, and the photograph alone is now what is missing.
  await page.reload();
  await expect(page.getByText(door.called, { exact: true })).toBeVisible();
  await close.click();
  await expect(marked(page)).toHaveText([new RegExp(door.photo)]);
});

test("asks nothing of a no-show with the photograph alone, and goes to the call", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.waitLeftMs = 1_000;
  await arrive(page);
  await page.getByRole("button", { name: door.take, exact: true }).click();
  const shutter = page.getByRole("button", { name: techCopy.onePhoto.shutter });
  await expect(shutter).toBeEnabled({ timeout: 10_000 });
  await shutter.click();
  await expect(page.getByText(/^Taken \d{1,2}:\d{2}\s[ap]m$/)).toBeVisible();
  await page.getByRole("button", { name: door.close }).click({ timeout: 10_000 });
  await expect(marked(page)).toHaveText([new RegExp(door.call("Rohit"))]);
  await expect(question(page)).toHaveCount(0);
});

test("greys Close as no-show while the phone has no network, and wakes it as one comes", async ({ page, context }) => {
  const fake = await fakeTech(page);
  fake.waitLeftMs = 1_000;
  await arrive(page);
  await gatherEvidence(page);
  const close = page.getByRole("button", { name: door.close });
  await expect(close).toBeEnabled({ timeout: 10_000 });
  await context.setOffline(true);
  await expect(close).toBeDisabled();
  await context.setOffline(false);
  await expect(close).toBeEnabled();
});

test("asks before closing as a no-show, since ops decide on the charge", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.waitLeftMs = 1_000;
  fake.reminderDelivered = new Date().toISOString();
  await arrive(page);
  await expect(page.getByText(/^Delivered /)).toBeVisible();
  await gatherEvidence(page);

  const close = page.getByRole("button", { name: door.close });
  await expect(close).toBeEnabled({ timeout: 10_000 });
  await close.click();

  const sheet = page.getByRole("dialog", { name: techCopy.notHome.confirm.title });
  await expect(sheet).toContainText(techCopy.notHome.confirm.prepaid("Rohit"));
  // It opens on the safe answer, so one stray Enter charges nobody.
  await expect(sheet.getByRole("button", { name: techCopy.notHome.confirm.no })).toBeFocused();
  expect(await axeViolations(page)).toEqual([]);

  // A mis-tap is undone with one tap, and nothing was sent.
  await sheet.getByRole("button", { name: techCopy.notHome.confirm.no }).click();
  await expect(sheet).toBeHidden();
  expect(fake.writes.filter((write) => write.path.endsWith("/no-show"))).toHaveLength(0);

  await close.click();
  await page.getByRole("dialog").getByRole("button", { name: techCopy.notHome.confirm.yes }).click();

  // The close: the evidence ops rule on, as the prototype lists it.
  const noShow = techCopy.closeOut.noShow;
  await expect(page.getByRole("heading", { level: 1, name: techCopy.closeOut.titles.no_show })).toBeVisible();
  const evidence = page.locator("dl").first();
  await expect(evidence.locator("dt")).toHaveText([
    noShow.checkedIn,
    noShow.waited,
    noShow.whatsApp,
    noShow.call,
    noShow.doorPhoto,
  ]);
  await expect(evidence.locator("dd").first()).toHaveText(/^\d{1,2}:\d{2}\s[ap]m · 40\sm away$/);
  await expect(evidence.locator("dd").nth(3)).toHaveText(noShow.noAnswer);
  await expect(evidence.locator("dd").nth(4)).toHaveText(/^Taken \d{1,2}:\d{2}\s[ap]m$/);
  await expect.poll(() => fake.writes.filter((write) => write.path.endsWith("/no-show")).length).toBe(1);
  expect(await axeViolations(page)).toEqual([]);
});

// A no-show once carried nothing of the door: no note, and no photograph to settle a dispute with.
test("sends a note and the door's photograph with the close, the photograph up first", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.waitLeftMs = 1_000;
  fake.reminderDelivered = new Date().toISOString();
  await arrive(page);

  await page.getByLabel(door.note).fill("Rang twice; the gate was locked.");
  await gatherEvidence(page);
  expect(await axeViolations(page)).toEqual([]);

  const close = page.getByRole("button", { name: door.close });
  await expect(close).toBeEnabled({ timeout: 10_000 });
  await close.click();
  await page.getByRole("dialog").getByRole("button", { name: techCopy.notHome.confirm.yes }).click();
  await expect.poll(() => fake.writes.filter((write) => write.path.endsWith("/no-show")).length).toBe(1);
  const sent = fake.writes.find((write) => write.path.endsWith("/no-show"))?.body;
  expect(sent).toEqual({ note: "Rang twice; the gate was locked.", door_photo: fake.doorPhotos[0] });
});

test("a no-show the API refuses as early stays open at the door, and never reads as done", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.waitLeftMs = 1_000;
  fake.tooEarly = true;
  await arrive(page);
  await gatherEvidence(page);

  const close = page.getByRole("button", { name: door.close });
  await expect(close).toBeEnabled({ timeout: 10_000 });
  await close.click();
  await page.getByRole("dialog").getByRole("button", { name: techCopy.notHome.confirm.yes }).click();

  // The phone's clock ran ahead of ours: nothing was recorded, and the screen says so.
  await expect(page.getByText(door.early)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/jobs/${JOB_ID}/door$`));
  expect(fake.writes.filter((write) => write.path.endsWith("/no-show"))).toHaveLength(0);

  // And the close-out, opened by hand, does not claim the job was done.
  await page.goto(`/jobs/${JOB_ID}/done`);
  await expect(page.getByRole("heading", { level: 1, name: techCopy.closeOut.titles.closed })).toHaveCount(0);
  await expect(page.getByText(techCopy.closeOut.notClosed)).toBeVisible();

  // Nor does Today's head call it a failed upload: it is tried again when its time comes.
  await page.goto("/");
  await expect(page.getByText(techCopy.today.sync.synced)).toBeVisible();
  await expect(page.getByText(/uploads? failed$/)).toHaveCount(0);
});

test("a no-show answered Yes on a visit ops have moved closes nothing, and says so", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.waitLeftMs = 1_000;
  await arrive(page);
  await gatherEvidence(page);
  const close = page.getByRole("button", { name: door.close });
  await expect(close).toBeEnabled({ timeout: 10_000 });
  await close.click();
  const question = page.getByRole("dialog", { name: techCopy.notHome.confirm.title });
  await expect(question).toBeVisible();
  fake.movedTo = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
  await question.getByRole("button", { name: techCopy.notHome.confirm.yes }).click();

  await expect(page).toHaveURL(new RegExp(`/jobs/${JOB_ID}/done$`));
  await expect(page.getByText(techCopy.closeOut.notClosed)).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: "Ops moved this job to " })).toBeVisible();
  expect(fake.writes.filter((write) => write.path.endsWith("/no-show"))).toHaveLength(0);
});

test("holds the job and the door within a phone's width in Hindi, with the text at 130%", async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem("mm-tech-language", "hi");
  });
  const fake = await fakeTech(page);
  fake.waitLeftMs = 60_000;
  await atTheDoor(page);
  const sizes = [360, 390].map((width) => ({ width, zoom: 1.3 }));
  await page.goto(`/jobs/${JOB_ID}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  for (const size of sizes) await holds(page, size, `the job at ${named(size)}`);
  await foot(page).click();
  await expect(page).toHaveURL(new RegExp(`/jobs/${JOB_ID}/door$`));
  await expect(page.getByRole("listitem")).toHaveCount(3);
  for (const size of sizes) await holds(page, size, `the door at ${named(size)}`);
});

test("a phone that lost its copy of the check-in still counts the wait at the door", async ({ page }) => {
  const fake = await fakeTech(page);
  // Checked in on another store — the browser, before the app was installed — a minute and more ago.
  const checkedIn = new Date(Date.now() - 16 * 60_000);
  fake.progress = {
    ...fake.progress,
    checked_in_at: checkedIn.toISOString(),
    wait_ends_at: new Date(checkedIn.getTime() + 15 * 60_000).toISOString(),
    distance_m: 40,
  };
  await page.goto(`/jobs/${JOB_ID}`);
  await expect(foot(page)).toHaveText(techCopy.job.atTheDoor);
  await foot(page).click();

  await expect(page.getByText(/^No signal/)).toHaveCount(0);
  await expect(page.getByText("15:00")).toBeVisible();

  // The call is kept though the phone holds no check-in of its own, and with the photograph the close opens.
  await gatherEvidence(page);
  await expect(page.getByRole("button", { name: door.close })).toBeEnabled();
});

test("with no signal the wait still counts from the tap, and says what closing needs", async ({ page, context }) => {
  const fake = await fakeTech(page);
  // Booked for an hour ago, so the wait counts from the tap whatever the time of day the test runs.
  fake.startsAt = new Date(Date.now() - 60 * 60_000).toISOString();
  await atTheDoor(page);
  await page.goto(`/jobs/${JOB_ID}`);
  await expect(page.getByRole("button", { name: techCopy.notHome.arrived.action })).toBeVisible();

  // The basement.
  fake.online = false;
  await context.setOffline(true);
  await page.getByRole("button", { name: techCopy.notHome.arrived.action }).click();

  await expect(page.getByRole("heading", { level: 1, name: door.title })).toBeVisible();
  await expect(page.getByText(/^0:0\d$/)).toBeVisible();
  await expect(page.getByText(door.fromTap)).toBeVisible();
  // Ours has to hold the check-in for the wait as well (ADR 0065), so the close waits for signal.
  await expect(page.getByRole("button", { name: door.close })).toBeDisabled();

  // Signal back: the check-in lands, and At the door stays open through it.
  fake.online = true;
  await context.setOffline(false);
  await expect.poll(() => fake.writes.filter((write) => write.path.endsWith("/checkin")).length).toBe(1);
  await expect(page.getByText(door.fromTap)).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: door.title })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/jobs/${JOB_ID}/door$`));
});

test("a started job offers only its next step: no check-in, no door, no second Start visit", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.progress = {
    ...fake.progress,
    checked_in_at: new Date(Date.now() - 20 * 60_000).toISOString(),
    wait_ends_at: new Date(Date.now() - 5 * 60_000).toISOString(),
    distance_m: 40,
    started_at: new Date(Date.now() - 10 * 60_000).toISOString(),
    steps_done: ["before_photos"],
  };
  await page.goto(`/jobs/${JOB_ID}`);

  await expect(foot(page)).toHaveText(techCopy.job.continueJob);
  await expect(page.getByRole("button", { name: techCopy.job.atTheDoor })).toHaveCount(0);
  await expect(page.getByRole("button", { name: techCopy.job.start })).toHaveCount(0);
  await expect(page.getByRole("button", { name: techCopy.notHome.arrived.action })).toHaveCount(0);
  await expect(page.getByText(techCopy.job.states.inProgress)).toBeVisible();

  // At the door, opened by hand, goes back to the job: the visit is under way.
  await page.goto(`/jobs/${JOB_ID}/door`);
  await expect(page).toHaveURL(new RegExp(`/jobs/${JOB_ID}$`));
  await foot(page).click();
  await expect(page.getByRole("heading", { level: 1, name: techCopy.steps.titles.checklist })).toBeVisible();
});

test("a closed job reads as closed, with View summary", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.progress = {
    ...fake.progress,
    checked_in_at: new Date(Date.now() - 90 * 60_000).toISOString(),
    started_at: new Date(Date.now() - 80 * 60_000).toISOString(),
    steps_done: ["before_photos", "checklist", "consumables", "after_photos", "outcome"],
    outcome: "done",
  };
  await page.goto(`/jobs/${JOB_ID}`);

  // No band above the map, as the prototype draws it: View summary is the sign it closed.
  await expect(page.getByText(/^Closed out · /)).toHaveCount(0);
  await expect(page.getByRole("button", { name: techCopy.job.continueJob })).toHaveCount(0);
  await page.getByRole("button", { name: techCopy.job.viewSummary }).click();
  await expect(page.getByRole("heading", { level: 1, name: techCopy.closeOut.titles.closed })).toBeVisible();
  await expect(page.getByText(techCopy.closeOut.sub("Rohit M.", "service visit", "done"))).toBeVisible();
});

test("tomorrow’s job shows its day, and cannot be checked in to today", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.tomorrow = true;
  await atTheDoor(page);
  await page.goto(`/jobs/${TOMORROW_JOB_ID}`);

  await expect(page.getByText(/^Tomorrow · Arrive 10:00\sam to 10:30\sam · service visit · no charge$/)).toBeVisible();
  await expect(page.getByText(techCopy.job.notToday.tomorrow)).toBeVisible();
  await expect(page.getByRole("button", { name: techCopy.notHome.arrived.action })).toHaveCount(0);
  await expect(page.getByRole("button", { name: techCopy.job.start })).toHaveCount(0);
});

test("walks the steps of a service visit and closes it out", async ({ page }) => {
  const fake = await fakeTech(page);
  await arrive(page);
  await page.getByRole("button", { name: techCopy.job.start }).click();

  // Step 1: the before set.
  await expect(page.getByRole("heading", { level: 1, name: techCopy.capture.before })).toBeVisible();
  const capture = page.getByRole("button", { name: techCopy.capture.take });
  await expect(capture).toBeEnabled();
  for (let angle = 1; angle <= 5; angle += 1) {
    await capture.click();
    await expect(page.getByText(shots(angle), { exact: true })).toBeVisible();
  }
  await page.getByRole("button", { name: techCopy.capture.finish, exact: true }).click();

  // Step 2: the guided tasks, one a screen, each passed by Next task.
  await expect(page.getByRole("heading", { level: 1, name: techCopy.steps.titles.checklist })).toBeVisible();
  await expect(stepAction(page)).toHaveText(techCopy.visit.nextTask);
  await throughTheTasks(page);
  expect(await axeViolations(page)).toEqual([]);
  await stepAction(page).click();

  // Step 3: the consumables' steppers, no keyboard anywhere.
  await expect(page.getByRole("heading", { level: 1, name: techCopy.steps.titles.consumables })).toBeVisible();
  await expect(page.locator("input")).toHaveCount(0);
  await page.getByRole("button", { name: "One more tape strips" }).click();
  await page.getByRole("button", { name: "One more tape strips" }).click();
  await stepAction(page).click();

  // Step 4: the after set. A service visit has no piece step; the API leaves it out.
  await expect(page.getByRole("heading", { level: 1, name: techCopy.capture.after })).toBeVisible();
  await expect(capture).toBeEnabled();
  for (let angle = 1; angle <= 5; angle += 1) {
    await capture.click();
    await expect(page.getByText(shots(angle), { exact: true })).toBeVisible();
  }
  await page.getByRole("button", { name: techCopy.capture.finish, exact: true }).click();

  // Step 5: the outcome, with nothing chosen for them.
  await expect(page.getByRole("heading", { level: 1, name: techCopy.steps.titles.outcome })).toBeVisible();
  await expect(page.getByText(techCopy.steps.outcome.choose, { exact: true })).toBeVisible();
  await expect(stepAction(page)).toBeDisabled();
  await page.getByRole("radio", { name: techCopy.steps.outcome.partial, exact: true }).click();
  await expect(page.getByText(techCopy.steps.outcome.pickReason, { exact: true })).toBeVisible();
  await expect(stepAction(page)).toBeDisabled();
  await page.getByRole("button", { name: "Client stopped it partway" }).click();
  await stepAction(page).click();

  // The close-out.
  await expect(page.getByText(techCopy.closeOut.sub("Rohit M.", "service visit", "partly done"))).toBeVisible();
  await expect(page.getByText(techCopy.closeOut.duration)).toBeVisible();
  await expect(page.getByText(techCopy.closeOut.paymentRow)).toBeVisible();
  await expect(page.getByText(techCopy.badges.prepaid, { exact: true })).toBeVisible();
  // The next job, its client and the drive there, with the way to Today and to its door.
  const next = page.getByRole("region", { name: techCopy.closeOut.next.title });
  await expect(next).toContainText("11:30 am · Vikram S.");
  await expect(next).toContainText(techCopy.closeOut.next.drive(20));
  await expect(page.getByRole("button", { name: techCopy.closeOut.next.today })).toBeVisible();
  // A visit left partly done asks how to finish it.
  await expect(page.getByRole("region", { name: techCopy.closeOut.finish.title })).toBeVisible();

  const sent = fake.writes.map((write) => write.path.replace(`/api/tech/jobs/${JOB_ID}`, ""));
  expect(sent).toEqual(["/checkin", "/start", "/photos", "/checklist", "/consumables", "/photos", "/outcome"]);
  expect(fake.writes.at(-1)?.body).toEqual({ outcome: "partial", reason: "client_stopped_it" });
  expect(new Set(fake.writes.map((write) => write.startsAt)).size).toBe(1);

  expect(await axeViolations(page)).toEqual([]);
});

test.describe("on a 360 × 640 phone", () => {
  test.use({ viewport: { width: 360, height: 640 } });

  test("keeps Check in, then Start visit, at the foot of a long screen, its head in view", async ({ page }) => {
    const fake = await fakeTech(page);
    fake.pieces = [ROHITS_PIECE];
    fake.lastVisit = true;
    await atTheDoor(page);
    await page.goto(`/jobs/${JOB_ID}`);

    await expect(foot(page)).toHaveText(techCopy.notHome.arrived.action);
    await expect(foot(page)).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("heading", { level: 1, name: "Rohit M." })).toBeInViewport({ ratio: 1 });
    // Only the body scrolls, between the head and the foot: never the page.
    expect(await pageScrolls(page)).toBe(false);

    await foot(page).click();
    await expect(page.getByRole("heading", { level: 1, name: door.title })).toBeInViewport({ ratio: 1 });
    await expect(foot(page)).toHaveText(techCopy.job.start);
    await expect(foot(page)).toBeInViewport({ ratio: 1 });
    expect(await pageScrolls(page)).toBe(false);
  });
});

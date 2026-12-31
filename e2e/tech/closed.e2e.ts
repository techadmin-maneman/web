// Closed (docs/decisions/0246-closed-and-sent-back.md): the heading by result, a one visit's payment link texted again
// from it, and a visit left partly done asking ops for a time to finish.

import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { card, JOB_ID, jobsToday, todayInIndia } from "./fixtures.ts";
import { fakeTech, type Fake } from "./fake-tech.ts";
import { errorColour, stepAction, startedThrough, writesTo } from "./steps-fixtures.ts";
import type { Locator, Page } from "@playwright/test";
import { SECOND_TAPS, tapTwice } from "../tap-twice.ts";
import * as techCopy from "../../apps/tech/src/content.ts";

const { closeOut, steps } = techCopy;

test("a one visit's unpaid link is texted again from the close", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.type = "consultation";
  fake.oneVisit = true;
  fake.clientChoice = { product: "natural" };
  fake.paymentLink = { url: "https://rzp.io/i/made", paid: false, closed: false };
  startedThrough(fake, "before_photos", "profile", "piece", "checklist", "consumables", "after_photos", "outcome");
  fake.progress = { ...fake.progress, outcome: "done" };
  await page.goto(`/jobs/${JOB_ID}/done`);

  await expect(page.getByRole("heading", { level: 1, name: closeOut.titles.closed })).toBeVisible();
  const link = page.getByRole("region", { name: closeOut.payment.title });
  await expect(link).toContainText(closeOut.payment.notPaid);
  // The line is in the page before anything is said, so a screen reader hears what is.
  await expect(link.getByRole("status")).toHaveCount(1);
  await expect(link.getByRole("status")).toBeEmpty();
  await link.getByRole("button", { name: closeOut.payment.resend }).click();
  await expect(link.getByRole("status")).toHaveText(closeOut.payment.said.resent);
  expect(writesTo(fake, "resend")).toHaveLength(1);
  expect(await axeViolations(page)).toEqual([]);
});

test("Resend says a link that has closed has, and that ops can send a new one", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.type = "consultation";
  fake.oneVisit = true;
  fake.clientChoice = { product: "natural" };
  fake.paymentLink = { url: "https://rzp.io/i/made", paid: false, closed: false };
  fake.resendOutcome = "closed";
  startedThrough(fake, "before_photos", "profile", "piece", "checklist", "consumables", "after_photos", "outcome");
  fake.progress = { ...fake.progress, outcome: "done" };
  await page.goto(`/jobs/${JOB_ID}/done`);

  const link = page.getByRole("region", { name: closeOut.payment.title });
  await link.getByRole("button", { name: closeOut.payment.resend }).click();
  await expect(link.getByRole("status")).toHaveText(closeOut.payment.said.closed);
  // Nothing more to send from here: the line says the link closed, and Resend goes, its keyboard taken by the line.
  await expect(link).toContainText(closeOut.payment.closed);
  await expect(link.getByRole("button", { name: closeOut.payment.resend })).toHaveCount(0);
  await expect(link.getByRole("status")).toBeFocused();

  // Away and back: the job says the link has closed by now, so nothing offers to send it.
  fake.paymentLink = { url: "https://rzp.io/i/made", paid: false, closed: true };
  await page.getByRole("button", { name: closeOut.next.today, exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goBack();
  await expect(link).toContainText(closeOut.payment.closed);
  await expect(link.getByRole("button", { name: closeOut.payment.resend })).toHaveCount(0);
  await expect(link.getByRole("status")).toHaveText(closeOut.payment.said.closed);
});

test("each answer is told in the line already there, one the same as the last among them", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.type = "consultation";
  fake.oneVisit = true;
  fake.clientChoice = { product: "natural" };
  fake.paymentLink = { url: "https://rzp.io/i/made", paid: false, closed: false };
  startedThrough(fake, "before_photos", "profile", "piece", "checklist", "consumables", "after_photos", "outcome");
  fake.progress = { ...fake.progress, outcome: "done" };
  await page.goto(`/jobs/${JOB_ID}/done`);

  const link = page.getByRole("region", { name: closeOut.payment.title });
  const status = await link.getByRole("status").elementHandle();
  const resend = link.getByRole("button", { name: closeOut.payment.resend });
  // What a screen reader reads: words put into the line, which stays.
  await status.evaluate((line) => {
    const heard: string[] = [];
    Object.assign(window, { heard });
    new MutationObserver((changes) => {
      for (const { addedNodes } of changes) for (const added of addedNodes) heard.push(added.textContent ?? "");
    }).observe(line, { childList: true });
  });
  for (const n of [1, 2]) {
    await resend.click();
    await expect.poll(() => writesTo(fake, "resend").length).toBe(n);
    await expect.poll(() => page.evaluate(() => (window as unknown as { heard: string[] }).heard.length)).toBe(n);
  }
  expect(await page.evaluate(() => (window as unknown as { heard: string[] }).heard)).toEqual([
    closeOut.payment.said.resent,
    closeOut.payment.said.resent,
  ]);
  expect(await status.evaluate((line) => line.isConnected)).toBe(true);
});

test("Resend that finds the link closed after a refused try still hands the keyboard to the line", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.type = "consultation";
  fake.oneVisit = true;
  fake.clientChoice = { product: "natural" };
  fake.paymentLink = { url: "https://rzp.io/i/made", paid: false, closed: false };
  fake.resendRefused = "rate_limited";
  startedThrough(fake, "before_photos", "profile", "piece", "checklist", "consumables", "after_photos", "outcome");
  fake.progress = { ...fake.progress, outcome: "done" };
  await page.goto(`/jobs/${JOB_ID}/done`);

  const link = page.getByRole("region", { name: closeOut.payment.title });
  const resend = link.getByRole("button", { name: closeOut.payment.resend });
  await resend.click();
  await expect(link.getByRole("status")).toHaveText(closeOut.payment.failed.rate_limited);
  fake.resendRefused = null;
  fake.resendOutcome = "closed";
  await resend.click();
  await expect(link.getByRole("status")).toHaveText(closeOut.payment.said.closed);
  await expect(link.getByRole("status")).toBeFocused();
});

test("a visit left partly done asks ops for a time to finish it", async ({ page }) => {
  const fake = await fakeTech(page);
  startedThrough(fake, "before_photos", "checklist", "consumables", "after_photos", "outcome");
  fake.progress = { ...fake.progress, outcome: "partial" };
  await page.goto(`/jobs/${JOB_ID}/done`);

  const finish = page.getByRole("region", { name: closeOut.finish.title });
  await expect(finish.getByRole("group", { name: closeOut.finish.ask }).getByRole("button")).toHaveCount(3);
  await finish.getByRole("button", { name: closeOut.finish.asks.tomorrow_morning }).click();
  await expect(finish.getByRole("status")).toHaveText(closeOut.finish.sent);
  await expect(finish.getByRole("button", { name: closeOut.finish.asks.tomorrow_morning })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(writesTo(fake, "finish-ask").at(-1)?.body).toEqual({ ask: "tomorrow_morning" });
  expect(await axeViolations(page)).toEqual([]);
});

test("a visit closed done asks nothing of the kind", async ({ page }) => {
  const fake = await fakeTech(page);
  startedThrough(fake, "before_photos", "checklist", "consumables", "after_photos", "outcome");
  fake.progress = { ...fake.progress, outcome: "done" };
  await page.goto(`/jobs/${JOB_ID}/done`);

  await expect(page.getByRole("heading", { level: 1, name: closeOut.titles.closed })).toBeVisible();
  await expect(page.getByRole("region", { name: closeOut.finish.title })).toHaveCount(0);
  await expect(page.getByRole("region", { name: closeOut.payment.title })).toHaveCount(0);
});

test("Resend says why the link was not texted, and not sent only where the API says so, until it is", async ({
  page,
  context,
}) => {
  const fake = await fakeTech(page);
  fake.type = "consultation";
  fake.oneVisit = true;
  fake.clientChoice = { product: "natural" };
  fake.paymentLink = { url: "https://rzp.io/i/made", paid: false, closed: false };
  startedThrough(fake, "before_photos", "profile", "piece", "checklist", "consumables", "after_photos", "outcome");
  fake.progress = { ...fake.progress, outcome: "done" };
  await page.goto(`/jobs/${JOB_ID}/done`);
  const link = page.getByRole("region", { name: closeOut.payment.title });

  fake.resendRefused = "rate_limited";
  await link.getByRole("button", { name: closeOut.payment.resend }).click();
  await expect(link.getByRole("status")).toHaveText(closeOut.payment.failed.rate_limited);
  // The link did go today, so its state stands.
  await expect(link.getByText(closeOut.payment.notPaid, { exact: true })).toBeVisible();
  await expect(link.getByRole("status")).toHaveCSS("color", await errorColour(link.getByRole("status")));

  // No signal leaves it too: the text may have gone, and the answer been lost.
  fake.online = false;
  await context.setOffline(true);
  await link.getByRole("button", { name: closeOut.payment.resend }).click();
  await expect(link.getByRole("status")).toHaveText(closeOut.payment.failed.offline);
  await expect(link.getByText(closeOut.payment.notPaid, { exact: true })).toBeVisible();
  await expect(link.getByRole("status")).toHaveCSS("color", await errorColour(link.getByRole("status")));

  // Refused, it was not sent, and the day's limit after that does not say it was.
  fake.online = true;
  await context.setOffline(false);
  for (const code of ["unavailable", "rate_limited"] as const) {
    fake.resendRefused = code;
    await link.getByRole("button", { name: closeOut.payment.resend }).click();
    const why = code === "rate_limited" ? closeOut.payment.failed.rate_limited : closeOut.payment.failed.unknown;
    await expect(link.getByRole("status")).toHaveText(why);
    await expect(link.getByText(closeOut.advance.notSent, { exact: true })).toBeVisible();
    await expect(link.getByText(closeOut.payment.notPaid, { exact: true })).toHaveCount(0);
  }

  // Sent at last, both go back.
  fake.resendRefused = null;
  await link.getByRole("button", { name: closeOut.payment.resend }).click();
  await expect(link.getByRole("status")).toHaveText(closeOut.payment.said.resent);
  await expect(link.getByText(closeOut.payment.notPaid, { exact: true })).toBeVisible();
  await expect(link.getByRole("status")).not.toHaveCSS("color", await errorColour(link.getByRole("status")));
});

test("a way to finish the work ops did not get is said as refused, with its reference, and is not chosen", async ({
  page,
}) => {
  const fake = await fakeTech(page);
  startedThrough(fake, "before_photos", "checklist", "consumables", "after_photos", "outcome");
  fake.progress = { ...fake.progress, outcome: "partial" };
  await page.setViewportSize({ width: 390, height: 664 });
  await page.route("**/finish-ask", (route) =>
    route.fulfill({ status: 409, json: { error: { code: "not_changeable", request_id: "ref12345", fields: [] } } }),
  );
  await page.goto(`/jobs/${JOB_ID}/done`);

  const finish = page.getByRole("region", { name: closeOut.finish.title });
  const ask = finish.getByRole("button", { name: closeOut.finish.asks.tomorrow_morning });
  await ask.click();
  await expect(finish.getByRole("alert")).toContainText(closeOut.finish.failed);
  await expect(finish.getByText("ref12345")).toBeVisible();
  await expect(ask).toHaveAttribute("aria-pressed", "false");
  // On the shortest phone it is read whole, clear of the foot and of the choices.
  const boxOf = async (part: Locator) => (await part.boundingBox()) ?? { y: 0, height: 0 };
  const said = await boxOf(finish.getByRole("alert"));
  const reference = await boxOf(finish.getByText("ref12345"));
  const last = await boxOf(finish.getByRole("button", { name: closeOut.finish.asks.ops_call }));
  const foot = await boxOf(page.getByRole("button", { name: closeOut.next.today, exact: true }));
  expect(reference.y + reference.height).toBeLessThan(foot.y - 16);
  expect(said.y - last.y - last.height).toBeGreaterThanOrEqual(8);
});

test("a way to finish the work chosen with no signal is kept, and goes to ops once there is", async ({
  page,
  context,
}) => {
  const fake = await fakeTech(page);
  startedThrough(fake, "before_photos", "checklist", "consumables", "after_photos", "outcome");
  fake.progress = { ...fake.progress, outcome: "partial" };
  await page.goto(`/jobs/${JOB_ID}/done`);
  const finish = page.getByRole("region", { name: closeOut.finish.title });
  await expect(finish).toBeVisible();

  fake.online = false;
  await context.setOffline(true);
  await finish.getByRole("button", { name: closeOut.finish.asks.ops_call }).click();
  await expect(finish.getByRole("status")).toHaveText(closeOut.finish.saved);
  expect(writesTo(fake, "finish-ask")).toHaveLength(0);

  fake.online = true;
  await context.setOffline(false);
  await expect.poll(() => writesTo(fake, "finish-ask").at(-1)?.body, { timeout: 20_000 }).toEqual({ ask: "ops_call" });
});

// Fit today (ADR 0299): at a plain consultation closed as done, the client going ahead, where the kit holds their piece.
const FIT_ID = "44444444-4444-4444-8444-444444444441";
const OFFER = {
  product: "Mane Man Natural",
  stock_code: "hs_natural_8x10_1b",
  stock_name: "Mane Man Natural 8×10 1B",
  minutes: 120,
  pays_by: "link",
};

// Where the client pays in their app before the fit (ADR 0358), the offer says so.
test("Fit today says the client pays in their app before the fit, where they do", async ({ page }) => {
  const fake = await fakeTech(page);
  const startsAt = new Date(Date.now() + 30 * 60_000).toISOString();
  await page.route(`**/api/tech/jobs/${JOB_ID}/fit-today`, (route) =>
    route.fulfill({ json: { offer: { ...OFFER, pays_by: "app", starts_at: startsAt }, refusal: null } }),
  );
  await closedGoingAhead(page, fake);
  const fit = page.getByRole("region", { name: closeOut.fitToday.title });
  await expect(fit).toContainText(closeOut.fitToday.paysApp);
});

const fitQuestion = (page: Page) => page.getByRole("dialog", { name: `${closeOut.fitToday.title}?` });

/** Books the fit offered, and says yes to its question. */
async function bookIt(page: Page): Promise<void> {
  const book = { name: closeOut.fitToday.action };
  await page.getByRole("region", { name: closeOut.fitToday.title }).getByRole("button", book).click();
  await fitQuestion(page).getByRole("button", book).click();
}

/** The consultation closed on the phone as a technician closes it: the client going ahead, nothing picked on Options. */
async function closedGoingAhead(page: Page, fake: Awaited<ReturnType<typeof fakeTech>>) {
  fake.type = "consultation";
  startedThrough(fake, "before_photos", "checklist", "consumables", "profile");
  await page.goto(`/jobs/${JOB_ID}/outcome`);
  await stepAction(page).click();
  await page.getByRole("radio", { name: techCopy.steps.outcome.yes, exact: true }).click();
  await stepAction(page).click();
  await expect(page.getByRole("heading", { level: 1, name: closeOut.titles.closed })).toBeVisible();
}

test("a consultation closed going ahead offers Fit today with the piece in the kit and what the client pays, and opens the fit", async ({
  page,
}) => {
  const fake = await fakeTech(page);
  const startsAt = new Date(Date.now() + 30 * 60_000).toISOString();
  const posted: string[] = [];
  // Registered after the fake, so it answers first.
  await page.route(`**/api/tech/jobs/${JOB_ID}/fit-today`, (route) => {
    if (route.request().method() === "POST") {
      posted.push(route.request().url());
      return route.fulfill({ status: 201, json: { visit_id: FIT_ID } });
    }
    return route.fulfill({ json: { offer: { ...OFFER, starts_at: startsAt }, refusal: null } });
  });
  await closedGoingAhead(page, fake);

  const fit = page.getByRole("region", { name: closeOut.fitToday.title });
  await expect(fit).toContainText(OFFER.stock_name);
  await expect(fit).toContainText(closeOut.fitToday.paysLink);
  // The Fit row above names the yes alone: the fit may be booked now, not left to ops.
  await expect(page.getByText(closeOut.goingAheadToday(null), { exact: true })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
  await bookIt(page);
  await expect(page).toHaveURL(new RegExp(`/jobs/${FIT_ID}$`));
  expect(posted).toHaveLength(1);
});

test("a booking that did not go through is said in its question, and is tried again there", async ({ page }) => {
  const fake = await fakeTech(page);
  let asked = 0;
  await page.route(`**/api/tech/jobs/${JOB_ID}/fit-today`, (route) => {
    if (route.request().method() === "POST") {
      asked += 1;
      return asked === 1
        ? route.fulfill({ status: 503, json: { error: { code: "unavailable", request_id: "req-fit-3" } } })
        : route.fulfill({ status: 201, json: { visit_id: FIT_ID } });
    }
    const starts = new Date(Date.now() + 30 * 60_000).toISOString();
    return route.fulfill({ json: { offer: { ...OFFER, starts_at: starts }, refusal: null } });
  });
  await closedGoingAhead(page, fake);
  await page.getByRole("button", { name: closeOut.fitToday.action }).click();
  const question = fitQuestion(page);
  await expect(question).toContainText(OFFER.stock_name);
  await expect(question).toContainText(closeOut.fitToday.paysLink);
  await question.getByRole("button", { name: steps.cancel, exact: true }).click();
  await expect(question).toHaveCount(0);
  expect(asked).toBe(0);
  await bookIt(page);
  await expect(question.getByRole("alert")).toHaveText(closeOut.fitToday.failed.unknown);
  await question.getByRole("button", { name: closeOut.fitToday.action }).click();
  await expect(page).toHaveURL(new RegExp(`/jobs/${FIT_ID}$`));
  expect(asked).toBe(2);
});

test("a consultation closed going ahead offers nothing where Fit today is refused, and a refused booking takes the button", async ({
  page,
}) => {
  const fake = await fakeTech(page);
  let offered = false;
  await page.route(`**/api/tech/jobs/${JOB_ID}/fit-today`, (route) => {
    if (route.request().method() === "POST") {
      return route.fulfill({ status: 409, json: { error: { code: "taken", request_id: "req-fit-1" } } });
    }
    const starts = new Date(Date.now() + 30 * 60_000).toISOString();
    return route.fulfill({
      json: offered
        ? { offer: { ...OFFER, starts_at: starts }, refusal: null }
        : { offer: null, refusal: "not_in_kit" },
    });
  });
  await closedGoingAhead(page, fake);
  await expect(page.getByRole("region", { name: closeOut.fitToday.title })).toHaveCount(0);
  // With nothing offered, ops book the fit, as the row says.
  await expect(page.getByText(closeOut.goingAhead(null), { exact: true })).toBeVisible();

  offered = true;
  await page.reload();
  const fit = page.getByRole("region", { name: closeOut.fitToday.title });
  await bookIt(page);
  await expect(fit.getByRole("alert")).toHaveText(closeOut.fitToday.failed.taken);
  // The ending takes the focus from the button it took away, so a reader hears it.
  await expect(fit.locator("[tabindex='-1']")).toBeFocused();
  // Refused for good: no button to try again with, no start to go by, and the row back to ops booking it.
  await expect(fit.getByRole("button", { name: closeOut.fitToday.action })).toHaveCount(0);
  await expect(fit).not.toContainText(OFFER.stock_name);
  await expect(page.getByText(closeOut.goingAhead(null), { exact: true })).toBeVisible();
});

test("a fit booked whose job is still on its way stays said, and the row says the fit is booked", async ({ page }) => {
  const fake = await fakeTech(page);
  let booked = false;
  await page.route(`**/api/tech/jobs/${JOB_ID}/fit-today`, (route) => {
    if (route.request().method() === "POST") {
      booked = true;
      return route.fulfill({ status: 201, json: { visit_id: null } });
    }
    const starts = new Date(Date.now() + 30 * 60_000).toISOString();
    // Once booked, the API offers it no more.
    return route.fulfill({
      json: booked ? { offer: null, refusal: "fit_booked" } : { offer: { ...OFFER, starts_at: starts }, refusal: null },
    });
  });
  await closedGoingAhead(page, fake);
  const fit = page.getByRole("region", { name: closeOut.fitToday.title });
  await bookIt(page);
  await expect(fit.getByRole("status")).toHaveText(closeOut.fitToday.bookedSoon);
  // The write reads the offer again, which is gone: what was said stays.
  await page.waitForTimeout(800);
  await expect(fit.getByRole("status")).toHaveText(closeOut.fitToday.bookedSoon);
  await expect(page.getByText(closeOut.goingAheadBooked(null), { exact: true })).toBeVisible();
});

test("a fit already booked says so, and the row says the fit is booked", async ({ page }) => {
  const fake = await fakeTech(page);
  await page.route(`**/api/tech/jobs/${JOB_ID}/fit-today`, (route) => {
    if (route.request().method() === "POST") {
      return route.fulfill({ status: 409, json: { error: { code: "already_booked", request_id: "req-fit-2" } } });
    }
    const starts = new Date(Date.now() + 30 * 60_000).toISOString();
    return route.fulfill({ json: { offer: { ...OFFER, starts_at: starts }, refusal: null } });
  });
  await closedGoingAhead(page, fake);
  const fit = page.getByRole("region", { name: closeOut.fitToday.title });
  await bookIt(page);
  await expect(fit.getByRole("status")).toHaveText(closeOut.fitToday.alreadyBooked);
  await expect(page.getByText(closeOut.goingAheadBooked(null), { exact: true })).toBeVisible();
});

test("the Fit row waits for the offer rather than say ops book a fit it may book now", async ({ page }) => {
  const fake = await fakeTech(page);
  // The offer answers a second and a half late, as on a slow line at the door.
  await page.route(`**/api/tech/jobs/${JOB_ID}/fit-today`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const starts = new Date(Date.now() + 30 * 60_000).toISOString();
    return route.fulfill({ json: { offer: { ...OFFER, starts_at: starts }, refusal: null } });
  });
  await closedGoingAhead(page, fake);
  // Looked at every fifth of a second while the offer is on its way: never ops to book.
  const opsToBook = page.getByText(closeOut.goingAhead(null), { exact: true });
  for (let look = 0; look < 6; look += 1) {
    expect(await opsToBook.count()).toBe(0);
    await page.waitForTimeout(200);
  }
  await expect(page.getByText(closeOut.goingAheadToday(null), { exact: true })).toBeVisible();
  await expect(page.getByText(closeOut.goingAhead(null), { exact: true })).toHaveCount(0);
});

test("the Fit row says the yes alone while the close is on its way, never ops to book", async ({ page }) => {
  const fake = await fakeTech(page);
  let landed = false;
  // The close reaches the API a second and a half late, as on a slow line; the offer is read from it.
  await page.route(`**/api/tech/jobs/${JOB_ID}/outcome`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.fallback();
    landed = true;
  });
  // And the offer answers a second after that.
  await page.route(`**/api/tech/jobs/${JOB_ID}/fit-today`, async (route) => {
    const starts = new Date(Date.now() + 30 * 60_000).toISOString();
    const answer = landed
      ? { offer: { ...OFFER, starts_at: starts }, refusal: null }
      : { offer: null, refusal: "not_offered" };
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await route.fulfill({ json: answer });
  });
  await closedGoingAhead(page, fake);
  const yes = page.getByText(closeOut.goingAheadToday(null), { exact: true });
  const opsToBook = page.getByText(closeOut.goingAhead(null), { exact: true });
  await expect(yes).toBeVisible();
  // The yes stays on screen, alone, through the close landing and the offer coming: not for one redraw is it gone,
  // or ops asked to book.
  await page.evaluate(
    ([alone, ops]) => {
      const missed: string[] = [];
      Object.assign(window, { missed });
      new MutationObserver(() => {
        const text = document.body.innerText;
        if (!text.includes(alone)) missed.push("yes gone");
        if (text.includes(ops)) missed.push("ops to book");
      }).observe(document.body, { childList: true, subtree: true, characterData: true });
    },
    [closeOut.goingAheadToday(null), closeOut.goingAhead(null)] as const,
  );
  await expect(page.getByRole("region", { name: closeOut.fitToday.title })).toBeVisible({ timeout: 5000 });
  expect(await page.evaluate(() => (window as unknown as { missed: string[] }).missed)).toEqual([]);
  expect(await opsToBook.count()).toBe(0);
  await expect(page.getByText(closeOut.goingAheadToday(null), { exact: true })).toBeVisible();
});

// As a close left the outbox, for one render nothing the screen read had it yet: the close-out said the job wasn't
// closed, then drew itself again.
test("never says the job isn't closed while its close lands", async ({ page }) => {
  const fake = await fakeTech(page);
  let landed = false;
  await page.route(`**/api/tech/jobs/${JOB_ID}/outcome`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.fallback();
    landed = true;
  });
  await closedGoingAhead(page, fake);
  // Every line the screen draws from the close on, however briefly.
  await page.evaluate((line) => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    new MutationObserver(() => {
      if (document.body.innerText.includes(line)) seen.push(line);
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  }, closeOut.notClosed);
  await expect.poll(() => landed, { timeout: 5000 }).toBe(true);
  // The phone reads again what it keeps once the close has left the outbox; a moment covers those reads.
  await page.waitForTimeout(1000);
  await expect(page.getByRole("heading", { level: 1, name: closeOut.titles.closed })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([]);
});

// What a landing writes is kept in the days the phone holds: a day it no longer keeps gets nothing, and the read of
// what the phone heard comes back without the close. The close-out holds it all the same.
test("never says the job isn't closed while its close lands, though the phone no longer keeps its day", async ({
  page,
}) => {
  const fake = await fakeTech(page);
  let landed = false;
  await page.route(`**/api/tech/jobs/${JOB_ID}/outcome`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.fallback();
    landed = true;
  });
  await closedGoingAhead(page, fake);
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const opened = indexedDB.open("mm-tech");
        opened.onerror = () => {
          reject(new Error("the phone's store would not open"));
        };
        opened.onsuccess = () => {
          const clearing = opened.result.transaction("days", "readwrite").objectStore("days").clear();
          clearing.onsuccess = () => {
            opened.result.close();
            resolve();
          };
        };
      }),
  );
  await page.evaluate((line) => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    new MutationObserver(() => {
      if (document.body.innerText.includes(line)) seen.push(line);
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  }, closeOut.notClosed);
  await expect.poll(() => landed, { timeout: 5000 }).toBe(true);
  await page.waitForTimeout(1500);
  await expect(page.getByRole("heading", { level: 1, name: closeOut.titles.closed })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([]);
});

/** Every list and card from here answers as the job stood now, `after` ms on, however it has moved on since. */
async function answersFromNow(page: Page, fake: Fake, { after, cards }: { after: number; cards: number }) {
  const today = todayInIndia();
  const asItStood = structuredClone(fake.progress);
  let asked = 0;
  await page.route(`**/api/tech/jobs/${JOB_ID}`, async (route) => {
    asked += 1;
    if (asked > cards) return route.fallback();
    await new Promise((resolve) => setTimeout(resolve, after));
    return route.fulfill({ json: card(today, asItStood) });
  });
  await page.route(
    (url) => url.pathname === "/api/tech/jobs" && url.searchParams.get("date") === today,
    (route) => route.fulfill({ json: { date: today, jobs: jobsToday(today), settled: true, sent_back: [] } }),
  );
}

/** Closes a service from its outcome, done, with its card and the day read as the close-out opens out of date. */
async function closedMeanwhile(page: Page, late: { after: number; cards: number }) {
  const fake = await fakeTech(page);
  startedThrough(fake, "before_photos", "checklist", "consumables", "after_photos");
  await page.goto(`/jobs/${JOB_ID}/outcome`);
  const done = page.getByRole("radio", { name: techCopy.steps.outcome.done, exact: true });
  await expect(done).toBeVisible();
  await answersFromNow(page, fake, late);
  await done.check();
  await stepAction(page).click();
}

// The close landed while the card the close-out opened with was still out: it said "This job isn't closed yet", and
// went on saying so, since the read after the landing was given that same answer.
test("says the job closed where the card it opened with was asked for before the close landed", async ({ page }) => {
  await closedMeanwhile(page, { after: 900, cards: 1 });
  await expect(page.getByRole("heading", { level: 1, name: closeOut.titles.closed })).toBeVisible();
  await expect(page.getByText(closeOut.notClosed)).toHaveCount(0);
});

test("goes by the close made on this phone where nothing read since says so, and never says otherwise first", async ({
  page,
}) => {
  await page.addInitScript((line) => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    new MutationObserver(() => {
      if (document.body.innerText.includes(line)) seen.push(line);
    }).observe(document, { childList: true, subtree: true, characterData: true });
  }, closeOut.notClosed);
  await closedMeanwhile(page, { after: 0, cards: Infinity });
  const title = page.getByRole("heading", { level: 1, name: closeOut.titles.closed });
  await expect(title).toBeVisible();
  await page.reload();
  await expect(title).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([]);
});

// A job's card that would not load, on the close-out's paper: its reference was drawn in paper's own colour, all but
// unseen on white.
test("says the job's card didn't load with its reference readable, on paper", async ({ page }) => {
  await fakeTech(page);
  await page.route(`**/api/tech/jobs/${JOB_ID}`, (route) =>
    route.fulfill({ status: 500, json: { error: { code: "internal_error", request_id: "1a2b3c4d-5e6f" } } }),
  );
  await page.goto(`/jobs/${JOB_ID}/done`);
  await expect(page.getByText("1a2b3c4d")).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
});

// A close the API refuses stays on the phone, refused: the close-out says the job is not closed.
test("says the job isn't closed once its close is refused", async ({ page }) => {
  const fake = await fakeTech(page);
  await page.route(`**/api/tech/jobs/${JOB_ID}/outcome`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await route.fulfill({
      status: 400,
      json: { error: { code: "invalid_request", request_id: "r-1", fields: ["client_alert"] } },
    });
  });
  await closedGoingAhead(page, fake);
  await expect(page.getByText(closeOut.notClosed)).toBeVisible({ timeout: 5000 });
  // Drawn on the close-out's paper, in the paper's ink: readable, as every check of contrast holds it.
  expect(await axeViolations(page)).toEqual([]);
});

test("a one visit's fit booked for later says ops book it while its close is still on its way", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.type = "first_fit";
  fake.oneVisit = true;
  fake.clientChoice = { product: "natural", fit_later: true };
  startedThrough(fake, "before_photos", "piece", "checklist", "consumables", "profile", "after_photos");
  // The close held on a slow line throughout.
  await page.route(`**/api/tech/jobs/${JOB_ID}/outcome`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 5000));
    await route.fallback().catch(() => undefined);
  });
  await page.goto(`/jobs/${JOB_ID}/outcome`);
  await page.getByRole("radio", { name: techCopy.steps.outcome.done, exact: true }).click();
  await stepAction(page).click();
  await expect(page.getByRole("heading", { level: 1, name: closeOut.titles.closed })).toBeVisible();
  await expect(page.getByText(closeOut.goingAhead("Mane Man Natural"), { exact: true })).toBeVisible({ timeout: 2000 });
});

/** A demo's advance as the card gives it: one may be sent, for 20% of the hair patch recommended. */
const ADVANCE = {
  state: "not_sent" as const,
  hair_system: "Mane Man Natural",
  price: 4_500_000,
  share_percent: 20,
  amount: 900_000,
  hours: 24,
  url: null,
};

// The amount is the server's: the sheet shows its figures, and the ask sends nothing of its own.
test("a demo closed sends an advance link from its own section, after the sheet and one question", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.advance = ADVANCE;
  const asked: (string | null)[] = [];
  const { promise: answered, resolve: answer } = Promise.withResolvers<undefined>();
  await page.route(`**/api/tech/jobs/${JOB_ID}/advance-link`, async (route) => {
    asked.push(route.request().postData());
    await answered;
    await route.fulfill({ json: { outcome: "sent", amount: 900_000 } });
  });
  await closedGoingAhead(page, fake);
  const copy = closeOut.advance;
  const advance = page.getByRole("region", { name: copy.title });
  await expect(advance).toContainText(copy.notSent);
  await advance.getByRole("button", { name: copy.send }).click();

  const sheet = page.getByRole("dialog", { name: copy.sheet.title });
  await expect(sheet).toContainText(`${copy.sheet.system}Mane Man Natural`);
  await expect(sheet).toContainText(`${copy.sheet.advance}Rs. 9,000 incl. GST (20%)`);
  await expect(sheet).toContainText(`${copy.sheet.balance}Rs. 36,000, by link before the fit`);
  await expect(sheet).toContainText(`${copy.sheet.link}Open 24 hours`);
  await expect(sheet).toContainText(copy.sheet.refundable);
  expect(await axeViolations(page)).toEqual([]);
  await sheet.getByRole("button", { name: copy.sheet.send }).click();

  const sure = page.getByRole("dialog", { name: copy.sure.title("Rohit M.", "Rs. 9,000") });
  expect(await axeViolations(page)).toEqual([]);
  await sure.getByRole("button", { name: copy.sheet.send }).click();
  // Still asked while it sends, as Change to a service is, and gone once it has.
  await expect(sure.getByRole("button", { name: closeOut.payment.sending })).toBeVisible();
  answer(undefined);
  await expect(sure).toHaveCount(0);
  await expect(sheet).toHaveCount(0);
  await expect(advance.getByRole("status")).toHaveText(copy.said.sent);
  await expect(advance).toContainText(closeOut.payment.notPaid);
  await expect(advance.getByRole("button", { name: closeOut.payment.resend })).toBeVisible();
  expect(asked).toEqual([null]);
});

test("a send that finds an advance link held already says so aloud, as the section then does", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.advance = ADVANCE;
  const held = { outcome: "open", amount: null };
  await page.route(`**/api/tech/jobs/${JOB_ID}/advance-link`, (route) => route.fulfill({ json: held }));
  await closedGoingAhead(page, fake);
  const copy = closeOut.advance;
  const advance = page.getByRole("region", { name: copy.title });
  await advance.getByRole("button", { name: copy.send }).click();
  await page.getByRole("dialog", { name: copy.sheet.title }).getByRole("button", { name: copy.sheet.send }).click();
  const sure = page.getByRole("dialog", { name: copy.sure.title("Rohit M.", "Rs. 9,000") });
  await sure.getByRole("button", { name: copy.sheet.send }).click();
  await expect(advance.getByRole("status")).toHaveText(copy.said.open);
  // The state's line shows those words already, so the answer is heard and not shown a second time.
  await expect(advance.getByRole("status").locator("span")).toHaveCSS("clip-path", "inset(50%)");
});

test("an advance link is texted again while open, and a new one offered once it has closed", async ({ page }) => {
  const fake = await fakeTech(page);
  // As the API answers an open link: its own figures, and no hours, since none is offered.
  fake.advance = { ...ADVANCE, state: "sent", hours: null, url: "https://rzp.io/i/MMadv957" };
  let outcome = "resent";
  await page.route(`**/api/tech/jobs/${JOB_ID}/advance-link/resend`, (route) => route.fulfill({ json: { outcome } }));
  await closedGoingAhead(page, fake);
  const copy = closeOut.advance;
  const advance = page.getByRole("region", { name: copy.title });
  await advance.getByRole("button", { name: closeOut.payment.resend }).click();
  await expect(advance.getByRole("status")).toHaveText(copy.said.resent);

  // Closed since the card was read: it says so, reads the card again, and a new link may be sent for today's figures.
  outcome = "not_open";
  fake.advance = { ...ADVANCE, state: "closed", amount: 1_000_000, price: 5_000_000 };
  await advance.getByRole("button", { name: closeOut.payment.resend }).click();
  await expect(advance.getByRole("status")).toHaveText(copy.said.not_open);
  await expect(advance).toContainText(closeOut.payment.closed);
  await advance.getByRole("button", { name: copy.sendNew }).click();
  const sheet = page.getByRole("dialog", { name: copy.sheet.title });
  await expect(sheet).toContainText(`${copy.sheet.advance}Rs. 10,000 incl. GST (20%)`);
  await expect(sheet).toContainText(`${copy.sheet.link}Open 24 hours`);
});

test("an advance link that could not be texted again says it was not sent, until one is", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.advance = { ...ADVANCE, state: "sent", hours: null, url: "https://rzp.io/i/MMadv957" };
  let code: string | null = "rate_limited";
  await page.route(`**/api/tech/jobs/${JOB_ID}/advance-link/resend`, (route) =>
    code === null
      ? route.fulfill({ json: { outcome: "resent" } })
      : route.fulfill({ status: code === "rate_limited" ? 429 : 503, json: { error: { code, request_id: "r-1" } } }),
  );
  await closedGoingAhead(page, fake);
  const copy = closeOut.advance;
  const advance = page.getByRole("region", { name: copy.title });
  const resend = advance.getByRole("button", { name: closeOut.payment.resend });
  await resend.click();
  await expect(advance.getByRole("status")).toHaveCSS("color", await errorColour(advance.getByRole("status")));
  await expect(advance.getByText(closeOut.payment.notPaid, { exact: true })).toBeVisible();

  code = "unavailable";
  await resend.click();
  await expect(advance.getByRole("status")).toHaveText(copy.failed.unavailable);
  await expect(advance.getByRole("status")).toHaveCSS("color", await errorColour(advance.getByRole("status")));
  await expect(advance.getByText(copy.notSent, { exact: true })).toBeVisible();

  code = null;
  await resend.click();
  await expect(advance.getByRole("status")).toHaveText(copy.said.resent);
  await expect(advance.getByRole("status")).not.toHaveCSS("color", await errorColour(advance.getByRole("status")));
  await expect(advance.getByText(closeOut.payment.notPaid, { exact: true })).toBeVisible();
});

test("an advance says why none can be sent, and offers nothing, with no hair patch recommended", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.advance = { ...ADVANCE, state: "no_system", hair_system: null, price: null, amount: null };
  await closedGoingAhead(page, fake);
  const advance = page.getByRole("region", { name: closeOut.advance.title });
  await expect(advance).toContainText(closeOut.advance.no_system);
  await expect(advance.getByRole("button")).toHaveCount(0);
});

test("a second tap on what asks sends no advance link", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.advance = ADVANCE;
  let asked = 0;
  await page.route(`**/api/tech/jobs/${JOB_ID}/advance-link`, (route) => {
    asked += 1;
    return route.fulfill({ json: { outcome: "sent", amount: 900_000 } });
  });
  await closedGoingAhead(page, fake);
  const copy = closeOut.advance;
  const sheet = page.getByRole("dialog", { name: copy.sheet.title });
  const sure = page.getByRole("dialog", { name: copy.sure.title("Rohit M.", "Rs. 9,000") });
  for (const after of SECOND_TAPS) {
    await page.getByRole("region", { name: copy.title }).getByRole("button", { name: copy.send }).click();
    await tapTwice(page, sheet.getByRole("button", { name: copy.sheet.send }), after);
    await expect(sure, `${String(after)} ms`).toBeVisible();
    await sure.getByRole("button", { name: copy.sure.no }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  expect(asked).toBe(0);
});

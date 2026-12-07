// The booking form's start times as they load, late or not at all, against a mocked API (./book-fixtures.ts): nothing is
// booked without one (docs/decisions/0370-the-site-books-only-a-start-time.md).

import { axeViolations } from "./a11y.ts";
import { fillAddress } from "./address-form.ts";
import { booking as bookingWords } from "../site/src/content/site.ts";
import { referral } from "../site/src/content/referral.ts";
import {
  answerOpen,
  BOOKED,
  checkPincode,
  CODE,
  continueAndBook,
  fillFirstStep,
  FULL,
  INVITE,
  mockApi,
  OPEN_WINDOWS,
  openDays,
  openForm,
  SERVED,
  startTimes,
  timesShown,
  toAddress,
} from "./book-fixtures.ts";
import { bookWithCode, expect, test, visit } from "./support.ts";

/** Longer than the page ignores taps for as the times come. */
const SETTLED_MS = 800;

// The form drew the morning, the afternoon and the evening to book by until the times loaded, or where they never did.
test("times that fail to load say why, and Continue asks for them again", async ({ page }) => {
  const requests = await mockApi(page);
  let asked = 0;
  let answer: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (answer = resolve));
  // Two askings lost, and a third held until the test lets it go.
  await page.route(OPEN_WINDOWS, async (route) => {
    asked += 1;
    if (asked < 3) return route.abort("internetdisconnected");
    await held;
    return route.fallback();
  });
  await openForm(page);
  const why = page.getByText(referral.errors.network);
  const next = page.getByRole("button", { name: bookingWords.next });
  await expect(why).toBeVisible();
  await expect(startTimes(page).getByRole("radio")).toHaveCount(0);
  expect(await axeViolations(page)).toEqual([]);

  await next.click();
  await expect.poll(() => asked).toBe(2);
  await expect(why).toBeVisible();
  await expect(next).toBeFocused();

  await next.click();
  const waiting = page.getByRole("button", { name: bookingWords.saving });
  await expect(waiting).toBeVisible();
  await expect(why).toHaveCount(0);
  await waiting.click({ force: true });
  answer();
  // The times are shown, not gone past: the one chosen is in sight, above a phone's pinned button.
  const first = startTimes(page).getByRole("radio", { name: "9 am" });
  await expect(first).toBeFocused();
  await expect(first).toBeChecked();
  await expect(page.locator("label", { has: page.getByRole("radio", { name: "9 am" }) })).toBeInViewport({ ratio: 1 });
  await expect(why).toHaveCount(0);
  expect(asked).toBe(3);
  expect(await axeViolations(page)).toEqual([]);

  await page.waitForTimeout(SETTLED_MS);
  await continueAndBook(page);
  await expect(page.getByText(referral.booked.label, { exact: true })).toBeVisible();
  expect(requests[0]?.postDataJSON()).toMatchObject({ starts_at: "2026-10-03T03:30:00.000Z" });
});

test("a Continue pressed while the times load waits for them, and times that never come are given up on", async ({
  page,
}) => {
  await page.clock.install();
  await mockApi(page);
  let asked = 0;
  // Never answered, as when a phone loses its signal after sending.
  await page.route(OPEN_WINDOWS, () => {
    asked += 1;
  });
  await openForm(page);
  await page.getByRole("button", { name: bookingWords.next }).click();
  const waiting = page.getByRole("button", { name: bookingWords.saving });
  await expect(waiting).toBeVisible();
  await waiting.click({ force: true });
  expect(asked).toBe(1);

  await page.clock.runFor(21_000);
  await expect(page.getByText(referral.errors.network)).toBeVisible();
  await expect(page.getByRole("button", { name: bookingWords.next })).toBeVisible();

  // The other plan asks for its own times, and says how it is paid for before they come.
  await page.getByRole("radio", { name: "Consultation and fit" }).check();
  await expect(page.getByText(referral.consultation.plan.oneVisitInAppNote)).toBeVisible();
  await expect(page.getByText(referral.errors.network)).toHaveCount(0);
  expect(asked).toBe(2);
});

// The tap meant for the wait went on past the times as they came, with the day's first one chosen.
test("a second tap as the times come does not go on past them", async ({ page }) => {
  await mockApi(page);
  let answer: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route(OPEN_WINDOWS, async (route) => {
    await held;
    return route.fallback();
  });
  await openForm(page);
  await page.getByRole("button", { name: bookingWords.next }).click();
  const tapped = page.evaluate(
    () =>
      new Promise<string | null>((resolve) => {
        const tapOnceShown = () => {
          if (document.querySelector('input[name="start"]:checked') === null) {
            requestAnimationFrame(tapOnceShown);
            return;
          }
          setTimeout(() => {
            const button = [...document.querySelectorAll<HTMLButtonElement>('form button[type="submit"]')].at(-1);
            button?.click();
            resolve(button?.textContent ?? null);
          }, 150);
        };
        tapOnceShown();
      }),
  );
  answer();
  expect(await tapped).toBe(bookingWords.next);
  await expect(startTimes(page).getByRole("radio", { name: "9 am" })).toBeFocused();
  await expect(page.getByText("Step 2 · Your visit")).toBeVisible();

  await page.waitForTimeout(SETTLED_MS);
  await toAddress(page);
});

// The first asking's failure ended the wait for the second, and said we could not be reached.
test("times asked for again wait for the last asking, whatever an earlier one comes to", async ({ page }) => {
  await mockApi(page);
  let lose: () => void = () => undefined;
  let answer: () => void = () => undefined;
  const lost = new Promise<void>((resolve) => (lose = resolve));
  const held = new Promise<void>((resolve) => (answer = resolve));
  let asked = 0;
  await page.route(OPEN_WINDOWS, async (route) => {
    if (route.request().url().includes("one_visit")) return route.fallback();
    asked += 1;
    if (asked === 1) {
      await lost;
      return route.abort("internetdisconnected");
    }
    await held;
    return route.fallback();
  });
  await openForm(page);
  await page.getByRole("radio", { name: "Consultation and fit" }).check();
  await page.getByRole("radio", { name: "Consultation · 60 minutes" }).check();
  await expect.poll(() => asked).toBe(2);
  await page.getByRole("button", { name: bookingWords.next }).click();
  const failed = page.waitForEvent("requestfailed", (request) => OPEN_WINDOWS.test(request.url()));
  lose();
  await failed;
  await expect(page.getByRole("button", { name: bookingWords.saving })).toBeVisible();
  await expect(page.getByText(referral.errors.network)).toHaveCount(0);
  answer();
  await expect(startTimes(page).getByRole("radio", { name: "9 am" })).toBeFocused();
});

// "That time isn't available. Pick another." stayed, with no times to pick from.
test("after a time is found taken, the other plan's times failing to load say why", async ({ page }) => {
  await mockApi(page, { consultation: { status: 409, body: { error: { code: "taken", request_id: "r" } } } });
  await page.route(OPEN_WINDOWS, (route) =>
    route.request().url().includes("one_visit") ? route.abort("internetdisconnected") : route.fallback(),
  );
  await openForm(page);
  await continueAndBook(page);
  await expect(page.getByText(referral.errors.taken)).toBeVisible();
  await page.getByRole("radio", { name: "Consultation and fit" }).check();
  await expect(page.getByText(referral.errors.network)).toBeVisible();
  await expect(page.getByText(referral.errors.taken)).toHaveCount(0);
});

// Forward goes to the address past a plan changed at the visit, whose times are still loading.
test("an address reached with no time chosen goes back to the visit for one", async ({ page }) => {
  const requests = await mockApi(page);
  let answer: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route(OPEN_WINDOWS, async (route) => {
    if (route.request().url().includes("one_visit")) await held;
    return route.fallback();
  });
  await openForm(page);
  await toAddress(page);
  await fillAddress(page);
  await page.goBack();
  await page.getByRole("radio", { name: "Consultation and fit" }).check();
  await expect(startTimes(page).getByRole("radio")).toHaveCount(0);
  await page.goForward();
  // It waits here; tapped twice, it still goes back one step.
  await page.getByRole("button", { name: referral.consultation.submitOneVisit }).dblclick();
  await expect(page.getByRole("button", { name: bookingWords.saving })).toBeVisible();
  await expect(page.getByText("Step 3 · Your address")).toBeVisible();
  answer();
  await expect(page.getByText("Step 2 · Your visit")).toBeVisible();
  await expect(startTimes(page).getByRole("radio", { name: "9 am" })).toBeFocused();
  expect(requests).toHaveLength(0);
});

// Forward during a wait left Book doing nothing, and a load that failed after it had gone back said why out of sight.
test("an address with no time says why there, and asks again, through Back and Forward", async ({ page }) => {
  await mockApi(page);
  let asked = 0;
  let lose: () => void = () => undefined;
  const lost = new Promise<void>((resolve) => (lose = resolve));
  // The plan chosen and Book each lost, then Continue's held until the test loses it, then Book's answered.
  await page.route(OPEN_WINDOWS, async (route) => {
    if (!route.request().url().includes("one_visit")) return route.fallback();
    asked += 1;
    if (asked === 3) await lost;
    return asked < 4 ? route.abort("internetdisconnected") : route.fallback();
  });
  await openForm(page);
  await toAddress(page);
  await page.goBack();
  await page.getByRole("radio", { name: "Consultation and fit" }).check();
  const why = page.getByText(referral.errors.network);
  await expect(why).toBeVisible();
  await page.goForward();
  const book = page.getByRole("button", { name: referral.consultation.submitOneVisit });
  await book.click();
  await expect.poll(() => asked).toBe(2);
  await expect(why).toBeInViewport();
  await expect(book).toBeFocused();

  await page.goBack();
  await page.getByRole("button", { name: bookingWords.next }).click();
  await expect(page.getByRole("button", { name: bookingWords.saving })).toBeVisible();
  await page.goForward();
  lose();
  await expect(why).toBeVisible();
  await book.click();
  await expect(startTimes(page).getByRole("radio", { name: "9 am" })).toBeFocused();
  expect(asked).toBe(4);
});

// The page opens at the address again, with the day's first time chosen for a visitor who may have chosen another.
test("a reload at the address goes back to the visit for the time before it books", async ({ page }) => {
  const requests = await mockApi(page);
  await openForm(page);
  await toAddress(page);
  await page.reload();
  await fillAddress(page);
  // The second of two taps on Book lands on Continue, in its place, as the visit opens.
  const secondTap = page.evaluate(
    () =>
      new Promise<string | null>((resolve) => {
        const tap = () => {
          const button = [...document.querySelectorAll<HTMLButtonElement>('form button[type="submit"]')].at(-1);
          button?.click();
          resolve(button?.textContent ?? null);
        };
        addEventListener("popstate", () => setTimeout(tap, 100), { once: true });
      }),
  );
  await page.getByRole("button", { name: referral.consultation.submit }).click();
  expect(await secondTap).toBe(bookingWords.next);
  await expect(startTimes(page).getByRole("radio", { name: "9 am" })).toBeFocused();
  expect(requests).toHaveLength(0);

  await page.getByRole("button", { name: bookingWords.next }).click();
  await page.getByRole("button", { name: referral.consultation.submit }).click();
  await expect(page.getByText(referral.booked.label, { exact: true })).toBeVisible();
  expect(requests[0]?.postDataJSON()).toMatchObject({ starts_at: "2026-10-03T03:30:00.000Z" });
});

// Continue goes with nothing to go on to, and would take the focus with it.
test("with nothing open, a wait for the times ends at the line that says so", async ({ page }) => {
  await mockApi(page);
  let answer: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (answer = resolve));
  await answerOpen(page, () => openDays({}, FULL));
  await page.route(OPEN_WINDOWS, async (route) => {
    await held;
    return route.fallback();
  });
  await openForm(page);
  await page.getByRole("button", { name: bookingWords.next }).click();
  answer();
  await expect(page.getByText(referral.consultation.noneOpen)).toBeFocused();
  await expect(page.getByRole("button", { name: bookingWords.saving })).toHaveCount(0);
});

// Three or more fields marked are counted by the button, where the line would be.
test("on an invite with its fields marked, times that fail to load still say why", async ({ page }) => {
  await mockApi(page);
  await page.route(`**/api/r/${CODE}`, (route) => route.fulfill({ json: INVITE }));
  await page.route(OPEN_WINDOWS, (route) =>
    route.request().url().includes("one_visit") ? route.abort("internetdisconnected") : route.fallback(),
  );
  await visit(page, `/r/${CODE}`);
  await checkPincode(page, SERVED.pincode);
  await timesShown(page);
  await page.getByRole("button", { name: referral.consultation.submit }).click();
  const marked = page.getByText(/^Check the \d fields/);
  await expect(marked).toBeVisible();
  await page.getByRole("radio", { name: "Consultation and fit" }).check();
  await expect(page.getByText(referral.errors.network)).toBeVisible();
  await expect(marked).toHaveCount(0);
});

// The invite's form asks for everything at once, so its button is pressed with everything filled in.
test("on an invite, Book before the times load sends no code, says why, and shows the times once they come", async ({
  page,
}) => {
  await mockApi(page);
  await page.route(`**/api/r/${CODE}`, (route) => route.fulfill({ json: INVITE }));
  const sent: string[] = [];
  let booking: unknown = null;
  // An invite takes no discount code.
  const { discount_code: _, ...booked } = BOOKED;
  await page.route(`**/api/r/${CODE}/consultation`, (route) => {
    booking = route.request().postDataJSON();
    return route.fulfill({ status: 201, json: booked });
  });
  page.on("request", (request) => {
    if (request.method() === "POST") sent.push(new URL(request.url()).pathname);
  });
  let reachable = false;
  await page.route(OPEN_WINDOWS, (route) => (reachable ? route.fallback() : route.abort("internetdisconnected")));
  await visit(page, `/r/${CODE}`);
  await checkPincode(page, SERVED.pincode);
  await fillAddress(page);
  await fillFirstStep(page);
  const book = page.getByRole("button", { name: referral.consultation.submit });
  await book.click();
  await expect(page.getByText(referral.errors.network)).toBeVisible();
  await expect(startTimes(page).getByRole("radio")).toHaveCount(0);

  reachable = true;
  await book.click();
  await expect(page.getByRole("radio", { name: "9 am" })).toBeFocused();
  await expect(page.getByText(referral.errors.network)).toHaveCount(0);
  expect(sent.filter((path) => path.startsWith("/api/"))).not.toContain("/api/number-code");
  expect(booking).toBeNull();

  await page.waitForTimeout(SETTLED_MS);
  await bookWithCode(page);
  await expect(page.getByText(referral.booked.label, { exact: true })).toBeVisible();
  expect(booking).toMatchObject({ starts_at: "2026-10-03T03:30:00.000Z" });
});

// The questions a booking asks on the site's booked page (docs/decisions/0395-the-questions-once-booked.md), against a
// mocked API (./book-fixtures.ts): their line, their page, the answers sent, and the way on into the app. What is asked
// of whom, and what is kept, are test/worker/site/booked-questions.test.ts's; e2e/book-api.e2e.ts answers them for real.

import type { Locator, Page, Request } from "@playwright/test";
import { axeViolations } from "./a11y.ts";
import {
  bookHere,
  BOOKED,
  CODE,
  checkPincode,
  INVITE,
  mockApi,
  SERVED,
  timesShown,
  type Answer,
  AGREE_TERMS,
} from "./book-fixtures.ts";
import { fillAddress } from "./address-form.ts";
import {
  bookWithCode,
  consentGranted,
  expect,
  expectNoPointerOn,
  expectNothingPersonalSent,
  recordedOnward,
  test,
  usageEvents,
  visit,
} from "./support.ts";
import * as siteCopy from "../site/src/content/site.ts";
import { referral } from "../site/src/content/referral.ts";

const copy = referral.questions;
const TOKEN = "a-booking's-own-token";
/** --error-on-ink (packages/brand/tokens.css). */
const ERROR_ON_INK = "rgb(224, 145, 127)";
const EVERYTHING = { token: TOKEN, stage: true, remedies: true, skin: true };

/** The booking answered with what it asks, and the app's origin kept on a page of its own; returns the bookings sent. */
async function asking(page: Page, questions: object = EVERYTHING): Promise<Request[]> {
  await page.route(/^http:\/\/app\.localhost:\d+\//, (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><title>App</title>" }),
  );
  return mockApi(page, { consultation: { status: 201, body: { ...BOOKED, questions } } });
}

/** The answers' calls, each answered in turn by `answers`, the last for every call after it. */
async function answersTaken(page: Page, answers: readonly Answer[] = [{ status: 204, body: null }]) {
  const sent: unknown[] = [];
  await page.route("**/api/hair-questions", (route) => {
    sent.push(route.request().postDataJSON());
    const answer = answers[Math.min(sent.length, answers.length) - 1] ?? { status: 204, body: null };
    return answer.status === 204
      ? route.fulfill({ status: 204 })
      : route.fulfill({ status: answer.status, json: answer.body });
  });
  return sent;
}

/** The sign-in the proved number goes into the app with. */
async function signsIn(page: Page): Promise<unknown[]> {
  const handedOver: unknown[] = [];
  await page.route("**/api/number-code/sign-in", (route) => {
    handedOver.push(route.request().postDataJSON());
    const body = { challenge_id: "3f2b8c1e-9a4d-4e7b-8c2a-1d5e6f7a8b9c", code: "123456" };
    return route.fulfill({ status: 201, json: body });
  });
  return handedOver;
}

const booked = (page: Page) => page.getByText(referral.booked.label, { exact: true });
const row = (page: Page) => page.getByRole("button", { name: new RegExp(copy.row) });
const heading = (page: Page) => page.getByRole("heading", { level: 1, name: copy.title });
const stage = (page: Page, name: string | RegExp) =>
  page.getByRole("radiogroup", { name: copy.stage }).getByRole("radio", { name });
const remedy = (page: Page, name: string) =>
  page.getByRole("group", { name: copy.remedies }).getByRole("button", { name, exact: true });
const skin = (page: Page) => page.getByRole("textbox", { name: copy.skin });
const send = (page: Page) => page.getByRole("button", { name: copy.send, exact: true });
const thanks = (page: Page) => page.getByText(copy.thanks);

/** Booked on /book, and the questions opened from the confirmation's line. */
async function openQuestions(page: Page): Promise<void> {
  await bookHere(page);
  await row(page).click();
  await expect(heading(page)).toBeFocused();
}

// A request still passing through when a test ends is let go, rather than failing the test it outlived.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("a booking stays to ask its questions, marks what Send waits for, and thanks for the answers", async ({
  page,
}) => {
  await asking(page);
  const handedOver = await signsIn(page);
  const sent = await answersTaken(page);
  await bookHere(page);
  await expect(booked(page)).toBeVisible();
  await expect(page.getByText(copy.rowMeta)).toBeVisible();
  expect(handedOver, "the page went on into the app before it asked").toEqual([]);
  expect(await axeViolations(page)).toEqual([]);

  await row(page).click();
  await expect(heading(page)).toBeFocused();
  expect(await page.evaluate(() => globalThis.scrollY)).toBe(0);
  await expect(booked(page)).toHaveCount(0);

  await send(page).click();
  await expect(page.getByText(copy.missed.stage)).toBeInViewport({ ratio: 1 });
  await expect(page.getByText(copy.missed.remedies)).toBeVisible();
  await expect(page.getByRole("radiogroup", { name: copy.stage })).toHaveAccessibleDescription(copy.missed.stage);
  await expect(stage(page, /Stage\sIII/)).toBeFocused();
  await expect(stage(page, /Stage\sIII/)).toBeInViewport();
  expect(await axeViolations(page)).toEqual([]);
  await stage(page, /Stage\sIV/).check();
  await expect(page.getByText(copy.missed.stage)).toHaveCount(0);
  await send(page).click();
  await expect(page.getByText(copy.missed.remedies)).toBeInViewport({ ratio: 1 });
  await expect(remedy(page, copy.remedyNames.none)).toBeFocused();
  await remedy(page, copy.remedyNames.minoxidil).click();
  await expect(page.getByText(copy.missed.remedies)).toHaveCount(0);
  await remedy(page, copy.remedyNames.transplant).click();
  await skin(page).fill("  Allergic to latex  ");
  expect(sent).toEqual([]);

  await send(page).click();
  await expect(thanks(page)).toBeFocused();
  await expect(booked(page)).toBeVisible();
  await expect(row(page)).toHaveCount(0);
  expect(await axeViolations(page)).toEqual([]);
  expect(sent).toEqual([
    {
      token: TOKEN,
      norwood_stage: "IV",
      remedies: ["minoxidil", "transplant"],
      skin_and_allergies: "Allergic to latex",
    },
  ]);
});

/** Whether the whole of `shown` is on the screen with nothing drawn over it. */
const uncovered = (shown: Locator) =>
  shown.evaluate((element) => {
    const { left, top, bottom, width } = element.getBoundingClientRect();
    if (top < 0 || bottom > innerHeight) return false;
    return [top + 2, bottom - 2].every((y) => {
      const seen = document.elementFromPoint(left + width / 2, y);
      return seen !== null && element.contains(seen);
    });
  });

/** Open the app, and the way back to the site, as a phone draws it. */
const waysOn = (page: Page) => [
  page.getByRole("link", { name: referral.booked.app }),
  page.locator("main").getByRole("link", { name: referral.booked.back }).filter({ visible: true }),
];

test("a short phone opens the confirmation at its top, and comes back from the questions to its thanks", async ({
  page,
}) => {
  test.skip((page.viewportSize()?.width ?? 0) > 760, "a laptop shows the panel whole");
  await page.setViewportSize({ width: 375, height: 553 });
  await asking(page);
  await answersTaken(page);
  await bookHere(page);
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  expect(await page.evaluate(() => globalThis.scrollY)).toBe(0);

  // The text at 130% besides, where the page is at its tallest.
  await page.setViewportSize({ width: 360, height: 740 });
  await page.evaluate(() => {
    document.documentElement.style.setProperty("zoom", "1.3");
  });
  await row(page).click();
  await expect(heading(page)).toBeFocused();
  await page.goBack();
  await expect(row(page)).toBeFocused();
  await expect.poll(() => uncovered(row(page))).toBe(true);
  await row(page).click();
  await stage(page, /Stage\sIV/).check();
  await remedy(page, copy.remedyNames.none).click();
  await send(page).click();
  await expect(thanks(page)).toBeFocused();
  await expect.poll(() => uncovered(thanks(page))).toBe(true);
});

test.describe("while the cookie bar asks", () => {
  test.use({ consentBarAsks: true });

  test("the ways on and Send scroll clear of it", async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) > 760, "a phone’s foot is where they meet");
    await page.setViewportSize({ width: 360, height: 640 });
    await visit(page, "/book?state=booked");
    const bar = page.getByRole("region", { name: siteCopy.consentBar.label });
    await expect(bar).toBeVisible();
    /** How far `last` ends above the bar, with the page scrolled to its foot. */
    const clear = async (last: Locator) => {
      await page.mouse.wheel(0, 2000);
      const [foot, over] = [await last.boundingBox(), await bar.boundingBox()];
      return (over?.y ?? 0) - ((foot?.y ?? 0) + (foot?.height ?? 0));
    };
    for (const way of waysOn(page)) await expect.poll(() => clear(way)).toBeGreaterThanOrEqual(0);
    await row(page).click();
    await expect.poll(() => clear(send(page))).toBeGreaterThanOrEqual(0);
  });
});

test("a stage not chosen is asked for alone, and only what we do not have is asked", async ({ page }) => {
  await asking(page, { token: TOKEN, stage: true, remedies: false, skin: false });
  const sent = await answersTaken(page);
  await openQuestions(page);
  await expect(page.getByRole("group", { name: copy.remedies })).toHaveCount(0);
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await send(page).click();
  await expect(page.getByText(copy.missed.stage)).toBeVisible();
  await stage(page, copy.notSure).check();
  await send(page).click();
  await expect(thanks(page)).toBeFocused();
  expect(sent).toEqual([{ token: TOKEN, norwood_stage: null, remedies: [], skin_and_allergies: null }]);
});

test("answers that did not send are kept, to send again", async ({ page }) => {
  await asking(page);
  const sent = await answersTaken(page, [
    { status: 500, body: { error: { code: "internal_error", request_id: "r" } } },
    { status: 204, body: null },
  ]);
  await openQuestions(page);
  await stage(page, /Stage\sV\b/).check();
  await remedy(page, copy.remedyNames.none).click();
  await skin(page).fill("Dry scalp");
  await send(page).click();
  await expect(page.getByText(copy.failed)).toBeVisible();
  await expect(page.getByText(copy.failed)).toBeInViewport();
  await expect(send(page)).toBeFocused();
  await expect(skin(page)).toHaveValue("Dry scalp");
  await send(page).click();
  await expect(thanks(page)).toBeFocused();
  expect(sent).toHaveLength(2);
  expect(sent[1]).toEqual(sent[0]);
});

test("a second tap while the answers are sending sends nothing more", async ({ page }) => {
  await asking(page, { token: TOKEN, stage: false, remedies: true, skin: false });
  const sent = await answersTaken(page);
  const { promise: held, resolve: release } = Promise.withResolvers<undefined>();
  await page.route("**/api/hair-questions", async (route) => {
    await held;
    return route.fallback();
  });
  await openQuestions(page);
  await remedy(page, copy.remedyNames.none).click();
  await send(page).click();
  const sending = page.getByRole("button", { name: copy.sending });
  await expect(sending).toHaveAttribute("aria-disabled", "true");
  await sending.click({ force: true });
  release(undefined);
  await expect(thanks(page)).toBeFocused();
  expect(sent).toHaveLength(1);
});

test("Back keeps what was filled in, and answers that land after it are thanked for", async ({ page }) => {
  await asking(page);
  const sent = await answersTaken(page);
  const { promise: held, resolve: release } = Promise.withResolvers<undefined>();
  await page.route("**/api/hair-questions", async (route) => {
    await held;
    return route.fallback();
  });
  await openQuestions(page);
  await stage(page, /Stage\sVI\b/).check();
  await skin(page).fill("Dry scalp");

  // The browser's Back, and Forward again.
  await page.goBack();
  await expect(booked(page)).toBeVisible();
  await expect(row(page)).toBeFocused();
  await page.goForward();
  await expect(heading(page)).toBeFocused();
  await expect(stage(page, /Stage\sVI\b/)).toBeChecked();
  await expect(skin(page)).toHaveValue("Dry scalp");

  // The page's own, then the line once more.
  await page.locator("main").getByRole("button", { name: siteCopy.tryOn.back }).filter({ visible: true }).click();
  await expect(row(page)).toBeFocused();
  await row(page).click();
  await expect(skin(page)).toHaveValue("Dry scalp");
  await remedy(page, copy.remedyNames.finasteride).click();
  await send(page).click();
  await expect(page.getByRole("button", { name: copy.sending })).toBeVisible();
  await page.goBack();
  await expect(row(page)).toBeFocused();
  release(undefined);
  await expect(thanks(page)).toBeFocused();
  expect(sent).toHaveLength(1);

  // Answered, they are not asked again, whichever way the page is come back to.
  await page.goForward();
  await expect(thanks(page)).toBeVisible();
  await expect(heading(page)).toHaveCount(0);
});

test("opened again while they send, the questions wait for that send, and say where it failed", async ({ page }) => {
  await asking(page);
  const sent = await answersTaken(page, [
    { status: 500, body: { error: { code: "internal_error", request_id: "r" } } },
    { status: 204, body: null },
  ]);
  let release: () => void = () => undefined;
  await page.route("**/api/hair-questions", async (route) => {
    const { promise: held, resolve } = Promise.withResolvers<undefined>();
    release = () => {
      resolve(undefined);
    };
    await held;
    return route.fallback();
  });
  await openQuestions(page);
  await stage(page, /Stage\sIV/).check();
  await remedy(page, copy.remedyNames.none).click();
  await send(page).click();
  await page.goBack();
  await row(page).click();
  const sending = page.getByRole("button", { name: copy.sending });
  await expect(sending).toHaveAttribute("aria-disabled", "true");
  await sending.click({ force: true });
  // Nothing is changed beneath a send: what was sent is what is shown.
  await stage(page, /Stage\sVI\b/).click({ force: true });
  await skin(page).focus();
  await expect(skin(page)).not.toBeFocused();
  await page.goBack();
  const before = await row(page).boundingBox();
  release();
  await expect(page.getByText(copy.failed)).toBeVisible();
  await expect(page.getByText(copy.failed)).toHaveCSS("color", ERROR_ON_INK);
  expect((await row(page).boundingBox())?.height).toBe(before?.height);
  await expect(row(page)).toBeFocused();
  expect(sent).toHaveLength(1);

  await row(page).click();
  await expect(page.getByText(copy.failed)).toBeVisible();
  await expect(stage(page, /Stage\sIV/)).toBeChecked();
  await send(page).click();
  await expect(page.getByText(copy.failed)).toHaveCount(0);
  release();
  await expect(thanks(page)).toBeFocused();
  expect(sent).toHaveLength(2);
});

test("a reload starts the booking again, asking nothing", async ({ page }) => {
  await asking(page);
  await openQuestions(page);
  await page.reload();
  await expect(page.getByLabel(siteCopy.tryOn.gate.name)).toBeVisible();
  await expect(heading(page)).toHaveCount(0);
});

test("a token that has run out goes on to the app, which asks them there", async ({ page }) => {
  await asking(page, { token: TOKEN, stage: false, remedies: true, skin: false });
  await answersTaken(page, [{ status: 404, body: { error: { code: "not_found", request_id: "r" } } }]);
  await openQuestions(page);
  const { promise: held, resolve: release } = Promise.withResolvers<undefined>();
  await page.route("**/api/hair-questions", async (route) => {
    await held;
    return route.fallback();
  });
  await remedy(page, copy.remedyNames.none).click();
  await send(page).click();
  // Gone back to the confirmation meanwhile, the page is not taken from under them.
  await page.goBack();
  await expect(row(page)).toBeFocused();
  release(undefined);
  await expect(page.getByText(copy.failed)).toBeVisible();
  await expect(booked(page)).toBeVisible();
  await row(page).click();
  await send(page).click();
  await expect(page).toHaveURL(/^http:\/\/app\.localhost:\d+\/questions$/);
});

test("Open the app signs in the number booked, once, with the questions left for later", async ({ page }) => {
  await asking(page);
  const handedOver = await signsIn(page);
  await bookHere(page);
  await expect(row(page)).toBeVisible();
  await page.getByRole("link", { name: referral.booked.app }).click();
  await expect(page).toHaveURL(/^http:\/\/app\.localhost:\d+\/#/);
  expect(page.url()).not.toContain("mobile=");
  expect(handedOver).toHaveLength(1);
});

for (const [how, hangs] of [
  ["is refused", false],
  ["does not answer", true],
] as const) {
  test(`Open the app goes to its sign-in where the number’s own ${how}`, async ({ page }) => {
    await asking(page);
    const refused = { status: 403, json: { error: { code: "number_not_proved", request_id: "r" } } };
    await page.route("**/api/number-code/sign-in", (route) => (hangs ? undefined : route.fulfill(refused)));
    await bookHere(page);
    const app = page.getByRole("link", { name: referral.booked.app });
    await app.click();
    if (hangs) await expect(app).toHaveAttribute("aria-busy", "true");
    await expect(page).toHaveURL(/^http:\/\/app\.localhost:\d+\/#mobile=9810000000$/, { timeout: 10_000 });
  });
}

/** Booked through an invite, as the API answers it: `invite` says whether it still stood for this friend. */
async function bookedThroughInvite(page: Page, invite: "valid" | "expired"): Promise<void> {
  await asking(page);
  await page.route(`**/api/r/${CODE}`, (route) => route.fulfill({ json: INVITE }));
  const { discount_code: _none, ...answer } = BOOKED;
  const body = { ...answer, invite, credits: invite === "valid", questions: EVERYTHING };
  await page.route(`**/api/r/${CODE}/consultation`, (route) => route.fulfill({ status: 201, json: body }));
  await visit(page, `/r/${CODE}`);
  await checkPincode(page, SERVED.pincode);
  await timesShown(page);
  await fillAddress(page);
  await page.getByLabel(siteCopy.tryOn.gate.name).fill("Test Friend");
  await page.getByLabel(siteCopy.tryOn.gate.mobile).fill("9810000000");
  await page.getByRole("checkbox", { name: AGREE_TERMS }).check();
  await bookWithCode(page);
}

test("an invite that had expired says so, and its booking asks the same", async ({ page }) => {
  const handedOver = await signsIn(page);
  await bookedThroughInvite(page, "expired");
  await expect(page.getByRole("heading", { name: referral.expired.title })).toBeVisible();
  await expect(row(page)).toBeVisible();
  expect(handedOver, "the page went on into the app before it asked").toEqual([]);
  expect(await axeViolations(page)).toEqual([]);
});

test("an invite’s booking asks the same", async ({ page }) => {
  const sent = await answersTaken(page);
  await bookedThroughInvite(page, "valid");
  await row(page).click();
  await expect(heading(page)).toBeFocused();
  await stage(page, /Stage\sVII/).check();
  await remedy(page, copy.remedyNames.none).click();
  await send(page).click();
  await expect(thanks(page)).toBeFocused();
  expect(sent).toEqual([{ token: TOKEN, norwood_stage: "VII", remedies: ["none"], skin_and_allergies: null }]);
});

test("the questions reach PostHog as no step, and nothing of the answers does", async ({ page, usage }) => {
  await consentGranted(page);
  await asking(page);
  await answersTaken(page);
  await openQuestions(page);
  await stage(page, /Stage\sIV/).check();
  await remedy(page, copy.remedyNames.transplant).click();
  await skin(page).fill("Allergic to latex");
  await recordedOnward(page, usage);
  await expectNoPointerOn(page, usage, remedy(page, copy.remedyNames.transplant));
  await send(page).click();
  await expect(thanks(page)).toBeVisible();
  await recordedOnward(page, usage);
  expectNothingPersonalSent(usage, ["latex", TOKEN, /aria-pressed\\*":/, /tagName\W+textarea/]);
  const steps = usageEvents(usage).filter(({ event }) => event === "booking_step");
  expect(steps.map(({ properties }) => properties.step)).toEqual(["form", "address", "done"]);
});

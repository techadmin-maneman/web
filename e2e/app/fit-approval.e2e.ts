// The hair system the technician sent, on Home's card for the client to approve and pay for in their own app before
// the fit (apps/app/src/home/FitApprovalPanel.tsx; docs/decisions/0358-the-fit-is-paid-before-it-starts.md): their
// own code, Approve and pay through Checkout, or Not this one. The visit is answered as on its day (./on-the-day.ts),
// and each call the panel makes is answered as the API records it.

import type { Page, Route } from "@playwright/test";
import {
  expect,
  expectNoPictureRecorded,
  expectNothingPersonalSent,
  expectUsage,
  recordedOnward,
  test,
} from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { checkoutLeftOpen, checkoutOpened, closedCheckout, fakeCheckout, seenOverCheckout } from "./checkout-fakes.ts";
import { awayAndBack, sameLoad, takenOver, takenOverElsewhere, versionWaiting } from "../version-waiting.ts";
import { answerAgain, onTheDay, type Visit } from "./on-the-day.ts";
import * as appCopy from "../../apps/app/src/content.ts";
import { DISMISS } from "../../packages/ui/words.ts";

const copy = appCopy.live.fitApproval;
const code = appCopy.booking.pay.code;

const PRICE = { amount_ex_gst: 2_620_000, amount: 2_620_000, gst_percent: 0 };
const rupeesOf = (paise: number) => ({ amount_ex_gst: paise, amount: paise, gst_percent: 0 });
/** The price in its parts: the hair system, the code off it, and the service visit (ADR 0361). */
const partsOf = (hairSystem: number) => ({ hair_system: rupeesOf(hairSystem), service_visit: rupeesOf(120_000) });
const names = appCopy.booking.priceTable;
const ASKED = {
  state: "asked",
  product: "natural",
  product_name: "Mane Man Natural",
  asks: 1,
  asked_at: new Date().toISOString(),
  answered_at: null,
  paid_at: null,
  refunded: false,
  price: PRICE,
  list_price: PRICE,
  parts: partsOf(2_500_000),
  list_parts: partsOf(2_500_000),
  add_ons: [],
  code: null,
  advance: null,
  advance_paid_on: null,
};
/** The first rows of the price, before any code. */
const LISTED = [`${names.hairPatch}Rs. 25,000`, `${names.serviceVisit}Rs. 1,200`];
const NO_CODE = `${names.code}${names.add}`;
const CHECKOUT = {
  key_id: "rzp_test_fake",
  order_id: "order_fit_1",
  amount: PRICE.amount,
  currency: "INR",
  name: "Mane Man",
  description: "Mane Man Natural",
  prefill: { name: "Rohit Malhotra", contact: "+919810000001" },
};

/** The one visit under way, its hair system sent to the client to approve and pay for. */
function asked(approval: Record<string, unknown> = ASKED) {
  return (each: Visit): Visit => ({
    ...each,
    type: "first_fit",
    one_visit: { covered: false, code: null },
    status: "in_progress",
    stage: "in_progress",
    latest_update: null,
    step: { index: 4, of: 7, name: "hair_system" },
    sign_off: null,
    fit_approval: approval,
  });
}

/** The price's rows, in order, each its name and its amount. */
async function expectPrice(page: Page, rows: readonly string[]): Promise<void> {
  await expect(page.getByRole("table", { name: names.label }).getByRole("row")).toHaveText([...rows]);
}

/** Answers the panel's call to `path` with `body`, and keeps what it sent. */
async function answer(page: Page, visit: Visit, path: string, body: unknown): Promise<() => number> {
  let calls = 0;
  await page.route(`**/api/visits/${visit.id}/fit-approval/${path}`, async (route) => {
    calls += 1;
    await route.fulfill({ json: body });
  });
  return () => calls;
}

test("asks the client to approve and pay for the hair system chosen with the technician, through Checkout", async ({
  page,
  usage,
}) => {
  const visit = await onTheDay(page, asked());
  await expect(page.getByText(copy.title, { exact: true })).toBeVisible();
  await expect(page.getByText(copy.line("Mane Man Natural", "Imran"))).toBeVisible();
  await expect(page.getByText(copy.refund)).toBeVisible();
  // What the price is made of, above the button.
  await expectPrice(page, [...LISTED, NO_CODE, `${names.total}Rs. 26,200`]);
  expect(await axeViolations(page)).toEqual([]);

  const paid = await answer(page, visit, "pay", { kind: "pay", checkout: CHECKOUT });
  await fakeCheckout(page, "paid");
  await page.getByRole("button", { name: copy.pay("Rs. 26,200") }).click();
  await expect(page.getByText(copy.paid("Imran"))).toBeVisible();
  expect(paid()).toBe(1);

  // Razorpay's word lands, and the card goes on to the fit.
  await answerAgain(page, { ...visit, fit_approval: { ...ASKED, state: "paid", paid_at: new Date().toISOString() } });
  await expect(page.getByText(appCopy.live.inProgress)).toBeVisible();
  await expect(page.getByText(copy.paid("Imran"))).toBeVisible();
  await expect(page.getByRole("button", { name: copy.pay("Rs. 26,200") })).toHaveCount(0);
  await expectUsage(usage, ["fit_quote_opened", "payment_started", "payment_made", "fit_approved"]);
  // The quote is recorded with nothing of the client's: the name Home and Checkout carry, and the number.
  await recordedOnward(page, usage);
  expectNothingPersonalSent(usage, ["Rohit Malhotra", CHECKOUT.prefill.contact]);
  expectNoPictureRecorded(usage);
});

test("draws nothing over Checkout opened from Home, and loads no new version, until it is answered", async ({
  page,
}) => {
  await versionWaiting(page);
  const visit = await onTheDay(page, asked());
  const offered = page.locator("[data-messages]").getByText(appCopy.update.line);
  await expect(offered).toBeVisible();
  await answer(page, visit, "pay", { kind: "pay", checkout: CHECKOUT });
  await checkoutLeftOpen(page);
  await page.getByRole("button", { name: copy.pay("Rs. 26,200") }).click();
  await checkoutOpened(page);
  await awayAndBack(page);
  await takenOverElsewhere(page);
  // Past the message's own going, and the page's next look at whether it may load again.
  await page.waitForTimeout(1200);
  expect(await seenOverCheckout(page)).toEqual([]);
  expect(await takenOver(page)).toBe(0);
  expect(await sameLoad(page)).toBe(true);

  await closedCheckout(page);
  // Asked again where the load itself cuts the question short.
  await expect(async () => {
    expect(await sameLoad(page)).toBe(false);
  }).toPass({ timeout: 10_000 });
  await expect(offered).toBeVisible();
});

test("names each add-on booked with the demo as its own part of the price, paid with the fit", async ({ page }) => {
  const whole = { amount_ex_gst: 2_750_000, amount: 2_750_000, gst_percent: 0 };
  const addOns = [
    { code: "dye", name: "Dye", price: rupeesOf(80_000), list_price: rupeesOf(80_000) },
    { code: "scalp_care", name: "Scalp care", price: rupeesOf(50_000), list_price: rupeesOf(50_000) },
  ];
  await onTheDay(page, asked({ ...ASKED, price: whole, list_price: whole, add_ons: addOns }));
  await expectPrice(page, [...LISTED, "DyeRs. 800", "Scalp careRs. 500", NO_CODE, `${names.total}Rs. 27,500`]);
  await expect(page.getByRole("button", { name: copy.pay("Rs. 27,500") })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
});

test("says a payment that didn't go through, and offers it again", async ({ page, usage }) => {
  const visit = await onTheDay(page, asked());
  await answer(page, visit, "pay", { kind: "pay", checkout: CHECKOUT });
  await fakeCheckout(page, "failed");
  const pay = page.getByRole("button", { name: copy.pay("Rs. 26,200") });
  await pay.click();
  await expect(page.getByRole("alert")).toHaveText(copy.failed);
  await expect(pay).toBeEnabled();
  await expectUsage(usage, ["payment_started", "payment_failed"]);
});

test("takes the client's own code off the price, and just approves once it covers it all", async ({ page }) => {
  const visit = await onTheDay(page, asked());
  const coded = {
    ...ASKED,
    code: "TENPC",
    price: { ...PRICE, amount_ex_gst: 2_358_000, amount: 2_358_000 },
    parts: partsOf(2_238_000),
  };
  await answer(page, visit, "discount-code", coded);
  // Home, read again once the code is on, has the price the code left.
  await answerAgain(page, { ...visit, fit_approval: coded });
  await page.getByRole("button", { name: names.addCode }).click();
  const sheet = page.getByRole("dialog", { name: code.label });
  await sheet.getByRole("textbox", { name: code.label }).fill("tenpc");
  expect(await axeViolations(page)).toEqual([]);
  await sheet.getByRole("button", { name: code.apply }).click();
  await expect(sheet).toHaveCount(0);
  await expectPrice(page, [...LISTED, "TENPC−Rs. 2,620", `${names.total}Rs. 23,580`]);
  await expect(page.getByRole("button", { name: copy.pay("Rs. 23,580") })).toBeVisible();
  await expect(page.getByRole("button", { name: names.removeCode })).toBeFocused();

  // Taken off again, the price is the list price at once, though Home cannot be read again.
  const offline = (route: Route) => route.abort();
  await page.route(`**/api/visits/${visit.id}/fit-approval/discount-code`, (route) =>
    route.request().method() === "DELETE" ? route.fulfill({ status: 204 }) : route.fallback(),
  );
  await page.route("**/api/me", offline);
  await page.getByRole("button", { name: names.removeCode }).click();
  await expect(page.getByRole("button", { name: copy.pay("Rs. 26,200") })).toBeVisible();
  await expectPrice(page, [...LISTED, NO_CODE, `${names.total}Rs. 26,200`]);
  await expect(page.getByRole("button", { name: names.addCode })).toBeFocused();
  await page.unroute("**/api/me", offline);

  await page.unroute(`**/api/visits/${visit.id}/fit-approval/discount-code`);
  const free = { ...ASKED, code: "FITFREE", price: { ...PRICE, amount: 0 }, parts: null };
  await answerAgain(page, { ...visit, fit_approval: free });
  await page.reload();
  await expect(page.getByRole("button", { name: copy.approve, exact: true })).toBeVisible();
  // Nothing paid, so nothing to refund; the rows say what the code took off, and it can still be taken off.
  await expect(page.getByText(copy.refund)).toHaveCount(0);
  await expectPrice(page, [...LISTED, "FITFREE−Rs. 26,200", `${names.total}Rs. 0`]);
  await expect(page.getByRole("button", { name: names.removeCode })).toBeEnabled();
  expect(await axeViolations(page)).toEqual([]);

  // Approved with nothing to pay, the card says the fit starts, as a paid one does: as it lands, for a screen reader
  // too, and once Home is read again.
  await answer(page, visit, "pay", { kind: "free" });
  await page.getByRole("button", { name: copy.approve, exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: copy.approved("Imran") })).toBeVisible();
  await answerAgain(page, {
    ...visit,
    fit_approval: { ...free, state: "free", answered_at: new Date().toISOString() },
  });
  await page.reload();
  await expect(page.getByText(copy.approved("Imran"))).toBeVisible();
  await expect(page.getByRole("button", { name: copy.approve, exact: true })).toHaveCount(0);
});

// docs/decisions/0432-an-advance-on-the-fit.md: the order is made for the price less the paid advance.
test("takes a paid advance off what Approve and pay asks, and says so", async ({ page }) => {
  await onTheDay(page, asked({ ...ASKED, advance: 500_000, advance_paid_on: null }));
  const total = `${names.total}Rs. 26,200`;
  await expectPrice(page, [...LISTED, NO_CODE, total, `${names.advance(null)}−Rs. 5,000`, `${names.toPay}Rs. 21,200`]);
  await expect(page.getByRole("button", { name: copy.pay("Rs. 21,200") })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
});

/**
 * The price's rows at `width`, the text at `zoom`: whether every amount, or the button in its place, ends on one line
 * inside the panel, which names have a broken word, and whether a code has its cross beside its last line.
 */
async function laidOut(page: Page, width: number, zoom = 1) {
  await page.setViewportSize({ width, height: 900 });
  return page.getByRole("table", { name: names.label }).evaluate((table, by) => {
    document.documentElement.style.zoom = String(by);
    const all = (part: string) => [...table.querySelectorAll<HTMLElement>(part)];
    const box = (part: Element) => part.getBoundingClientRect();
    const middle = (part: Element) => (box(part).top + box(part).bottom) / 2;
    const heads = all('[role="rowheader"]');
    for (const head of heads) head.style.overflowWrap = "normal";
    // A code's own letters, as its cross is pressed wider than it stands.
    const words = heads.map((head) => head.querySelector<HTMLElement>("span > span") ?? head);
    const broken = words.filter((part) => part.scrollWidth > part.clientWidth).map((part) => part.textContent);
    const ends = all('[role="cell"]').map((cell) => box(cell.querySelector("button") ?? cell).right);
    const room = box(table.parentElement ?? table).right - Math.max(...ends, box(table).right);
    const [cross] = all('[role="rowheader"] button');
    const code = document.createRange();
    if (cross?.previousSibling) code.selectNode(cross.previousSibling);
    const line = [...code.getClientRects()].at(-1);
    const isBeside =
      cross === undefined || (line !== undefined && Math.abs((line.top + line.bottom) / 2 - middle(cross)) < 2);
    for (const head of heads) head.style.overflowWrap = "";
    document.documentElement.style.zoom = "";
    return { broken, isBeside, isInside: room >= 15, onOneLine: Math.max(...ends) - Math.min(...ends) < 1 };
  }, zoom);
}

test("keeps the price in its panel on a narrow phone with large text, every amount ending on one line", async ({
  page,
}) => {
  const well = { broken: [], isBeside: true, isInside: true, onOneLine: true };
  const care = { code: "scalp_care", name: "Scalp care and conditioning" };
  const addOns = [{ ...care, price: rupeesOf(80_000), list_price: rupeesOf(80_000) }];
  const visit = await onTheDay(page, asked({ ...ASKED, add_ons: addOns }));
  await expect(page.getByRole("button", { name: names.addCode })).toBeVisible();
  for (const zoom of [1, 1.3]) expect(await laidOut(page, 320, zoom)).toEqual(well);
  for (const code of ["WELCOME", "WMKQ8NHD", "NEWYEARWELCOME27"]) {
    const coded = { ...ASKED, add_ons: addOns, code, advance: 500_000, advance_paid_on: "2026-11-20" };
    await answerAgain(page, { ...visit, fit_approval: coded });
    await page.reload();
    await expect(page.getByText(code, { exact: true })).toBeVisible();
    for (const width of [320, 360, 390])
      expect(await laidOut(page, width), `${code} at ${String(width)}`).toEqual(well);
    // Sixteen letters have no room on one line there.
    const inLarge = { ...well, broken: code.length > 8 ? [code] : [] };
    expect(await laidOut(page, 320, 1.3), `${code} in large text`).toEqual(inLarge);
  }
});

test("says a hair system with no price today can't be paid for, and still sends it back", async ({ page }) => {
  const unpriced = { ...ASKED, price: null, list_price: null, parts: null, list_parts: null };
  const visit = await onTheDay(page, asked(unpriced));
  await expect(page.getByText(copy.unpriced)).toBeVisible();
  await expect(page.getByRole("table", { name: names.label })).toHaveCount(0);
  await expect(page.getByRole("button", { name: copy.approve, exact: true })).toHaveCount(0);
  await expect(page.getByText(copy.refund)).toHaveCount(0);

  const back = { ...unpriced, state: "not_this_one", answered_at: new Date().toISOString() };
  const sent = await answer(page, visit, "not-this-one", back);
  await page.getByRole("button", { name: copy.notThisOne }).click();
  expect(sent()).toBe(0);
  await answerAgain(page, { ...visit, fit_approval: back });
  await page.getByRole("dialog", { name: "Not this one?" }).getByRole("button", { name: copy.notThisOne }).click();
  await expect(page.getByText(copy.sent("Imran"))).toBeVisible();
  expect(sent()).toBe(1);
});

test("sends the hair system back to the technician when it is not the one, to choose again together", async ({
  page,
}) => {
  const visit = await onTheDay(page, asked());
  const back = { ...ASKED, state: "not_this_one", answered_at: new Date().toISOString() };
  // The answer is held until the question is looked at: it says it is busy, and stays.
  let answerNow: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    answerNow = resolve;
  });
  let sent = 0;
  await page.route(`**/api/visits/${visit.id}/fit-approval/not-this-one`, async (route) => {
    sent += 1;
    await held;
    await route.fulfill({ json: back });
  });
  await page.getByRole("button", { name: copy.notThisOne }).click();
  const question = page.getByRole("dialog", { name: "Not this one?" });
  // Cancelled, nothing is sent.
  await question.getByRole("button", { name: DISMISS.cancel }).click();
  await expect(question).toHaveCount(0);
  expect(sent).toBe(0);
  await page.getByRole("button", { name: copy.notThisOne }).click();
  // A second tap on what asked is no answer.
  const notThisOne = question.getByRole("button", { name: copy.notThisOne });
  await notThisOne.click({ force: true });
  expect(sent).toBe(0);
  await expect(question.getByText(copy.sent("Imran"))).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
  await notThisOne.click();
  await expect(notThisOne).toHaveAttribute("aria-busy", "true");
  await notThisOne.click({ force: true });
  await answerAgain(page, { ...visit, fit_approval: back });
  answerNow?.();
  await expect(page.getByRole("status").filter({ hasText: copy.sent("Imran") })).toBeVisible();
  expect(sent).toBe(1);
  await expect(page.getByRole("button", { name: copy.notThisOne })).toHaveCount(0);
});

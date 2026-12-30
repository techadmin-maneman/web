import type { Page, Route } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { changedBy, CLIENT, fails, json, keeping, NEW_RECORD, RECORD, type Call, type OpsReply } from "./fixtures.ts";
import { gate } from "./book-visit-fixtures.ts";
import { RECORD_PATH, READ_RECORD, openClient, glanceFigure, visitRow } from "./clients-fixtures.ts";
import { between } from "./period.ts";
import { yesTo } from "./question.ts";
import { expectRowsAlike, expectTableFits } from "./table-fits.ts";
import { DISMISS, tables } from "../../packages/ui/words.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { askLink, askRefund } from "../../apps/ops/src/content/common.ts";
import { ledger } from "../../apps/ops/src/content/ledger.ts";
import { saveIn } from "./form-drawer.ts";
import { spokenOn } from "./spoken.ts";

const ADD_CREDITS: Call = `POST ${RECORD_PATH}/credits`;

// A discount code on a visit not yet paid for or invoiced (docs/decisions/0108-discount-codes.md), which no board draws.
test("enters a discount code on a visit not yet paid for, says when one does not apply, and takes it off", async ({
  page,
}) => {
  const [coming] = RECORD.visits.upcoming;
  if (coming === undefined) throw new Error("the record has no visit to come");
  const open = {
    ...RECORD,
    visits: { ...RECORD.visits, upcoming: [{ ...coming, prepaid: false, price_open: true }] },
  } satisfies OpsReply<"/api/clients/{id}">;
  const entered = `POST /api/visits/${coming.id}/discount-code` as const;
  const removed = `POST /api/visits/${coming.id}/discount-code/remove` as const;
  const code = { code: "WEDDNG25", amount_off: 50_000, given_by: "ops" as const };
  const coded = {
    ...open,
    visits: { ...open.visits, upcoming: open.visits.upcoming.map((visit) => ({ ...visit, discount_code: code })) },
  } satisfies OpsReply<"/api/clients/{id}">;
  const record = keeping(open);
  let applies = false;
  await openClient(page, `/clients/${CLIENT.id}/visits`, {
    [READ_RECORD]: record.read,
    [entered]: (route) => {
      if (applies) return record.to(coded, json(code))(route);
      const typed = (route.request().postDataJSON() as { code: string }).code;
      return fails(422, typed === "RPLC2K" ? "code_off" : "code_not_applicable")(route);
    },
    [removed]: record.to(open, json({ use: "5c000000-0000-4000-8000-000000000001" })),
  });
  const row = visitRow(page, "25 Sep");
  await row.getByRole("button", { name: "Enter a discount code on the visit of 25 Sep 2027" }).click();
  // The code is typed in a drawer beside the page, not in a box in the row.
  const drawer = page.getByRole("dialog", { name: opsCopy.clients.visits.code.drawerTitle("25 Sep 2027") });
  const box = drawer.getByLabel(opsCopy.clients.visits.code.label, { exact: true });
  await box.fill("wrong1");
  await drawer.getByRole("button", { name: opsCopy.clients.visits.code.apply }).click();
  await expect(drawer.getByRole("alert")).toHaveText(opsCopy.clients.visits.code.errors.code_not_applicable);
  // One ops switched off said only that it did not apply.
  await box.fill("RPLC2K");
  await drawer.getByRole("button", { name: opsCopy.clients.visits.code.apply }).click();
  await expect(drawer.getByRole("alert")).toHaveText(opsCopy.clients.visits.code.errors.code_off);

  applies = true;
  await box.fill("weddng25");
  await drawer.getByRole("button", { name: opsCopy.clients.visits.code.apply }).click();
  await expect(drawer).toBeHidden();
  await expect(row).toContainText("WEDDNG25, Rs. 500 off");
  await expect(row).toContainText(opsCopy.clients.visits.code.givenBy.ops);
  expect(await axeViolations(page)).toEqual([]);

  await row.getByRole("button", { name: "Take the discount code off the visit of 25 Sep 2027" }).click();
  await expect(row.getByRole("button", { name: "Enter a discount code on the visit of 25 Sep 2027" })).toBeVisible();
  await expect(page.locator(":is(h1, h2, h3):focus")).toHaveCount(1);
});

// Once the one visit was booked, ops no longer saw the code the client gave when booking on the site.
test("shows the code the client gave when booking, and starts the box from it", async ({ page }) => {
  const [coming] = RECORD.visits.upcoming;
  if (coming === undefined) throw new Error("the record has no visit to come");
  const asked = {
    ...RECORD,
    visits: {
      ...RECORD.visits,
      upcoming: [{ ...coming, type: "first_fit" as const, prepaid: false, price_open: true, requested_code: "TENPC" }],
    },
  } satisfies OpsReply<"/api/clients/{id}">;
  await openClient(page, `/clients/${CLIENT.id}/visits`, { [READ_RECORD]: json(asked) });
  const row = visitRow(page, "25 Sep");
  await expect(row).toContainText(opsCopy.clients.visits.code.requested("TENPC"));
  await row.getByRole("button", { name: "Enter a discount code on the visit of 25 Sep 2027" }).click();
  const drawer = page.getByRole("dialog", { name: opsCopy.clients.visits.code.drawerTitle("25 Sep 2027") });
  await expect(drawer.getByLabel(opsCopy.clients.visits.code.label, { exact: true })).toHaveValue("TENPC");
});

test("offers no code on a visit already paid for", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}/visits`, { [READ_RECORD]: json(RECORD) });
  const row = visitRow(page, "25 Sep");
  await expect(row.getByRole("button", { name: /discount code/ })).toHaveCount(0);
});

// A visit left partly done that ops closed without a follow-up, from the Tasks board (ADR 0092).
test("says who closed a visit left partly done without a follow-up, when and why", async ({ page }) => {
  const [done] = RECORD.visits.past;
  if (done === undefined) throw new Error("the record has no visit done");
  const closed = {
    ...RECORD,
    visits: {
      ...RECORD.visits,
      past: [
        {
          ...done,
          outcome: "partial" as const,
          closed_without_follow_up: {
            by: "priya@maneman.in",
            at: "2027-09-01T06:00:00.000Z",
            reason: "Moving to Pune; wants no more visits.",
          },
        },
      ],
    },
  } satisfies OpsReply<"/api/clients/{id}">;
  await openClient(page, `/clients/${CLIENT.id}/visits`, { [READ_RECORD]: json(closed) });
  await expect(visitRow(page, "22 Aug 2027")).toContainText(
    "Closed without follow-up by priya@maneman.in, 1 Sep 2027: Moving to Pune; wants no more visits.",
  );
});

// Why a client is not going ahead after their consultation, set as they tell Care (docs/decisions/0149-lost-reasons.md).
test("sets why a client is not going ahead on a closed consultation, from the job sheet’s list", async ({ page }) => {
  const [done] = RECORD.visits.past;
  if (done === undefined) throw new Error("the record has no visit done");
  const consultation = {
    ...RECORD,
    visits: { ...RECORD.visits, past: [{ ...done, type: "consultation" as const, outcome: "done" as const }] },
    lost_reasons: [
      { code: "price", label: "The price" },
      { code: "not_ready", label: "Not ready yet" },
    ],
  } satisfies OpsReply<"/api/clients/{id}">;
  let sent: unknown = null;
  await openClient(page, `/clients/${CLIENT.id}/visits`, {
    [READ_RECORD]: json(consultation),
    "POST /api/visits/{id}/lost-reason": (route) => {
      sent = route.request().postDataJSON();
      return json({ lost_reason: "price" })(route);
    },
  });
  await page.getByRole("button", { name: opsCopy.clients.visits.lostReason.label }).click();
  const drawer = page.getByRole("dialog", { name: opsCopy.clients.visits.lostReason.label });
  await drawer.getByLabel(opsCopy.clients.visits.lostReason.label, { exact: true }).selectOption("price");
  await saveIn(page).click();
  await expect.poll(() => sent).toEqual({ lost_reason: "price" });
});

// The last row of most clients' visits is their consultation, once taller than every row above it.
test("keeps a consultation's row as tall as the others, the client's yes beside its status", async ({ page }) => {
  const [done] = RECORD.visits.past;
  if (done === undefined) throw new Error("the record has no visit done");
  const plain = { ...done, outcome: "done" as const, client_note: null, discount_code: null };
  const consultation = { ...plain, id: "33000000-0000-4000-8000-0000000000c1", date: "2027-08-03", going_ahead: true };
  const record = {
    ...RECORD,
    visits: { ...RECORD.visits, past: [plain, { ...consultation, type: "consultation" as const, service: null }] },
  } satisfies OpsReply<"/api/clients/{id}">;
  await openClient(page, `/clients/${CLIENT.id}/visits`, { [READ_RECORD]: json(record) });
  const yes = visitRow(page, "3 Aug 2027");
  await expect(yes).toContainText(opsCopy.clients.visits.lostReason.goingAhead);
  const tall = async (date: string) => (await visitRow(page, date).boundingBox())?.height;
  for (const width of [1440, 1366, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => tall("3 Aug 2027"), `at ${String(width)} px`).toBe(await tall("22 Aug 2027"));
  }
});

test("lists what the client has paid, and what for", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}/payments`);
  const payment = page.getByRole("region", { name: opsCopy.clients.payments.title }).getByRole("row").nth(1);
  await expect(payment).toContainText("20 Aug 2027");
  await expect(payment).toContainText("Service visit of 22 Aug 2027");
  await expect(payment).toContainText("Rs. 2,360");
  // Its state a badge in Money's tones, and its reference in a column of its own.
  await expect(payment.getByText(opsCopy.clients.payments.paymentStates.captured, { exact: true })).toBeVisible();
  await expect(payment.getByRole("cell", { name: "MM-2027-0841", exact: true })).toBeVisible();
});

/** A second payment, a refund that went back and one that failed, beside the record's own payment. */
function severalPayments() {
  const [paid] = RECORD.payments;
  if (paid === undefined) throw new Error("the record has no payment");
  const refund = {
    kind: "refund" as const,
    id: "34000000-0000-4000-8000-000000000003",
    payment_id: paid.id,
    date: "2027-09-02",
    amount: 36_000,
    amount_ex_gst: null,
    gst_percent: null,
    visit: null,
    booking: null,
    custom_order: false,
    status: "processed" as const,
    made_again: false,
    destination: null,
    speed: null,
  };
  return {
    ...RECORD,
    payments: [
      { ...refund, id: "34000000-0000-4000-8000-000000000004", amount: 50_000, status: "failed" as const },
      refund,
      {
        ...paid,
        id: "34000000-0000-4000-8000-000000000002",
        date: "2027-09-01",
        reference: "MM-2027-0899",
        utr: "427",
      },
      paid,
    ],
  } satisfies OpsReply<"/api/clients/{id}">;
}

const paymentsBar = (page: Page) => page.getByRole("search", { name: opsCopy.clients.payments.narrow });
const paymentsPanel = (page: Page) => page.getByRole("region", { name: opsCopy.clients.payments.title });

test("adds up what they paid, less what went back, and what a period comes to", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}/payments`, { [READ_RECORD]: json(severalPayments()) });
  const total = paymentsPanel(page).locator("tfoot");
  // Rs. 2,360 twice, less Rs. 360 back; the refund that failed took nothing.
  await expect(total).toContainText(opsCopy.clients.glance.paid);
  await expect(total).toContainText("Rs. 4,360");

  await between(paymentsBar(page), { from: "2027-09-01", to: "2027-09-01" });
  await expect(paymentsPanel(page).locator("tbody tr")).toHaveCount(1);
  await expect(total).toContainText(tables.total);
  await expect(total).toContainText("Rs. 2,360");

  await between(paymentsBar(page), { from: "2027-10-01", to: "2027-10-31" });
  await expect(total).toHaveCount(0);
  await expect(paymentsPanel(page)).toContainText(tables.none);
  await paymentsBar(page).getByRole("button", { name: tables.clear, exact: true }).click();
  await expect(total).toContainText("Rs. 4,360");
});

test("keeps the payments to their panel at every width, each with its reference", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}/payments`, { [READ_RECORD]: json(severalPayments()) });
  await expect(paymentsPanel(page).getByRole("cell", { name: "MM-2027-0841", exact: true })).toBeVisible();
  await expectTableFits(page, paymentsPanel(page).getByRole("table"));
  // At the narrowest its column has gone, and it stands beneath what the payment was for.
  await expect(paymentsPanel(page).getByText("MM-2027-0841").filter({ visible: true })).toBeVisible();
});

// A refund has no reference and no method of its own: a dash stands for each.
test("keeps a refund's row as tall as a payment's, at a desk and on a laptop", async ({ page }) => {
  const several = severalPayments();
  const payments = several.payments.map((each) => (each.kind === "payment" ? { ...each, utr: null } : each));
  await openClient(page, `/clients/${CLIENT.id}/payments`, { [READ_RECORD]: json({ ...several, payments }) });
  await expect(paymentsPanel(page).locator("tbody tr")).toHaveCount(4);
  await expectRowsAlike(page, paymentsPanel(page).getByRole("table"), { to: 1024 });
});

// "Rs. 1,255 kept, cancelled late" held its column to one line, and broke what every other payment was for in two.
test("leaves the other payments their room beside what was kept of one", async ({ page }) => {
  const several = severalPayments();
  const kept = {
    change: "cancelled" as const,
    at: "2027-08-21T05:00:00.000Z",
    visit_started_at: "2027-08-22T03:30:00.000Z",
    amount: 125_500,
  };
  const payments = several.payments.map((each, nth) => {
    if (each.kind === "refund") return each;
    return nth === 2
      ? {
          ...{ ...each, utr: null, status: "partially_refunded" as const, refunded_amount: 36_000 },
          refunds: { given_back: 36_000, sent: 36_000, failed: 0, asked: 1 },
        }
      : { ...each, charge: kept };
  });
  await openClient(page, `/clients/${CLIENT.id}/payments`, { [READ_RECORD]: json({ ...several, payments }) });
  await expect(paymentsPanel(page).locator("tbody tr")).toHaveCount(4);
  const table = paymentsPanel(page).getByRole("table");
  await expectRowsAlike(page, table, { to: 768, but: " kept, " });
  await expectTableFits(page, table);
  // On a phone's card the visit and its day read as one, a space between them.
  await page.setViewportSize({ width: 390, height: 844 });
  const day = table.getByText("of 22 Aug 2027", { exact: true }).filter({ visible: true }).first();
  const gap = await day.evaluate((drawn) => {
    const before = document.createRange();
    if (drawn.previousSibling !== null) before.selectNodeContents(drawn.previousSibling);
    const own = document.createRange();
    own.selectNodeContents(drawn);
    return own.getBoundingClientRect().left - before.getBoundingClientRect().right;
  });
  expect(gap).toBeLessThan(6);
});

test("names the discount code a payment was made with, and what it took off", async ({ page }) => {
  const [paid] = RECORD.payments;
  const withCode = {
    ...RECORD,
    payments:
      paid === undefined
        ? []
        : [{ ...paid, discount_code: { code: "AUDTEST", amount_off: 100_000, took_off: 118_000 } }],
  } satisfies OpsReply<"/api/clients/{id}">;
  await openClient(page, `/clients/${CLIENT.id}/payments`, { [READ_RECORD]: json(withCode) });
  const payment = page.getByRole("region", { name: opsCopy.clients.payments.title }).getByRole("row").nth(1);
  await expect(payment.getByText("Code AUDTEST, Rs. 1,000 off", { exact: true })).toBeVisible();
});

// A booking paid for and not yet a visit read as a bare "Payment".
test("names a payment for a booking not yet a visit by what is being booked", async ({ page }) => {
  const [paid] = RECORD.payments;
  const forBooking = {
    ...RECORD,
    payments:
      paid === undefined
        ? []
        : [{ ...paid, visit: null, booking: { type: "first_fit", date: "2027-10-04", under_way: true } }],
  } satisfies OpsReply<"/api/clients/{id}">;
  await openClient(page, `/clients/${CLIENT.id}/payments`, { [READ_RECORD]: json(forBooking) });
  const payment = page.getByRole("region", { name: opsCopy.clients.payments.title }).getByRole("row").nth(1);
  await expect(payment).toContainText("First fit of 4 Oct 2027");
});

// A client who lost Razorpay's text could not be sent the link again; the address sat only in D1.
test("lists the payment links sent, and copies an open one’s address to send again", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openClient(page, `/clients/${CLIENT.id}/payments`);
  const links = page.getByRole("region", { name: opsCopy.clients.links.title });
  const open = links.getByRole("row").nth(1);
  await expect(open).toContainText("21 Sep 2027");
  await expect(open).toContainText("Service visit, visit of 2 Oct 2027");
  // "24 Dec" stood alone on a line of its own, "visit of" at the end of the one above.
  expect(await open.textContent()).toContain("Service visit, visit\u00a0of\u00a02\u00a0Oct");
  await expect(open).toContainText("Rs. 2,360");
  // Its state a badge, as a payment's is, and its reference in a column of its own.
  await expect(open.getByText(opsCopy.clients.links.states.open, { exact: true })).toBeVisible();
  await expect(open.getByRole("cell", { name: "MM-2027-0902", exact: true })).toBeVisible();

  const copy = open.getByRole("button");
  await expect(copy).toHaveAccessibleName("Copy link · Service visit, visit of 2 Oct 2027");
  await copy.click();
  await expect(page.getByRole("status").filter({ hasText: opsCopy.clients.links.copied })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("https://rzp.io/i/MMsv902");

  const paidLink = links.getByRole("row").nth(2);
  await expect(paidLink.getByText(opsCopy.clients.links.paidOn("20 Aug 2027"), { exact: true })).toBeVisible();
  await expect(paidLink.getByRole("cell", { name: "MM-2027-0841", exact: true })).toBeVisible();
  await expect(paidLink.getByRole("button")).toHaveCount(0);
});

// The address is not on the row, so a browser that keeps its clipboard must be given it to copy by hand.
test("gives the link's address where the browser will not copy it", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: () => Promise.reject(new DOMException("Refused", "NotAllowedError")) },
    });
  });
  await openClient(page, `/clients/${CLIENT.id}/payments`);
  const links = page.getByRole("region", { name: opsCopy.clients.links.title });
  await links.getByRole("button", { name: /^Copy link/ }).click();
  await expect(links.getByRole("alert")).toHaveText(opsCopy.clients.links.notCopied("https://rzp.io/i/MMsv902"));
  await expectTableFits(page, links.getByRole("table"));
});

test("says where each finished visit’s invoice stands in Books", async ({ page }) => {
  const withDraft = {
    ...RECORD,
    invoices: [
      {
        visit_id: "33000000-0000-4000-8000-000000000003",
        date: "2027-09-01",
        type: "replacement",
        state: "draft",
        issued_at: null,
      },
      ...RECORD.invoices,
    ],
  } satisfies OpsReply<"/api/clients/{id}">;
  await openClient(page, `/clients/${CLIENT.id}/payments`, { [READ_RECORD]: json(withDraft) });
  const invoices = page.getByRole("region", { name: opsCopy.clients.invoices.title }).getByRole("row");
  await expect(invoices.nth(1)).toContainText("Replacement of 1 Sep 2027");
  await expect(invoices.nth(1)).toContainText(opsCopy.clients.invoices.states.draft);
  await expect(invoices.nth(2)).toContainText("Service visit of 22 Aug 2027");
  await expect(invoices.nth(2)).toContainText("Sent 22 Aug 2027");
});

// Two panels said only that nothing was linked and nothing invoiced.
test("draws no panel for payment links or invoices while there are none", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}/payments`, { [READ_RECORD]: json(NEW_RECORD) });
  await expect(page.getByRole("region", { name: opsCopy.clients.credits.title })).toBeVisible();
  await expect(page.getByRole("region", { name: opsCopy.clients.links.title })).toHaveCount(0);
  await expect(page.getByRole("region", { name: opsCopy.clients.invoices.title })).toHaveCount(0);
});

const SEND_ADVANCE: Call = `POST ${RECORD_PATH}/advance-link`;
const advanceCopy = opsCopy.clients.advance;

/** A client with no links yet, whose recommended hair system an advance link may be sent for. */
const READY = {
  ...NEW_RECORD,
  advance: {
    state: "ready" as const,
    hair_system: "Natural hair patch",
    price: 4_500_000,
    share_percent: 20,
    amount: 900_000,
    hours: 24,
  },
};

const sendsIt = (page: Page) => yesTo(page, askLink("Rs. 9,000"));

/** The drawer that sends an advance link, opened from the Payment links panel's head. */
async function advanceForm(page: Page) {
  const panel = page.getByRole("region", { name: opsCopy.clients.links.title });
  await panel.getByRole("button", { name: advanceCopy.open }).click();
  return page.getByRole("dialog", { name: advanceCopy.title });
}

// The amount is the server's: the drawer shows its figures and sends nothing of its own.
test("sends an advance link for the share Settings give, and lists it as unpaid", async ({ page }) => {
  const sent = {
    ...READY,
    advance: null,
    payment_links: [
      {
        id: "35000000-0000-4000-8000-0000000000ad",
        product: "Natural hair patch",
        visit_date: null,
        amount: 900_000,
        reference: null,
        short_url: "https://rzp.io/i/MMadv957",
        sent_at: "2027-09-21T05:00:00.000Z",
        state: "open" as const,
        purpose: "advance" as const,
        paid_at: null,
      },
    ],
  };
  const record = changedBy(READY, sent, json({ outcome: "sent", amount: 900_000 }));
  await openClient(page, `/clients/${CLIENT.id}/payments`, {
    [READ_RECORD]: record.read,
    [SEND_ADVANCE]: record.write,
  });
  const links = page.getByRole("region", { name: opsCopy.clients.links.title });
  await expect(links).toContainText(opsCopy.clients.links.none);

  const form = await advanceForm(page);
  await expect(form).toContainText(`${advanceCopy.rows.system}Natural hair patch (recommended)`);
  await expect(form).toContainText(`${advanceCopy.rows.price}Rs. 45,000 incl. GST`);
  await expect(form).toContainText("Advance, 20%Rs. 9,000");
  await expect(form).toContainText(`${advanceCopy.rows.balance}Rs. 36,000, paid by link before the fit`);
  await expect(form).toContainText(`${advanceCopy.rows.openFor}24 hours`);
  await expect(form).toContainText(advanceCopy.refundable);

  const asked = page.waitForRequest((request) => request.url().endsWith("/advance-link"));
  await form.getByRole("button", { name: advanceCopy.send }).click();
  await sendsIt(page).click();
  expect((await asked).postData()).toBeNull();
  await expect(form).toBeHidden();
  await expect(page.getByRole("status").filter({ hasText: advanceCopy.sent })).toBeVisible();
  const row = links.getByRole("row").nth(1);
  await expect(row).toContainText("Advance, Natural hair patch");
  await expect(row.getByText(opsCopy.clients.links.states.open, { exact: true })).toBeVisible();
  // One open is all a client may hold, so the way to send another goes until it closes or is refunded.
  await expect(links.getByRole("button", { name: advanceCopy.open })).toHaveCount(0);
  // The button that sent it is gone, so the keyboard waits on the panel's heading, not on the page.
  await expect(links.getByRole("heading", { name: opsCopy.clients.links.title })).toBeFocused();
});

test("says why no advance link can be sent, and keeps the drawer open on a refusal", async ({ page }) => {
  const noSystem = { ...READY, advance: { ...READY.advance, state: "no_system" as const, hair_system: null } };
  await openClient(page, `/clients/${CLIENT.id}/payments`, { [READ_RECORD]: json(noSystem) });
  const refused = await advanceForm(page);
  await expect(refused.getByRole("button", { name: advanceCopy.send })).toBeDisabled();
  await expect(refused).toContainText(advanceCopy.refused.no_system);
  await expect(refused).not.toContainText(advanceCopy.rows.price);

  await openClient(page, `/clients/${CLIENT.id}/payments`, {
    [READ_RECORD]: json(READY),
    [SEND_ADVANCE]: json({ outcome: "open", amount: null }),
  });
  const raced = await advanceForm(page);
  await raced.getByRole("button", { name: advanceCopy.send }).click();
  await sendsIt(page).click();
  await expect(raced).toContainText(advanceCopy.refused.open);
  await expect(raced.getByRole("button", { name: advanceCopy.send })).toBeDisabled();

  // The price went between opening and sending: its figures go with it, as a drawer opened unpriced shows none.
  await openClient(page, `/clients/${CLIENT.id}/payments`, {
    [READ_RECORD]: json(READY),
    [SEND_ADVANCE]: json({ outcome: "unpriced", amount: null }),
  });
  const unpriced = await advanceForm(page);
  await unpriced.getByRole("button", { name: advanceCopy.send }).click();
  await sendsIt(page).click();
  await expect(unpriced).toContainText(advanceCopy.refused.unpriced);
  await expect(unpriced).not.toContainText(advanceCopy.rows.price);
  await expect(unpriced.getByRole("button", { name: advanceCopy.send })).toBeDisabled();

  await openClient(page, `/clients/${CLIENT.id}/payments`, {
    [READ_RECORD]: json(READY),
    [SEND_ADVANCE]: fails(503, "unavailable"),
  });
  const down = await advanceForm(page);
  await down.getByRole("button", { name: advanceCopy.send }).click();
  await sendsIt(page).click();
  await expect(down).toContainText(advanceCopy.errors.unavailable);
});

test("names an advance's payment, with the hair system it is towards", async ({ page }) => {
  const paid = {
    ...RECORD,
    payments: [
      {
        ...RECORD.payments[0],
        purpose: "advance" as const,
        hair_system: "Natural hair patch",
        visit: null,
        booking: null,
        custom_order: false,
      },
    ],
  };
  await openClient(page, `/clients/${CLIENT.id}/payments`, { [READ_RECORD]: json(paid) });
  const payment = page.getByRole("region", { name: opsCopy.clients.payments.title }).getByRole("row").nth(1);
  await expect(payment).toContainText(opsCopy.clients.payments.advance);
  await expect(payment).toContainText("Natural hair patch");
});

// An advance goes back only whole: its drawer says so where the amount box would be, and names no amount.
test("refunds an advance in full, with no amount to type", async ({ page }) => {
  const advance = { ...RECORD.payments[0], amount: 900_000, purpose: "advance" as const, visit: null };
  const sent: unknown[] = [];
  await openClient(page, `/clients/${CLIENT.id}/payments`, {
    [READ_RECORD]: json({ ...RECORD, payments: [advance] }),
    [`POST /api/payments/${advance.id}/refund`]: (route: Route) => {
      sent.push(route.request().postDataJSON());
      return json({ amount: 900_000 })(route);
    },
  });
  const copy = opsCopy.clients.payments;
  const payment = page.getByRole("region", { name: copy.title }).getByRole("row").nth(1);
  await payment.getByRole("button", { name: copy.refundAdvanceLabel("Rs. 9,000") }).click();
  const drawer = page.getByRole("dialog", { name: copy.refundAdvanceLabel("Rs. 9,000") });
  await expect(drawer).toContainText(`${copy.refundInFullLabel}${copy.refundInFull}`);
  await expect(drawer.getByRole("spinbutton")).toHaveCount(0);
  await drawer.getByRole("textbox", { name: copy.refundReason }).fill("Chose not to go ahead");
  const question = askRefund("Rs. 9,000", CLIENT.name);
  await drawer.getByRole("button", { name: question.yes }).click();
  expect(sent).toEqual([]);
  await yesTo(page, question).click();
  await expect(spokenOn(page)).toHaveText(copy.refundAsked("Rs. 9,000"));
  await expect(payment).toContainText(copy.refundAsked("Rs. 9,000"));
  await expect(page.getByRole("heading", { name: copy.title, exact: true })).toBeFocused();
  expect(sent).toEqual([{ reason: "Chose not to go ahead", key: expect.any(String), seen: advance.refunds }]);
});

// Another drawer's refund went first: nothing more is sent, and the list shows what is left now.
test("refuses a refund where another was sent since its drawer opened, and shows the latest", async ({ page }) => {
  const [paid] = RECORD.payments;
  const moved = {
    ...RECORD,
    payments: [{ ...paid, refunds: { given_back: 36_000, sent: 36_000, failed: 0, asked: 1 } }],
  };
  const record = changedBy(RECORD, moved, fails(409, "terms_changed"));
  await openClient(page, `/clients/${CLIENT.id}/payments`, {
    [READ_RECORD]: record.read,
    [`POST /api/payments/${paid?.id ?? ""}/refund`]: record.write,
  });
  const copy = opsCopy.clients.payments;
  const payment = page.getByRole("region", { name: copy.title }).getByRole("row").nth(1);
  await payment.getByRole("button", { name: copy.refundLabel("Rs. 2,360") }).click();
  const drawer = page.getByRole("dialog", { name: copy.refundLabel("Rs. 2,360") });
  await drawer.getByRole("textbox", { name: copy.refundReason }).fill("Visit cut short");
  await drawer.getByRole("spinbutton", { name: copy.refundAmount }).fill("500");
  const question = askRefund("Rs. 500", CLIENT.name);
  await drawer.getByRole("button", { name: question.yes }).click();
  await yesTo(page, question).click();
  await expect(page.getByRole("main").getByText(copy.refundErrors.terms_changed)).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(payment.getByRole("button", { name: copy.refundLabel("Rs. 2,000") })).toBeVisible();
});

// Razorpay would not make it, so nothing more has gone back, but it was asked for: the next drawer says so.
test("sends a refund again, once Razorpay would not make one, from a drawer opened since", async ({ page }) => {
  const [paid] = RECORD.payments;
  const refunds = { given_back: 0, sent: 0, failed: 0, asked: 1 };
  const moved = { ...RECORD, payments: [{ ...paid, refunds }] };
  const record = changedBy(RECORD, moved, fails(503, "unavailable"));
  const sent: { seen: object }[] = [];
  await openClient(page, `/clients/${CLIENT.id}/payments`, {
    [READ_RECORD]: record.read,
    [`POST /api/payments/${paid?.id ?? ""}/refund`]: (route: Route) => {
      sent.push(route.request().postDataJSON() as { seen: object });
      return sent.length === 1 ? record.write(route) : json({ amount: 236_000 })(route);
    },
  });
  const copy = opsCopy.clients.payments;
  const payment = page.getByRole("region", { name: copy.title }).getByRole("row").nth(1);
  const drawer = page.getByRole("dialog", { name: copy.refundLabel("Rs. 2,360") });
  const send = async () => {
    await payment.getByRole("button", { name: copy.refundLabel("Rs. 2,360") }).click();
    await drawer.getByRole("textbox", { name: copy.refundReason }).fill("Visit cut short");
    const question = askRefund("Rs. 2,360", CLIENT.name);
    await drawer.getByRole("button", { name: question.yes }).click();
    await yesTo(page, question).click();
  };
  await send();
  await expect(drawer.getByText(copy.refundErrors.unavailable)).toBeVisible();
  const read = page.waitForResponse((answer) => new URL(answer.url()).pathname === `/api/clients/${CLIENT.id}`);
  // Left by No to the question, then by the form's own way out.
  const cancel = drawer.getByRole("button", { name: DISMISS.cancel, exact: true });
  await cancel.click();
  await expect(yesTo(page, askRefund("Rs. 2,360", CLIENT.name))).toHaveCount(0);
  await cancel.click();
  await read;
  await send();
  await expect(spokenOn(page)).toHaveText(copy.refundAsked("Rs. 2,360"));
  await expect(payment).toContainText(copy.refundAsked("Rs. 2,360"));
  expect(sent.map(({ seen }) => seen)).toEqual([paid?.refunds, refunds]);
});

/** The question's button, once free visits are to be added or taken off. */
const adjusts = (page: Page, visits: number) => {
  const yes = opsCopy.clients.credits.adjusts(visits);
  return yesTo(page, { title: `${yes}?`, yes });
};

/** The form that changes a client's free service visits, opened from their panel. */
async function creditForm(page: Page) {
  await page
    .getByRole("region", { name: opsCopy.clients.credits.title })
    .getByRole("button", { name: opsCopy.clients.credits.adjust })
    .click();
  return page.getByRole("dialog", { name: opsCopy.clients.credits.title });
}

// A credit given or taken in error once needed SQL to put right.
test("puts a client’s credits right, with the reason, and shows the balance it answers", async ({ page }) => {
  const left = {
    visits: 1,
    earliest_expiry: "2028-01-03T06:00:00.000Z",
    from: [{ from: "referral" as const, reason: null, visits: 1 }],
  };
  const record = changedBy(RECORD, { ...RECORD, credits: left }, json(left));
  await openClient(page, `/clients/${CLIENT.id}/payments`, {
    [READ_RECORD]: record.read,
    [ADD_CREDITS]: record.write,
  });
  // Left and Use by, a row each, as the redesign draws them.
  const card = page.getByRole("region", { name: opsCopy.clients.credits.title });
  await expect(card).toContainText(`${opsCopy.clients.credits.left}2 visits`);
  await expect(card).toContainText(`${opsCopy.clients.credits.useBy}3 Jan 2028`);
  const credits = await creditForm(page);
  const save = credits.getByRole("button", { name: opsCopy.clients.credits.save });
  // Pressed with no figure, nothing is saved and the box is marked.
  await save.click();
  await expect(credits.getByLabel(opsCopy.clients.credits.change)).toHaveAttribute("aria-invalid", "true");

  await credits.getByLabel(opsCopy.clients.credits.change).fill("-1");
  await credits.getByRole("radio", { name: "Correction" }).check();
  const sent = page.waitForRequest((request) => request.url().endsWith("/credits") && request.method() === "POST");
  await save.click();
  await adjusts(page, -1).click();
  expect((await sent).postDataJSON()).toEqual({ visits: -1, reason: "correction" });

  // The drawer closes once saved, and the section says what the change left them with.
  await expect(credits).toBeHidden();
  const saved = opsCopy.clients.credits.saved(1);
  await expect(page.getByRole("status").filter({ hasText: saved })).toHaveText(saved);
  // The page's figures read the balance the API answered.
  await expect(glanceFigure(page, opsCopy.clients.glance.freeVisits)).toHaveText("1");
});

// Left then and made again, a change still on its way would be made twice.
test("keeps the credits' drawer open until a change is answered", async ({ page }) => {
  const released = gate();
  await openClient(page, `/clients/${CLIENT.id}/payments`, {
    [ADD_CREDITS]: async (route) => {
      await released.passed;
      await fails(503, "unavailable")(route);
    },
  });
  const credits = await creditForm(page);
  await credits.getByLabel(opsCopy.clients.credits.change).fill("1");
  await credits.getByRole("radio", { name: "Goodwill" }).check();
  const cross = credits.getByRole("button", { name: opsCopy.CLOSE });
  await expect(cross).toBeVisible();
  await credits.getByLabel(opsCopy.clients.credits.change).press("Enter");
  await adjusts(page, 1).click();
  await expect(cross).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(credits).toBeVisible();
  released.open();
  await expect(cross).toBeVisible();
  await expect(credits.getByRole("alert")).toBeVisible();
});

test("takes no change of nought, or of more than twelve visits either way", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}/payments`);
  const credits = await creditForm(page);
  await credits.getByRole("radio", { name: "Goodwill" }).check();
  const field = credits.getByLabel(opsCopy.clients.credits.change);
  const save = credits.getByRole("button", { name: opsCopy.clients.credits.save });
  for (const typed of ["0", "13", "-13", "two"]) {
    await field.fill(typed);
    await save.click();
    await expect(field, typed).toBeFocused();
    await expect(field, typed).toHaveAttribute("aria-invalid", "true");
  }
  await field.fill("12");
  await expect(field).not.toHaveAttribute("aria-invalid", "true");
});

test("says so when the API would take away more than the client holds", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}/payments`, {
    [ADD_CREDITS]: fails(400, "invalid_request"),
  });
  const credits = await creditForm(page);
  await credits.getByLabel(opsCopy.clients.credits.change).fill("-5");
  await credits.getByRole("radio", { name: "Correction" }).check();
  await credits.getByRole("button", { name: opsCopy.clients.credits.save }).click();
  await adjusts(page, -5).click();
  await expect(credits.getByRole("alert")).toContainText(/^Add up to 12, or remove up to\s\d+\.$/);
});

// The redesign's Visits and Payments (docs/decisions/0331-a-clients-pages-as-drawn.md).
test("reads a consultation closed with no outcome as done", async ({ page }) => {
  const [past] = RECORD.visits.past;
  const consultation = {
    ...past,
    id: "77777777-7777-4777-8777-000000000009",
    date: "2027-08-02",
    type: "consultation" as const,
    outcome: null,
    status: "completed" as const,
  };
  await openClient(page, `/clients/${CLIENT.id}/visits`, {
    [READ_RECORD]: json({ ...RECORD, visits: { ...RECORD.visits, past: [...RECORD.visits.past, consultation] } }),
  });
  await expect(page.getByRole("row").filter({ hasText: opsCopy.clients.visits.types.consultation })).toContainText(
    opsCopy.clients.visits.outcomes.done,
  );
});

test("says how each payment was made, and where the free visits came from", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}/payments`);
  const paid = page.getByRole("region", { name: opsCopy.clients.payments.title }).getByRole("row").nth(1);
  const upi = ledger.methods.upi;
  if (upi === undefined) throw new Error("Ledger names no UPI");
  await expect(paid).toContainText(upi);
  const card = page.getByRole("region", { name: opsCopy.clients.credits.title });
  await expect(card).toContainText(`${opsCopy.clients.credits.from}1 referral reward; 1 remedy, technician late`);
});

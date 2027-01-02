// Every word and figure the client app says of money, on Payments, on one payment or refund and on the hair patch pages,
// drawn from answers held to the API's contract: a page drawn another way says the same, in the same order. Every name,
// code and figure is made up.

import { act, createElement, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CreditLine, Entry, EntryDetail, Me, OwedPayment, Price } from "../../apps/app/src/api.ts";
import { payments } from "../../apps/app/src/content.ts";
import { HairSystemScreen } from "../../apps/app/src/home/HairSystemScreen.tsx";
import { HairSystemsScreen } from "../../apps/app/src/home/HairSystemsScreen.tsx";
import { EntryScreen } from "../../apps/app/src/payments/EntryScreen.tsx";
import { PaymentsScreen } from "../../apps/app/src/payments/PaymentsScreen.tsx";
import { SessionContext } from "../../apps/app/src/session.ts";
import { forgetKept } from "../../packages/ui/useLoad.ts";
import { me } from "./app-home-network.ts";
import { somebodyIn } from "./app-somebody-in.ts";
import { contractChecked } from "./contract-fetch.ts";

type Payment = Extract<EntryDetail, { kind: "payment" }>;
type Refund = Extract<EntryDetail, { kind: "refund" }>;

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SERVICE = { id: uuid(900), date: "2030-09-19", type: "service" } as const;
const FIT = { id: uuid(901), date: "2030-09-01", type: "first_fit" } as const;
const MISSED = {
  ...{ waited_minutes: 16, charge: null, dispute: null, disputable: false },
  ...{ dispute_closed_at: null, dispute_until: null },
};

const payment = (over: Partial<Payment> = {}): Payment => ({
  ...{ kind: "payment", id: uuid(1), date: "2030-09-10", amount: 236000, amount_ex_gst: 200000, gst_percent: 18 },
  ...{ visit: SERVICE, booking: null, custom_order: false, status: "captured", method: "upi", reference: "MM-4182" },
  ...{ refunded_amount: 0, utr: null, purpose: "visit", hair_system: null, charge: null, no_show: null },
  ...{ discount_code: null, open_refunds: [] },
  documents: { invoice: uuid(800), invoice_comes: null, fitted_on: null, receipt: uuid(801) },
  ...over,
});
const refund = (over: Partial<Refund> = {}): Refund => ({
  ...{ kind: "refund", id: uuid(2), payment_id: uuid(1), date: "2030-09-14", amount: 100000, amount_ex_gst: 84746 },
  ...{ gst_percent: 18, visit: FIT, booking: null, custom_order: false, status: "processed", made_again: false },
  ...{ destination: "card", speed: "normal" },
  ...over,
});
const none = { invoice: null, invoice_comes: null, fitted_on: null, receipt: null };
const late = {
  change: "cancelled",
  at: "2030-09-19T03:44:00.000Z",
  visit_started_at: "2030-09-19T04:30:00.000Z",
} as const;
const open = { id: uuid(3), date: "2030-09-15", amount: 50000, status: "created", speed: "normal" } as const;

/** One payment or refund for each thing that may be so of it. */
const ENTRIES: Readonly<Record<string, EntryDetail>> = {
  paid: payment(),
  "being taken, no method or reference": payment({ status: "authorized", method: null, reference: null }),
  "no GST yet": payment({ amount_ex_gst: null, gst_percent: null }),
  "an advance": payment({ purpose: "advance", visit: null, hair_system: "Mane Man Natural" }),
  "made to order": payment({ custom_order: true, visit: null }),
  "a late fee": payment({ purpose: "late_fee" }),
  "a booking under way": payment({
    ...{ visit: null, booking: { type: "service", date: "2030-09-25", under_way: true }, documents: none },
  }),
  "a booking let go": payment({
    ...{ visit: null, booking: { type: "service", date: "2030-09-25", under_way: false }, documents: none },
  }),
  "a code": payment({ discount_code: { code: "SEPTEMBER", amount_off: 10000, took_off: 11800 } }),
  "charged late": payment({ charge: { ...late, amount: 50000 } }),
  "missed, under review": payment({ no_show: { ...MISSED, decision: "undecided" } }),
  "missed, charged": payment({ no_show: { ...MISSED, decision: "charged" } }),
  "missed, not charged": payment({ no_show: { ...MISSED, decision: "waived" } }),
  "refunded in part": payment({ status: "partially_refunded", refunded_amount: 50000 }),
  "refunded in full": payment({
    status: "refunded",
    refunded_amount: 236000,
    documents: { ...none, receipt: uuid(801) },
  }),
  "refunds on their way": payment({
    open_refunds: [open, { ...open, id: uuid(4), date: "2030-09-01" }, { ...open, id: uuid(5), status: "failed" }],
  }),
  "invoice within the hour": payment({ visit: { ...SERVICE, date: "2030-09-20" }, documents: none }),
  "invoice after the visit": payment({ documents: { ...none, invoice_comes: "after_visit" } }),
  "invoice late": payment({ visit: { ...SERVICE, date: "2030-09-10" }, documents: none }),
  "a refund landed": refund(),
  "a refund on its way": refund({ status: "created" }),
  "a refund past ten days": refund({ status: "created", date: "2030-09-09" }),
  "a refund delayed": refund({ status: "failed" }),
  "a refund sent again": refund({ status: "failed", made_again: true }),
  "a refund of an unknown booking": refund({ visit: null, destination: null, speed: null }),
};

const credit = (n: number, over: Partial<CreditLine>): CreditLine => ({
  ...{ id: uuid(600 + n), date: "2030-08-20", event: "used", visits: -1, visit: SERVICE, source: null },
  ...{ referral_side: null, no_show: null },
  ...over,
});
const CREDITS = [
  credit(1, {}),
  credit(2, { event: "lost" }),
  credit(3, { event: "returned", visits: 1 }),
  credit(4, { event: "expired", visit: null, visits: -2 }),
  credit(5, { event: "added", visit: null, visits: 2, source: "referral", referral_side: "friend" }),
  credit(6, { event: "used", no_show: { ...MISSED, decision: "charged" } }),
];
const OWED: OwedPayment[] = [
  {
    ...{ purpose: "visit", visit_id: uuid(902), date: "2030-09-18", amount: 2950000 },
    ...{ product: "Mane Man Natural hair patch", url: "https://rzp.io/i/made-up" },
  },
  { purpose: "advance", visit_id: null, date: "2030-09-17", amount: 500000, product: "Mane Man Skin", url: null },
];

/** A detail as the list has it, which says no more of it than the API's list does. */
function inList(entry: EntryDetail, id: number): Entry {
  const row: Record<string, unknown> = { ...entry, id: uuid(id) };
  delete row.open_refunds;
  delete row.documents;
  return row as unknown as Entry;
}

const price = (rupees: number): Price => ({
  ...{ amount: rupees * 118, amount_ex_gst: rupees * 100, gst_percent: 18 },
});
const PACKAGE = {
  ...{ code: "natural", name: "Mane Man Natural", description: "Fine mono", service_every_days: 30 },
  replace_after_months: 6,
};

/** What the page says, a piece of text at a time, as it is read from its top. */
async function saidBy(screen: ReactElement, answers: Readonly<Record<string, object>>, person: Partial<Me> = {}) {
  forgetKept();
  vi.stubGlobal(
    "fetch",
    contractChecked("client", (url) => {
      const body = answers[new URL(url, "https://fake.maneman.test").pathname];
      return body === undefined ? undefined : Response.json(body);
    }),
  );
  const page = document.createElement("div");
  document.body.append(page);
  const root = createRoot(page);
  const session = { me: { ...me(), ...person }, offline: false, refresh: vi.fn(), reread: vi.fn(), logOut: vi.fn() };
  await act(async () => {
    root.render(createElement(SessionContext, { value: session }, screen));
    await Promise.resolve();
  });
  await vi.waitFor(() => {
    expect(page.querySelector('main [role="status"]')).toBeNull();
  });
  // A document not ready opens its line.
  for (const closed of page.querySelectorAll<HTMLButtonElement>("main [aria-expanded=false]")) {
    act(() => {
      closed.click();
    });
  }
  const texts = document.createTreeWalker(page.querySelector("main") ?? page, NodeFilter.SHOW_TEXT);
  const said: string[] = [];
  while (texts.nextNode() !== null) said.push((texts.currentNode.textContent ?? "").replaceAll("\u00a0", " ").trim());
  act(() => {
    root.unmount();
  });
  page.remove();
  return said.filter((each) => each !== "").join(" | ");
}

beforeEach(async () => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ now: new Date("2030-09-20T06:00:00Z"), toFake: ["Date"] });
  await somebodyIn();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("says the same of one payment or refund, whatever is so of it", async () => {
  const said: Record<string, string> = {};
  for (const [name, entry] of Object.entries(ENTRIES))
    said[name] = await saidBy(createElement(EntryScreen, { id: entry.id }), { [`/api/payments/${entry.id}`]: entry });
  expect(said).toMatchSnapshot();
});

it("says the same of them all in the list, with what is owed and the free visits", async () => {
  const entries = Object.values(ENTRIES).map((entry, at) => inList(entry, at + 20));
  const list = { entries, credits: CREDITS, owed: OWED };
  expect(await saidBy(createElement(PaymentsScreen), { "/api/payments": list })).toMatchSnapshot();
  const nothing = { entries: [], credits: [], owed: [] };
  const lines = async (person: Partial<Me>) =>
    saidBy(createElement(PaymentsScreen), { "/api/payments": nothing }, person);
  expect([await lines({}), await lines({ state: "fitted" })]).toMatchSnapshot();
});

it("says the same of a hair patch's price, before the consultation, after it and once fitted", async () => {
  const parts = { hair_system: price(23000), service_visit: price(2000) };
  const unpriced = {
    first_fit: null,
    first_fit_parts: null,
    service: null,
    replacement: null,
    replacement_parts: null,
  };
  const priced = {
    ...{ first_fit: price(25000), first_fit_parts: parts, service: price(2000) },
    ...{ replacement: price(20000), replacement_parts: null },
  };
  const screen = createElement(HairSystemsScreen);
  const compared = (money: object) => ({ "/api/packages": { packages: [{ ...PACKAGE, ...money }] } });
  expect([
    await saidBy(screen, compared(unpriced)),
    await saidBy(screen, compared(priced)),
    await saidBy(screen, compared(priced), { state: "fitted" }),
  ]).toMatchSnapshot();
  const visits = { upcoming: [], past: [], their_patches: [], history: HISTORY };
  expect(await saidBy(createElement(HairSystemScreen), { "/api/visits": visits }, WEARS)).toMatchSnapshot();
});

const HISTORY = {
  ...{ visits: 1, services: 0, replacements: 0, first_fit_on: null, last_visit_on: null, spend: 0 },
  ...{ spend_has_gst: false, replacement_due: null },
};
const WEARS = {
  state: "fitted",
  hair_system: {
    ...{ name: "Mane Man Natural", package: "natural", fitted_on: "2030-06-01", due_on: "2030-12-01" },
    ...{ last_service_on: null, next_service_on: "2030-09-25", replacement_opens_on: "2030-11-01" },
    replace_after_months: 6,
  },
} as unknown as Partial<Me>;

it("keeps the words these pages are read for", () => {
  expect([payments.status.partially_refunded, payments.lateRefund, payments.unavailable.notify]).toEqual([
    "Partly refunded",
    "Refund late",
    "Ask us for it",
  ]);
});

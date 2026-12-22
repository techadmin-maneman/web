// The add-ons on a visit's invoice in Books: each its own line, named, under its SAC at its own GST, beside the visit's
// (docs/decisions/0431-add-ons.md). Rohit's service visit on Sunday 20 September, Rs. 2,100 with its 5% GST.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { NO_GST, type GstRegistration } from "../../../src/config/gst.ts";
import { raiseBooksInvoices } from "../../../src/domain/books/books-invoices.ts";
import { createAlertOnce, createResolveAlert } from "../../../src/domain/platform/alerts.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { createStubBooks, type StubBooks } from "../../../src/providers/books/stub.ts";
import { addOnsSet, DYE, SCALP } from "../booking/add-on-fixtures.ts";
import { aPayment, aPaymentLink, aPerson, aVisit } from "../fixtures/index.ts";
import { NOW } from "../helpers.ts";

const PERSON = "11111111-1111-4111-8111-111111111111";
const VISIT = "22222222-2222-4222-8222-222222222222";
const AFTER = new Date("2026-09-23T08:00:00.000Z");
const REGISTERED: GstRegistration = { gstin: "06AAACM0000A1Z5", stateCode: "HR" };

function invoicePass(books: StubBooks, gst: GstRegistration = REGISTERED) {
  const alert = () => Promise.resolve();
  const deps = {
    books,
    alertOnce: createAlertOnce({ db: env.DB, alert, now: () => AFTER, environment: "local", log: createLogger() }),
    resolveAlert: createResolveAlert({ db: env.DB, now: () => AFTER }),
  };
  return raiseBooksInvoices({
    ...{ db: env.DB, deps, options: { labelAsTest: false, gst }, now: AFTER },
    ...{ log: createLogger(), budget: createCallBudget(Infinity) },
  });
}

/** An add-on on the visit: booked with it, or added at it, agreed unless told; its amount as it was written. */
async function addOn(
  addOnOf: { readonly code: string; readonly price: { readonly amount: number; readonly amount_ex_gst: number } },
  from: "booking" | "visit",
  state: { readonly agreed?: boolean; readonly removed?: boolean } = {},
) {
  const at = NOW.toISOString();
  await env.DB.prepare(
    `INSERT INTO appointment_add_ons (appointment_id, add_on, added_at, added_from, minutes, amount, amount_ex_gst,
       gst_percent, agreed_at, removed_at)
     VALUES (?1, ?2, ?3, ?4, 30, ?5, ?6, 5, ?7, ?8)`,
  )
    .bind(
      ...[VISIT, addOnOf.code, at, from, addOnOf.price.amount, addOnOf.price.amount_ex_gst],
      ...[state.agreed === false ? null : at, state.removed === true ? at : null],
    )
    .run();
}

/** A captured payment on the visit: its own, or the one that paid an add-on's own link. */
async function paid(amount: number, forAddOn?: string) {
  const payment = await aPayment({ person_id: PERSON, appointment_id: VISIT, amount, kind: "visit" });
  if (forAddOn === undefined) return;
  await aPaymentLink({
    ...{ add_on_appointment_id: VISIT, add_on: forAddOn, tier: "standard", amount, gst_percent: 5 },
    ...{ razorpay_payment_id: payment.razorpay_payment_id, paid_at: NOW.toISOString() },
  });
}

beforeEach(async () => {
  await addOnsSet(NOW);
  await aPerson({ id: PERSON });
  await env.DB.prepare(
    "UPDATE services SET books_item_id = 'item-service' WHERE kind = 'service' AND tier = 'standard'",
  ).run();
  await aVisit({
    ...{ id: VISIT, person_id: PERSON, type: "service", tier: "standard", status: "completed" },
    ...{ window_start: "2026-09-20T04:30:00.000Z", window_end: "2026-09-20T06:30:00.000Z" },
  });
});

describe("an add-on on a visit's invoice", () => {
  it("is a line of its own, named, under its SAC at its GST: one booked with the visit, one paid by its own link", async () => {
    await addOn(DYE, "booking");
    await addOn(SCALP, "visit");
    await paid(210_000 + DYE.price.amount);
    await paid(SCALP.price.amount, SCALP.code);
    const books = createStubBooks();

    expect(await invoicePass(books)).toEqual({ raised: 1, issued: 1 });
    const [invoice] = books.made.invoices;
    expect(invoice?.line).toMatchObject({ itemId: "item-service", rate: 210_000, discount: 0 });
    const tax = { percent: 5, intraState: true };
    expect(invoice?.addOns).toEqual([
      { name: "Dye", description: "", rate: 80_000, gstCode: "999721", tax },
      { name: "Scalp care", description: "", rate: 50_000, gstCode: "999721", tax },
    ]);
  });

  it("leaves out one taken off and one the client never agreed to, and a visit with none has no add-on lines", async () => {
    await addOn(DYE, "visit", { agreed: false });
    await addOn(SCALP, "visit", { removed: true });
    await paid(210_000);
    const books = createStubBooks();

    expect(await invoicePass(books)).toEqual({ raised: 1, issued: 1 });
    expect(books.made.invoices[0]?.addOns).toBeUndefined();
  });

  it("leaves the visit at its own price where one booked with it was taken off, its part of the payment given back", async () => {
    await addOn(DYE, "booking", { removed: true });
    await paid(210_000 + DYE.price.amount);
    const books = createStubBooks();

    expect(await invoicePass(books)).toEqual({ raised: 1, issued: 1 });
    const [invoice] = books.made.invoices;
    expect(invoice?.line).toMatchObject({ rate: 210_000, discount: 0 });
    expect(invoice?.addOns).toBeUndefined();
  });

  it("leaves out one booked with a visit paid at the visit and taken off before it was paid, never asked for", async () => {
    await addOn(DYE, "booking", { removed: true });
    await aPayment({
      person_id: PERSON,
      appointment_id: VISIT,
      amount: 210_000,
      kind: "visit",
      created_at: AFTER.toISOString(),
    });
    const books = createStubBooks();

    expect(await invoicePass(books)).toEqual({ raised: 1, issued: 1 });
    const [invoice] = books.made.invoices;
    expect(invoice?.line).toMatchObject({ rate: 210_000, discount: 0 });
    expect(invoice?.addOns).toBeUndefined();
  });

  it("takes a code's share off one booked with the visit, as the code took it off the whole the client paid", async () => {
    // 10% off before GST: Rs. 200 off the visit's Rs. 2,000, Rs. 76 off dye's Rs. 761.90; Rs. 2,610 paid in all.
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO discount_codes (id, code, kind, value, covers_first_fit, covers_service, covers_replacement,
           once_per_client, created_by, created_at)
         VALUES ('code-1', 'TENPC', 'percent', 10, 0, 1, 0, 1, 'ops@localhost', ?1)`,
      ).bind(NOW.toISOString()),
      env.DB.prepare(
        `INSERT INTO discount_code_uses (id, code_id, person_id, appointment_id, given_by, given_by_id, created_at)
         VALUES ('use-1', 'code-1', ?1, ?2, 'ops', 'ops@localhost', ?3)`,
      ).bind(PERSON, VISIT, NOW.toISOString()),
    ]);
    await addOn(DYE, "booking");
    await paid(261_000);
    const books = createStubBooks();

    expect(await invoicePass(books)).toEqual({ raised: 1, issued: 1 });
    const [invoice] = books.made.invoices;
    expect(invoice?.addOns?.map((line) => line.rate)).toEqual([72_000]);
    expect(invoice?.line).toMatchObject({ rate: 210_000, discount: 20_000 });
  });

  describe("under a code in percent whose cap the whole reached", () => {
    // 10% off before GST and Rs. 250 at most: Rs. 1,890 for the visit alone, Rs. 2,637 with dye, Rs. 3,137 with both.
    beforeEach(async () => {
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO discount_codes (id, code, kind, value, cap, covers_first_fit, covers_service, covers_replacement,
             once_per_client, created_by, created_at)
           VALUES ('code-1', 'CAPPED', 'percent', 10, 25000, 0, 1, 0, 1, 'ops@localhost', ?1)`,
        ).bind(NOW.toISOString()),
        env.DB.prepare(
          `INSERT INTO discount_code_uses (id, code_id, person_id, appointment_id, given_by, given_by_id, created_at)
           VALUES ('use-1', 'code-1', ?1, ?2, 'ops', 'ops@localhost', ?3)`,
        ).bind(PERSON, VISIT, NOW.toISOString()),
      ]);
    });

    it("sells each for what the visit cost with it less what it would have cost without it", async () => {
      await addOn(DYE, "booking");
      await addOn(SCALP, "booking");
      await paid(313_700);
      const books = createStubBooks();

      expect(await invoicePass(books)).toEqual({ raised: 1, issued: 1 });
      const [invoice] = books.made.invoices;
      expect(invoice?.addOns?.map((line) => line.rate)).toEqual([74_700, 50_000]);
      expect(invoice?.line).toMatchObject({ rate: 210_000, discount: 20_000 });
    });

    it("leaves the visit and the one kept at what they cost without the one taken off", async () => {
      await addOn(DYE, "booking", { removed: true });
      await addOn(SCALP, "booking");
      await paid(313_700);
      const books = createStubBooks();

      expect(await invoicePass(books)).toEqual({ raised: 1, issued: 1 });
      const [invoice] = books.made.invoices;
      expect(invoice?.addOns?.map((line) => line.rate)).toEqual([45_000]);
      expect(invoice?.line).toMatchObject({ rate: 210_000, discount: 20_000 });
    });
  });

  it("takes what a fixed code left over from the visit off one booked with it, never selling the visit below nothing", async () => {
    // Rs. 2,500 off before GST, more than the visit's Rs. 2,000: the visit is sold for nothing, and the Rs. 275 paid is
    // dye's.
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO discount_codes (id, code, kind, value, covers_first_fit, covers_service, covers_replacement,
           once_per_client, created_by, created_at)
         VALUES ('code-1', 'GOODWILL', 'amount', 250000, 0, 1, 0, 1, 'ops@localhost', ?1)`,
      ).bind(NOW.toISOString()),
      env.DB.prepare(
        `INSERT INTO discount_code_uses (id, code_id, person_id, appointment_id, given_by, given_by_id, created_at)
         VALUES ('use-1', 'code-1', ?1, ?2, 'ops', 'ops@localhost', ?3)`,
      ).bind(PERSON, VISIT, NOW.toISOString()),
    ]);
    await addOn(DYE, "booking");
    await paid(27_500);
    const books = createStubBooks();

    expect(await invoicePass(books)).toEqual({ raised: 1, issued: 1 });
    const [invoice] = books.made.invoices;
    expect(invoice?.addOns?.map((line) => line.rate)).toEqual([27_500]);
    // The code's whole Rs. 2,000 before GST off the visit's Rs. 2,100: nothing.
    expect(invoice?.line).toMatchObject({ rate: 210_000, discount: 200_000 });
  });

  it("charges no tax on it while GST is off", async () => {
    await addOn(DYE, "booking");
    await paid(210_000 + DYE.price.amount);
    const books = createStubBooks();

    expect(await invoicePass(books, NO_GST)).toEqual({ raised: 1, issued: 1 });
    expect(books.made.invoices[0]?.addOns).toEqual([
      { name: "Dye", description: "", rate: 80_000, gstCode: "999721", tax: null },
    ]);
  });
});

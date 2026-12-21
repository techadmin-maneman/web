// Booking a visit from the console (src/routes/ops/visits.ts): every kind, for a client ops are talking to. A paid
// visit holds its slot while a Razorpay payment link is open and is booked once the link is paid; a free one, one a
// credit pays for, and a consultation and fit in one visit are booked at once. NOW is Monday 21 September 2026,
// 12 noon in India, so the first bookable day is Tuesday the 22nd. Every name, number and price is made up.

import { aGenericFirstFit, aPackage } from "../fixtures/index.ts";
import { anAdvance } from "../fixtures/payments.ts";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { startBooking } from "../../../src/domain/booking/bookings.ts";
import { holdSlot } from "../../../src/domain/booking/hold-slot.ts";
import { heldToPayOf } from "../../../src/domain/booking/held-bookings.ts";
import { outstandingTasks } from "../../../src/domain/ops/tasks.ts";
import { TASK_SLA_HOURS } from "../../../src/policy/tasks.ts";
import { type PaymentsProvider } from "../../../src/providers/payments/index.ts";
import { createStubPayments, type StubPayments } from "../../../src/providers/payments/stub.ts";
import { ProviderError } from "../../../src/providers/provider-error.ts";
import { erasePerson } from "../../../src/domain/privacy/erasure.ts";
import { createLogger } from "../../../src/log.ts";
import {
  A_REFERENCE,
  appFor,
  captureLogs,
  fakeDependencies,
  LOCAL_SETTINGS,
  markDatabase,
  NOW,
  request,
  deliverRazorpay,
} from "../helpers.ts";
import {
  IMRAN,
  SANDEEP,
  ROHIT,
  NATURAL,
  SERVICE_PRICE,
  WEDNESDAY,
  bindings,
  technician,
  rohit,
  makeCode,
  holdOf,
  holdsCount,
  visit,
} from "./ops-visits-fixtures.ts";
import { asClient, signedIn } from "../clients.ts";

/** The first reference of NOW's year, which the first link ops send takes before any payment. */

let payments: StubPayments;

/** What a test may change about the console: its payments and staging's handsets. */
interface Vendors {
  readonly payments?: PaymentsProvider;
  readonly allowlist?: string[];
}

const opsApp = (vendors: Vendors = {}) => {
  const deps = fakeDependencies({ payments: vendors.payments ?? payments });
  const allowlist = vendors.allowlist ?? LOCAL_SETTINGS.messaging.allowlist;
  const settings = { messaging: { ...LOCAL_SETTINGS.messaging, allowlist } };
  return appFor("local", deps, settings, "ops");
};

const book = (body: object, vendors: Vendors = {}) =>
  request(
    opsApp(vendors),
    "/api/visits",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://maneman.test" },
      body: JSON.stringify(body),
    },
    bindings(),
  );

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await aGenericFirstFit();
  payments = createStubPayments();
  await technician(IMRAN, "Imran Qureshi", "IQ");
  await technician(SANDEEP, "Sandeep Rawat", "SR");
  await aPackage({ code: NATURAL.tier, name: NATURAL.name, firstFit: NATURAL.amount, validFrom: "2026-09-01" });
});

/** Rohit wears a hair patch due to be replaced. */
const dueForReplacement = () =>
  env.DB.prepare(
    `INSERT INTO pieces (id, fsm_id, person_id, piece_code, base, supplier_lot, fitted_at, replacement_due_at, synced_at)
     VALUES ('piece-1', 'piece-1', ?1, 'MM-STD-4417-C', 'Mono', 'L-2704', '2026-03-01', '2026-09-01', ?2)`,
  )
    .bind(ROHIT, NOW.toISOString())
    .run();

describe("POST /api/visits: a paid visit goes out as a payment link", () => {
  it("holds the slot and sends a link for the visit's price that closes with the hold; nothing is booked yet", async () => {
    await rohit("consulted");
    const answer = await book({
      client: ROHIT,
      kind: "first_fit",
      tier: NATURAL.tier,
      date: "2026-09-25",
      window: "morning",
    });
    expect(answer.status).toBe(201);
    const body = await answer.json<
      { hold_id: string; link: { url: string; open_until: string } } & Record<string, unknown>
    >();
    expect(body).toMatchObject({
      outcome: "awaiting_payment",
      pays: "link",
      visit_id: null,
      price: { amount: NATURAL.amount },
      service: { tier: NATURAL.tier, name: NATURAL.name },
      link: { open_until: "2026-09-22T06:30:00.000Z" },
    });
    // The client reads a reference on Razorpay's page that their receipt repeats, not the hold's ID.
    expect(payments.made.links).toEqual([
      {
        amount: NATURAL.amount,
        reference: A_REFERENCE,
        description: "Mane Man Natural · Fri 25 Sep, morning",
        customer: { name: "Rohit Malhotra", contact: "+919810000001" },
        notes: { hold_id: body.hold_id, person_id: ROHIT },
        closesAt: new Date("2026-09-22T06:30:00.000Z"),
        notify: true,
      },
    ]);
    const hold = await holdOf(body.hold_id);
    expect(hold).toMatchObject({
      state: "held",
      confirmed_at: null,
      pay_by_link: 1,
      payment_link_url: body.link.url,
      reference: payments.made.links[0]?.reference,
      razorpay_order_id: null,
      expires_at: "2026-09-22T06:30:00.000Z",
    });
    expect(hold?.payment_link_id).toMatch(/^plink_stub_/);
    expect(payments.made.orders).toEqual([]);
  });

  // Staging texted every link, whoever the number belonged to.
  it("makes the link but has Razorpay text it only to a number on staging's allowlist", async () => {
    await rohit("fitted");
    const logs = captureLogs();
    const visit = { client: ROHIT, kind: "service", date: WEDNESDAY, window: "evening" };
    expect((await book(visit, { allowlist: ["+919810000777"] })).status).toBe(201);
    expect(payments.made.links).toMatchObject([{ notify: false }]);
    expect(logs.lines()).toContainEqual(expect.objectContaining({ event: "payment_link_not_texted" }));
  });

  it("takes a discount code off a paid service visit's link before GST", async () => {
    await rohit("fitted");
    await makeCode();
    const answer = await book({ client: ROHIT, kind: "service", date: WEDNESDAY, window: "evening", code: "TENPC" });
    expect(answer.status).toBe(201);
    const body = await answer.json<{ hold_id: string }>();
    expect(payments.made.links[0]?.amount).toBe(SERVICE_PRICE * 0.9);
    const use = await env.DB.prepare("SELECT amount_off FROM discount_code_uses WHERE hold_id = ?1")
      .bind(body.hold_id)
      .first();
    expect(use).toEqual({ amount_off: SERVICE_PRICE * 0.1 });
  });

  it("refuses a code that does not apply, and holds nothing", async () => {
    await rohit("fitted");
    const answer = await book({ client: ROHIT, kind: "service", date: WEDNESDAY, window: "evening", code: "NOPE1" });
    expect(answer.status).toBe(422);
    expect(await answer.json()).toMatchObject({ error: { code: "code_not_applicable" } });
    expect(await holdsCount()).toBe(0);
  });

  it("lets the slot go, and says so, when Razorpay cannot make the link", async () => {
    await rohit("fitted");
    const down: PaymentsProvider = {
      ...createStubPayments(),
      createPaymentLink: () => Promise.reject(new ProviderError(503, "SERVER_ERROR", "down")),
      findPaymentLink: () => Promise.resolve(null),
    };
    const answer = await book(
      { client: ROHIT, kind: "service", date: WEDNESDAY, window: "evening" },
      { payments: down },
    );
    expect(answer.status).toBe(503);
    expect(await answer.json()).toMatchObject({ error: { code: "unavailable" } });
    expect(await holdsCount()).toBe(0);
  });

  // Let go there, its link stayed open with nothing to say whose it was, and the next booking sent a second.
  it.each([
    ["cancels the link Razorpay did make once it answers, and lets the slot go", false, 0, 1],
    ["keeps the slot while Razorpay still cannot say whether it made the link", true, 1, 0],
  ])("%s", async (_what, down, held, cancelled) => {
    await rohit("fitted");
    const stub = createStubPayments();
    let asked = 0;
    const unsure: PaymentsProvider = {
      ...stub,
      createPaymentLink: async (link) => {
        await stub.createPaymentLink(link);
        throw new ProviderError(0, "TIMEOUT", "no answer");
      },
      findPaymentLink: (reference) => {
        asked += 1;
        return down || asked === 1 ? Promise.reject(new Error("down")) : stub.findPaymentLink(reference);
      },
    };
    const service = { client: ROHIT, kind: "service", date: WEDNESDAY, window: "evening" };
    const answer = await book(service, { payments: unsure });
    expect(answer.status).toBe(503);
    expect([await holdsCount(), stub.made.cancelledLinks.length]).toEqual([held, cancelled]);
  });

  // Kept for a client we have fitted, whose service is refused for none held, the hold showed nowhere in the console, and
  // the same time tried again was "not free any more".
  it("books it on the next try once Razorpay answers, the earlier one's link cancelled and its time free", async () => {
    await rohit("fitted");
    const payments = createStubPayments();
    const answering = { ...payments };
    payments.createPaymentLink = async (link) => {
      await answering.createPaymentLink(link);
      throw new ProviderError(0, "TIMEOUT", "no answer");
    };
    payments.findPaymentLink = () => Promise.reject(new Error("down"));
    const press = async () =>
      (await book({ client: ROHIT, kind: "service", date: WEDNESDAY, window: "evening" }, { payments })).status;
    const standing = async () => [await holdsCount(), payments.made.cancelledLinks.length];
    expect(await press()).toBe(503);
    // Pressed again at once, the first may still be making its link.
    const down = { ...payments };
    Object.assign(payments, answering);
    expect([await press(), ...(await standing())]).toEqual([503, 1, 0]);
    await env.DB.prepare("UPDATE slot_holds SET created_at = '2026-09-21T06:25:00.000Z' WHERE state = 'held'").run();
    Object.assign(payments, down);
    expect([await press(), ...(await standing())]).toEqual([503, 1, 0]);

    Object.assign(payments, answering);
    expect(await press()).toBe(201);
    expect([await holdsCount(), payments.made.cancelledLinks.length, payments.made.links.length]).toEqual([1, 1, 2]);
  });

  // Razorpay had made the link and texted it, and the client paid before its webhook came: a second went to them.
  it("sends no second link to a client who has paid the one Razorpay could not say it made", async () => {
    await rohit("fitted");
    const payments = createStubPayments();
    const answering = { ...payments };
    payments.createPaymentLink = async (link) => {
      const { id } = await answering.createPaymentLink(link);
      payments.linksNow.set(id, { id, status: "paid", order_id: "order_paid" });
      throw new ProviderError(0, "TIMEOUT", "no answer");
    };
    payments.findPaymentLink = () => Promise.reject(new Error("down"));
    const service = { client: ROHIT, kind: "service", date: WEDNESDAY };
    expect((await book({ ...service, window: "evening" }, { payments })).status).toBe(503);
    await env.DB.prepare("UPDATE slot_holds SET created_at = '2026-09-21T06:25:00.000Z' WHERE state = 'held'").run();
    Object.assign(payments, answering, {
      cancelPaymentLink: () => Promise.reject(new ProviderError(400, "BAD_REQUEST_ERROR", "paid already")),
    });
    const again = await book({ ...service, window: "morning" }, { payments });
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ error: { code: "already_booked" } });
    expect([await holdsCount(), payments.made.links.length]).toEqual([1, 1]);
    // It stands in the way of no other kind, which the console would list nothing under.
    await dueForReplacement();
    const other = await book(
      { client: ROHIT, kind: "replacement", date: "2026-09-25", window: "morning" },
      { payments },
    );
    expect(other.status).toBe(201);
    expect([await holdsCount(), payments.made.links.length]).toEqual([2, 2]);
  });

  it("cancels the link of a client erased while Razorpay made it, and books nothing", async () => {
    await rohit("fitted");
    const cancelled = payments.made.cancelledLinks;
    const erasedMeanwhile: PaymentsProvider = {
      ...payments,
      createPaymentLink: async (link) => {
        await erasePerson({ env, personId: ROHIT, now: NOW, log: createLogger() });
        expect(cancelled).toEqual([]);
        return payments.createPaymentLink(link);
      },
    };
    const answer = await book(
      { client: ROHIT, kind: "service", date: WEDNESDAY, window: "evening" },
      { payments: erasedMeanwhile },
    );
    expect(answer.status).toBe(503);
    expect(cancelled).toHaveLength(1);
    const kept = await env.DB.prepare("SELECT state, payment_link_id FROM slot_holds").all();
    expect(kept.results).toEqual([{ state: "released", payment_link_id: null }]);
    const { results } = await env.DB.prepare("SELECT id FROM outbound_messages").all();
    expect(results).toEqual([]);
  });

  it("says so in the log where the link of a hold let go cannot be cancelled", async () => {
    await rohit("fitted");
    const logs = captureLogs();
    const stuck: PaymentsProvider = {
      ...payments,
      createPaymentLink: async (link) => {
        await env.DB.prepare("UPDATE slot_holds SET state = 'released'").run();
        return payments.createPaymentLink(link);
      },
      cancelPaymentLink: () => Promise.reject(new ProviderError(503, "SERVER_ERROR", "down")),
    };
    const answer = await book(
      { client: ROHIT, kind: "service", date: WEDNESDAY, window: "evening" },
      { payments: stuck },
    );
    expect(answer.status).toBe(503);
    expect(logs.lines()).toContainEqual(expect.objectContaining({ event: "hold_link_not_cancelled" }));
  });

  it("keeps the link Razorpay made under the hold's reference though its answer never came", async () => {
    await rohit("fitted");
    const lookedFor: string[] = [];
    const lost: PaymentsProvider = {
      ...createStubPayments(),
      createPaymentLink: () =>
        Promise.reject(new ProviderError(400, "BAD_REQUEST_ERROR", "reference_id already exists")),
      findPaymentLink: (reference) => {
        lookedFor.push(reference);
        return Promise.resolve({ id: "plink_made", shortUrl: "https://rzp.io/i/made" });
      },
    };
    const answer = await book(
      { client: ROHIT, kind: "service", date: WEDNESDAY, window: "evening" },
      { payments: lost },
    );
    expect(answer.status).toBe(201);
    const body = await answer.json<{ hold_id: string; link: object }>();
    expect(body.link).toMatchObject({ url: "https://rzp.io/i/made" });
    expect(lookedFor).toEqual([(await holdOf(body.hold_id))?.reference]);
    expect(await holdOf(body.hold_id)).toMatchObject({ payment_link_id: "plink_made" });
  });

  it("is paid by its link alone: the client's own Checkout cannot start paying for it", async () => {
    await rohit("fitted");
    const answer = await book({ client: ROHIT, kind: "service", date: WEDNESDAY, window: "evening" });
    const { hold_id: holdId } = await answer.json<{ hold_id: string }>();
    expect(await startBooking({ db: env.DB, payments: payments, now: NOW }, holdId, ROHIT)).toBeNull();
    expect(payments.made.orders).toEqual([]);
    expect(await holdOf(holdId)).toMatchObject({ state: "held", razorpay_order_id: null });
  });

  it("is never let go when the client makes a hold of their own in the app meanwhile", async () => {
    await rohit("fitted");
    const answer = await book({ client: ROHIT, kind: "service", date: WEDNESDAY, window: "evening" });
    const { hold_id: holdId } = await answer.json<{ hold_id: string }>();
    const price = { amount: SERVICE_PRICE, amount_ex_gst: SERVICE_PRICE, gst_percent: 0 };
    const own = await holdSlot({
      db: env.DB,
      input: {
        personId: ROHIT,
        service: { type: "service", tier: "standard", minutes: 90 },
        date: "2026-09-24",
        window: "morning",
        price,
      },
      now: NOW,
      holdSeconds: 600,
    });
    expect(own).not.toBeNull();
    expect((await holdOf(holdId))?.state).toBe("held");
  });
});

describe("a payment link for a visit ops booked, paid", () => {
  const deliver = (event: object, eventId: string) =>
    deliverRazorpay(event, { eventId, deps: fakeDependencies({ payments }), bindings: bindings() });

  /** A link ops sent: the hold it waits on, Razorpay's ID for it, and its reference. */
  interface SentLink {
    readonly holdId: string;
    readonly linkId: string;
    readonly reference: string;
  }

  function linkPaid(sent: SentLink, paidAt: Date, amount = SERVICE_PRICE) {
    const link = { id: sent.linkId, reference_id: sent.reference };
    return {
      entity: "event",
      event: "payment_link.paid",
      contains: ["payment_link", "order", "payment"],
      payload: {
        payment_link: { entity: { ...link, status: "paid", amount, amount_paid: amount } },
        payment: {
          entity: {
            id: "pay_link_1",
            entity: "payment",
            amount,
            currency: "INR",
            status: "captured",
            order_id: "order_link_1",
            method: "upi",
            contact: "+919810000001",
            notes: { hold_id: sent.holdId, person_id: ROHIT },
            created_at: Math.floor(paidAt.getTime() / 1000),
          },
        },
      },
    };
  }

  async function sentLink(): Promise<SentLink> {
    await rohit("fitted");
    const answer = await book({ client: ROHIT, kind: "service", date: WEDNESDAY, window: "evening" });
    const { hold_id: holdId } = await answer.json<{ hold_id: string }>();
    const hold = await holdOf(holdId);
    return { holdId, linkId: hold?.payment_link_id ?? "", reference: hold?.reference ?? "" };
  }

  it("records the payment on the hold, and confirms it from Razorpay's time", async () => {
    const sent = await sentLink();
    const { holdId } = sent;
    const paidAt = new Date(NOW.getTime() + 60 * 60_000);
    expect((await deliver(linkPaid(sent, paidAt), "evt-1")).status).toBe(200);

    const payment = await env.DB.prepare(
      `SELECT person_id, razorpay_order_id, amount_ex_gst, status, reference
       FROM payments WHERE razorpay_payment_id = 'pay_link_1'`,
    ).first();
    expect(payment).toEqual({
      person_id: ROHIT,
      razorpay_order_id: "order_link_1",
      amount_ex_gst: SERVICE_PRICE,
      status: "captured",
      // What the client read on Razorpay's page is what their receipt says.
      reference: sent.reference,
    });
    expect(await holdOf(holdId)).toMatchObject({
      razorpay_order_id: "order_link_1",
      confirmed_at: paidAt.toISOString(),
    });
    expect(payments.made.refunds).toEqual([]);
  });

  it("refunds a link paid after its hold had lapsed and let the slot go", async () => {
    const sent = await sentLink();
    const { holdId } = sent;
    const lapsed = new Date("2026-09-22T08:00:00.000Z");
    await env.DB.prepare("UPDATE slot_holds SET state = 'released' WHERE id = ?1").bind(holdId).run();
    await deliver(linkPaid(sent, lapsed), "evt-2");

    expect(await holdOf(holdId)).toMatchObject({ state: "released" });
    expect(payments.made.refunds).toEqual([{ paymentId: "pay_link_1", amount: SERVICE_PRICE }]);
  });

  it("takes a replacement due off the Tasks board once its link is paid and the visit is booked", async () => {
    await rohit("fitted");
    await dueForReplacement();
    const groups = async () => (await outstandingTasks(env.DB, NOW, TASK_SLA_HOURS)).tasks.map((task) => task.group);
    expect(await groups()).toContain("replacement_order");

    const answer = await book({ client: ROHIT, kind: "replacement", date: WEDNESDAY, window: "morning" });
    const { hold_id: holdId, price } = await answer.json<{ hold_id: string; price: { amount: number } }>();
    expect(await groups()).toContain("replacement_order");

    const hold = await holdOf(holdId);
    const sent = { holdId, linkId: hold?.payment_link_id ?? "", reference: hold?.reference ?? "" };
    const paidAt = new Date(NOW.getTime() + 60 * 60_000);
    await deliver(linkPaid(sent, paidAt, price.amount), "evt-4");
    expect(await groups()).not.toContain("replacement_order");
  });

  it("writes the replacement due off as booked, by the client, once its link is paid", async () => {
    await rohit("fitted");
    await dueForReplacement();
    const groups = async () => (await outstandingTasks(env.DB, NOW, TASK_SLA_HOURS)).tasks.map((task) => task.group);
    const answer = await book({ client: ROHIT, kind: "replacement", date: WEDNESDAY, window: "morning" });
    const { hold_id: holdId, price } = await answer.json<{ hold_id: string; price: { amount: number } }>();
    const hold = await holdOf(holdId);
    const sent = { holdId, linkId: hold?.payment_link_id ?? "", reference: hold?.reference ?? "" };
    expect(await groups()).toContain("replacement_order");
    await deliver(linkPaid(sent, new Date(NOW.getTime() + 60 * 60_000), price.amount), "evt-8");
    expect(await groups()).not.toContain("replacement_order");

    const exits = await env.DB.prepare(
      "SELECT task_group, subject_id, person_id, how, closed_by FROM task_exits",
    ).all();
    expect(exits.results).toEqual([
      {
        task_group: "replacement_order",
        subject_id: "piece-1",
        person_id: ROHIT,
        how: "visit_booked",
        closed_by: "client",
      },
    ]);
  });

  it("books the visit in the webhook's own request", async () => {
    const sent = await sentLink();
    const { holdId } = sent;
    const paidAt = new Date(NOW.getTime() + 60 * 60_000);
    await deliver(linkPaid(sent, paidAt), "evt-3");

    const booked = await env.DB.prepare(
      `SELECT a.status, a.type, p.razorpay_payment_id FROM slot_holds h JOIN appointments a ON a.id = h.appointment_id
       JOIN payments p ON p.appointment_id = a.id WHERE h.id = ?1 AND h.state = 'booked'`,
    )
      .bind(holdId)
      .first();
    expect(booked).toEqual({ status: "scheduled", type: "service", razorpay_payment_id: "pay_link_1" });
  });

  // Razorpay sends payment.captured for a link's payment too, often before payment_link.paid.
  it("books once and refunds nothing when the payment's capture arrives before the link's paid event", async () => {
    const sent = await sentLink();
    const { holdId } = sent;
    const paidAt = new Date(NOW.getTime() + 60 * 60_000);
    const paid = linkPaid(sent, paidAt);
    const captured = { entity: "event", event: "payment.captured", payload: { payment: paid.payload.payment } };

    expect((await deliver(captured, "evt-5")).status).toBe(200);
    expect(await holdOf(holdId)).toMatchObject({ state: "held", confirmed_at: null });

    expect((await deliver(paid, "evt-6")).status).toBe(200);
    const visits = await env.DB.prepare(
      `SELECT a.id FROM slot_holds h JOIN appointments a ON a.id = h.appointment_id
       JOIN payments p ON p.appointment_id = a.id WHERE h.id = ?1 AND h.state = 'booked'`,
    )
      .bind(holdId)
      .all();
    expect(visits.results).toHaveLength(1);
    const service = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM appointments WHERE person_id = ?1 AND type = 'service'",
    )
      .bind(ROHIT)
      .first<{ n: number }>();
    expect(service?.n).toBe(1);
    expect(payments.made.refunds).toEqual([]);
    const payment = await env.DB.prepare(
      "SELECT reference FROM payments WHERE razorpay_payment_id = 'pay_link_1'",
    ).first<{ reference: string }>();
    expect(payment?.reference).toBe(sent.reference);
  });

  it("finds the hold by the link's reference where Razorpay's answer with the link never came", async () => {
    const sent = await sentLink();
    await env.DB.prepare("UPDATE slot_holds SET payment_link_id = NULL WHERE id = ?1").bind(sent.holdId).run();
    const paidAt = new Date(NOW.getTime() + 60 * 60_000);
    await deliver(linkPaid({ ...sent, linkId: "plink_unseen" }, paidAt), "evt-7");

    expect(await holdOf(sent.holdId)).toMatchObject({ confirmed_at: paidAt.toISOString() });
  });

  const advanceFit = { client: ROHIT, kind: "first_fit", tier: NATURAL.tier, date: "2026-09-25", window: "morning" };

  // docs/decisions/0432-an-advance-on-the-fit.md: the fit's balance is its price less the kept advance, which booking
  // the fit then takes off it, so cancelling it refunds the advance.
  it("offers and asks a first fit's balance after a kept advance, and books the advance against that fit", async () => {
    await rohit("consulted");
    const { advance } = await anAdvance({ person_id: ROHIT });
    const offered = (query: string) => request(opsApp(), `/api/visits/availability?client=${ROHIT}&${query}`);
    const fit = await offered(`kind=first_fit&tier=${NATURAL.tier}&from=2026-09-25`);
    expect(await fit.json()).toMatchObject({ pays: "link", advance: 600_000 });
    const oneVisit = await offered(`kind=first_fit&tier=${NATURAL.tier}&from=2026-09-25&one_visit=true`);
    expect(await oneVisit.json()).toMatchObject({ advance: null });
    const answer = await book(advanceFit);
    expect(answer.status).toBe(201);
    const { hold_id: holdId } = await answer.json<{ hold_id: string }>();
    const balance = NATURAL.amount - 600_000;
    expect(await holdOf(holdId)).toMatchObject({ amount: balance, pay_by_link: 1 });
    expect(payments.made.links.at(-1)).toMatchObject({ amount: balance });
    expect(await heldToPayOf(env.DB, ROHIT, NOW)).toMatchObject([{ amount: balance, advance: 600_000 }]);

    const hold = await holdOf(holdId);
    const sent = { holdId, linkId: hold?.payment_link_id ?? "", reference: hold?.reference ?? "" };
    expect((await deliver(linkPaid(sent, new Date(NOW.getTime() + 60 * 60_000), balance), "evt-advance")).status).toBe(
      200,
    );
    const tied = await env.DB.prepare(
      `SELECT h.appointment_id, a.fit_id FROM slot_holds h, advance_links a WHERE h.id = ?1 AND a.id = ?2`,
    )
      .bind(holdId, advance.id)
      .first<{ appointment_id: string | null; fit_id: string | null }>();
    expect(tied?.appointment_id).not.toBeNull();
    expect(tied?.fit_id).toBe(tied?.appointment_id);
  });

  it("keeps no balance link, and books nothing, where the advance is refunded while Razorpay makes it", async () => {
    await rohit("consulted");
    const { payment } = await anAdvance({ person_id: ROHIT });
    const refundedMeanwhile: PaymentsProvider = {
      ...payments,
      createPaymentLink: async (link) => {
        await env.DB.prepare("UPDATE payments SET refunded_amount = amount WHERE id = ?1").bind(payment.id).run();
        return payments.createPaymentLink(link);
      },
    };
    const answer = await book(advanceFit, { payments: refundedMeanwhile });
    expect(answer.status).toBe(503);
    expect(payments.made.cancelledLinks).toHaveLength(1);
    const kept = await env.DB.prepare("SELECT state, payment_link_id FROM slot_holds").all();
    expect(kept.results).toEqual([{ state: "released", payment_link_id: null }]);
  });

  it("asks the full price once the advance is given back", async () => {
    await rohit("consulted");
    await anAdvance({ person_id: ROHIT }, { status: "refunded" });
    const answer = await book(advanceFit);
    const { hold_id: holdId } = await answer.json<{ hold_id: string }>();
    expect(await holdOf(holdId)).toMatchObject({ amount: NATURAL.amount });
  });
});

// A booking held on its link that the client never saw: ops are told it was not texted, send it again or copy it, see
// it named when it stands in the way of another of its kind, and let it go (src/domain/booking/held-bookings.ts).
describe("a booking held on its payment link", () => {
  const firstFit = { client: ROHIT, kind: "first_fit", tier: NATURAL.tier, date: "2026-09-25", window: "morning" };
  const call = (path: string, method = "GET", vendors: Vendors = {}): Promise<Response> =>
    request(
      opsApp(vendors),
      path,
      { method, headers: { "Content-Type": "application/json", Origin: "https://maneman.test" } },
      bindings(),
    );

  it("says whether its link was texted, and texts it again only to a number messaging may text", async () => {
    await rohit("consulted");
    const offList = { allowlist: ["+919810000777"] };
    const answer = await book(firstFit, offList);
    const body = await answer.json<{ hold_id: string; link: { texted: boolean } }>();
    expect(body.link.texted).toBe(false);

    const notTexted = await call(`/api/holds/${body.hold_id}/send-link`, "POST", offList);
    expect(await notTexted.json()).toEqual({ outcome: "not_texted" });
    expect(payments.made.resent).toEqual([]);

    const sent = await call(`/api/holds/${body.hold_id}/send-link`, "POST");
    expect(await sent.json()).toEqual({ outcome: "resent" });
    expect(payments.made.resent).toHaveLength(1);
    // Who had it sent again is kept; a number messaging may not text sent nothing, so nothing is kept for it.
    const kept = await env.DB.prepare(
      "SELECT actor, subject_kind FROM audit_log WHERE action = 'booking.link_resend' AND subject_id = ?1",
    )
      .bind(body.hold_id)
      .all<{ actor: string; subject_kind: string }>();
    expect(kept.results).toEqual([{ actor: "ops@localhost", subject_kind: "hold" }]);
    // On WhatsApp too, when made and when sent again, under one token (docs/decisions/0300-payment-links-on-whatsapp.md).
    const whatsApp = await env.DB.prepare(
      `SELECT l.what, COUNT(m.id) AS sent FROM pay_links l JOIN outbound_messages m ON m.subject_id = l.id
       WHERE l.subject_kind = 'hold' AND l.subject_id = ?1 GROUP BY l.id`,
    )
      .bind(body.hold_id)
      .all<{ what: string; sent: number }>();
    expect(whatsApp.results.map((row) => row.sent)).toEqual([2]);
    expect(whatsApp.results[0]?.what).toMatch(/^first fit on /);
  });

  it("answers that the link was sent again even where the log cannot keep who sent it", async () => {
    await rohit("consulted");
    const body = await (await book(firstFit)).json<{ hold_id: string }>();
    await env.DB.exec(
      "CREATE TRIGGER no_resend_log BEFORE INSERT ON audit_log WHEN NEW.action = 'booking.link_resend' BEGIN SELECT RAISE(ABORT, 'log down'); END",
    );
    const logs = captureLogs();
    try {
      const sent = await call(`/api/holds/${body.hold_id}/send-link`, "POST");
      expect(sent.status).toBe(200);
      expect(await sent.json()).toEqual({ outcome: "resent" });
      expect(payments.made.resent).toHaveLength(1);
      expect(logs.lines()).toContainEqual(
        expect.objectContaining({ event: "audit_write_failed", action: "booking.link_resend" }),
      );
    } finally {
      await env.DB.exec("DROP TRIGGER no_resend_log");
    }
  });

  it("is named when it stands in the way of another of its kind, and let go, frees the way", async () => {
    await rohit("consulted");
    const first = await (await book(firstFit)).json<{ hold_id: string; link: { url: string } }>();
    const refused = await book({ ...firstFit, date: "2026-09-26" });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ error: { code: "already_booked" } });

    const inTheWay = await (
      await call(`/api/clients/${ROHIT}/held-bookings?kind=first_fit`)
    ).json<{ visit: unknown; held: { hold_id: string; url: string; type: string }[] }>();
    expect(inTheWay.visit).toBeNull();
    expect(inTheWay.held).toEqual([
      expect.objectContaining({ hold_id: first.hold_id, type: "first_fit", url: first.link.url }),
    ]);

    const letGo = await call(`/api/holds/${first.hold_id}/let-go`, "POST");
    expect(letGo.status).toBe(204);
    expect(payments.made.cancelledLinks).toHaveLength(1);
    expect((await holdOf(first.hold_id))?.state).toBe("released");
    const audited = await env.DB.prepare(
      "SELECT action, detail FROM audit_log WHERE action = 'booking.give_back' AND subject_id = ?1",
    )
      .bind(first.hold_id)
      .first<{ action: string; detail: string }>();
    expect(JSON.parse(audited?.detail ?? "{}")).toMatchObject({ reason: "let_go" });

    expect((await call(`/api/holds/${first.hold_id}/let-go`, "POST")).status).toBe(409);
    expect((await book({ ...firstFit, date: "2026-09-26" })).status).toBe(201);
  });

  it("stands in the way of a second service of a patch we did not supply, as the visit does once it is booked", async () => {
    await rohit("consulted");
    await env.DB.prepare("UPDATE price_book SET valid_from = '2026-01-01' WHERE tier = 'own_patch'").run();
    const service = { client: ROHIT, kind: "service", date: "2026-09-25", window: "morning" };
    const first = await (await book(service)).json<{ hold_id: string; service: { tier: string } }>();
    expect(first.service.tier).toBe("own_patch");
    const another = async () => {
      const refused = await book({ ...service, date: "2026-09-26" });
      expect([refused.status, await refused.json()]).toMatchObject([409, { error: { code: "already_booked" } }]);
      const way = await call(`/api/clients/${ROHIT}/held-bookings?kind=service`);
      return way.json<{ visit: { date: string } | null; held: { hold_id: string }[] }>();
    };
    expect(await another()).toMatchObject({ visit: null, held: [{ hold_id: first.hold_id }] });
    expect(payments.made.links).toHaveLength(1);

    expect((await call(`/api/holds/${first.hold_id}/let-go`, "POST")).status).toBe(204);
    const booked = await visit(ROHIT, "service", "scheduled", "2026-09-28T03:30:00.000Z", IMRAN);
    await env.DB.prepare("UPDATE appointments SET tier = 'own_patch' WHERE id = ?1").bind(booked).run();
    expect(await another()).toMatchObject({ visit: { kind: "service", date: "2026-09-28" }, held: [] });
    expect((await book({ ...service, kind: "first_fit", tier: NATURAL.tier })).status).toBe(201);
  });

  it("stands in the way of no other service of a client we have fitted", async () => {
    await rohit("fitted");
    const service = { client: ROHIT, kind: "service", date: "2026-09-25", window: "morning" };
    expect((await book(service)).status).toBe(201);
    expect((await book({ ...service, date: "2026-09-26" })).status).toBe(201);
  });

  it("is never let go once paid, while being booked, or while Razorpay will not cancel its link", async () => {
    await rohit("consulted");
    const first = await (await book(firstFit)).json<{ hold_id: string }>();
    const letGo = (vendors: Vendors = {}) => call(`/api/holds/${first.hold_id}/let-go`, "POST", vendors);
    const leaseOf = () =>
      env.DB.prepare("SELECT booking_until FROM slot_holds WHERE id = ?1")
        .bind(first.hold_id)
        .first<string | null>("booking_until");

    // Razorpay will not cancel its link: it stays held, its link open, free to be let go again.
    const down: PaymentsProvider = {
      ...payments,
      cancelPaymentLink: () => Promise.reject(new ProviderError(503, "SERVER_ERROR", "down")),
    };
    expect((await letGo({ payments: down })).status).toBe(503);
    expect((await holdOf(first.hold_id))?.state).toBe("held");
    expect(await leaseOf()).toBeNull();

    // Another try is booking it.
    await env.DB.prepare("UPDATE slot_holds SET booking_until = ?2 WHERE id = ?1")
      .bind(first.hold_id, new Date(NOW.getTime() + 60_000).toISOString())
      .run();
    expect((await letGo()).status).toBe(409);
    await env.DB.prepare("UPDATE slot_holds SET booking_until = NULL WHERE id = ?1").bind(first.hold_id).run();

    // Paid: it is the booking's to book, never let go, and nothing is refunded.
    await env.DB.prepare("UPDATE slot_holds SET confirmed_at = ?2 WHERE id = ?1")
      .bind(first.hold_id, NOW.toISOString())
      .run();
    expect((await letGo()).status).toBe(409);
    expect(payments.made.cancelledLinks).toEqual([]);
    expect(payments.made.refunds).toEqual([]);
    expect((await holdOf(first.hold_id))?.state).toBe("held");
    // Ops see it once, as the first fit still to come that refuses another.
    const found = await (
      await call(`/api/clients/${ROHIT}/held-bookings?kind=first_fit`)
    ).json<{ visit: { kind: string; date: string } | null; held: unknown[] }>();
    expect(found.visit).toMatchObject({ kind: "first_fit", date: "2026-09-25" });
    expect(found.held).toEqual([]);
  });

  it("is let go where Razorpay will not cancel its link because it is cancelled already, and kept where it was paid", async () => {
    await rohit("consulted");
    const first = await (await book(firstFit)).json<{ hold_id: string }>();
    const linkId = (await holdOf(first.hold_id))?.payment_link_id ?? "";
    // The cancel went through before, but its answer was lost: Razorpay now refuses to cancel it again.
    const refusing: PaymentsProvider = {
      ...payments,
      cancelPaymentLink: () => Promise.reject(new ProviderError(400, "BAD_REQUEST_ERROR", "already cancelled")),
    };
    payments.linksNow.set(linkId, { id: linkId, status: "paid", reference_id: null, order_id: "order_1" });
    expect((await call(`/api/holds/${first.hold_id}/let-go`, "POST", { payments: refusing })).status).toBe(409);
    expect((await holdOf(first.hold_id))?.state).toBe("held");

    payments.linksNow.set(linkId, { id: linkId, status: "cancelled", reference_id: null, order_id: null });
    expect((await call(`/api/holds/${first.hold_id}/let-go`, "POST", { payments: refusing })).status).toBe(204);
    expect((await holdOf(first.hold_id))?.state).toBe("released");
    expect(payments.made.refunds).toEqual([]);
  });

  it("names a consultation still to come as what refuses a one visit", async () => {
    await rohit("new");
    await visit(ROHIT, "consultation", "scheduled", "2026-09-25T04:30:00.000Z", IMRAN);
    const found = await (
      await call(`/api/clients/${ROHIT}/held-bookings?kind=first_fit&one_visit=true`)
    ).json<{ visit: { kind: string; date: string } | null }>();
    expect(found.visit).toMatchObject({ kind: "consultation", date: "2026-09-25" });
  });

  it("is shown to its client to pay, held until the hold's own end, and no longer once paid", async () => {
    await rohit("consulted");
    const first = await (await book(firstFit)).json<{ hold_id: string; link: { url: string } }>();
    const cookie = await signedIn(ROHIT);
    const mine = async () =>
      (await (await asClient(cookie, "/api/me/held-bookings")).json<{ held: Record<string, unknown>[] }>()).held;
    // Its own end, not the grace a late payment is given past it.
    const until = (await holdOf(first.hold_id))?.expires_at;
    expect(await mine()).toEqual([
      expect.objectContaining({ type: "first_fit", pay_url: first.link.url, open_until: until }),
    ]);
    await env.DB.prepare("UPDATE slot_holds SET confirmed_at = ?2 WHERE id = ?1")
      .bind(first.hold_id, NOW.toISOString())
      .run();
    expect(await mine()).toEqual([]);
  });
});

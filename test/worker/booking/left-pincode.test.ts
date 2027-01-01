// A time held at a pincode the client has since left (startBooking, src/domain/booking/bookings.ts;
// docs/decisions/0079-an-address-before-a-slot.md): it is not booked, and an order nobody can have paid goes with it,
// so a payment on it since is given back. NOW is Monday 21 September 2026, 12 noon in India. Everyone here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { startBooking } from "../../../src/domain/booking/bookings.ts";
import { createStubPayments, type StubPayments } from "../../../src/providers/payments/stub.ts";
import type { RazorpayPayment } from "../../../src/providers/payments/razorpay.ts";
import { asClient, technician } from "../clients.ts";
import {
  captureLogs,
  deliverRazorpay,
  fakeDependencies,
  fakeQueue,
  markDatabase,
  NOW,
  savedAddress,
} from "../helpers.ts";
import { cookies, fittedClient, PERSON } from "./discount-code-entries-fixtures.ts";

const HERE = "122018";
const NEAR = "122011";

let payments: StubPayments;

const send = (path: string, body?: object, method = "POST") =>
  asClient(
    cookies.get(PERSON) ?? "",
    path,
    { method, ...(body !== undefined && { body }) },
    { deps: fakeDependencies({ payments }) },
  );

async function held(over: object = {}): Promise<string> {
  const answer = await send("/api/holds", { type: "service", date: "2026-09-24", window: "afternoon", ...over });
  expect(answer.status).toBe(201);
  return (await answer.json<{ id: string }>()).id;
}
const pays = (hold: string) => send("/api/bookings", { hold_id: hold, terms: true });
const orderOn = async (hold: string) => {
  const answer = await pays(hold);
  expect(answer.status).toBe(201);
  return (await answer.json<{ checkout: { order_id: string } }>()).checkout.order_id;
};
/** The client's address from now on; none, where no pincode is given. */
async function moves(pincode: string | null) {
  await env.DB.prepare("UPDATE addresses SET replaced_at = ?1 WHERE replaced_at IS NULL").bind(NOW.toISOString()).run();
  if (pincode !== null) await savedAddress(PERSON, pincode);
}
const rowOf = (hold: string) =>
  env.DB.prepare("SELECT state, confirmed_at, razorpay_order_id FROM slot_holds WHERE id = ?1")
    .bind(hold)
    .first<{ state: string; confirmed_at: string | null; razorpay_order_id: string | null }>();
const count = (table: "consents" | "dropped_orders" | "terms_acceptances" | "appointments") =>
  env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<number>("n");
const free = (hold: string) => env.DB.prepare("UPDATE slot_holds SET amount = 0 WHERE id = ?1").bind(hold).run();
const payment = (orderId: string, status: string) =>
  ({
    ...{ id: "pay_1", amount: 200_000, currency: "INR", status, order_id: orderId, method: "upi", notes: {} },
    created_at: Math.floor(NOW.getTime() / 1000),
  }) as RazorpayPayment;

/** Razorpay's event of the payment, and what it told ops. */
async function captured(orderId: string, hold: string): Promise<string[]> {
  const deps = fakeDependencies({ payments });
  const entity = { ...payment(orderId, "captured"), notes: { hold_id: hold, person_id: PERSON } };
  const bindings = { MESSAGE_QUEUE: fakeQueue() };
  await deliverRazorpay(
    { entity: "event", event: "payment.captured", payload: { payment: { entity } } },
    { deps, bindings },
  );
  return deps.alerts;
}

beforeEach(async () => {
  await markDatabase();
  captureLogs();
  cookies.clear();
  payments = createStubPayments();
  await technician();
  await fittedClient(PERSON, "+919810000001");
});

describe("a time held at a pincode the client has left", () => {
  it.each([
    ["another pincode", NEAR],
    ["no address", null],
  ])("is refused with %s now: no order, no terms, no consent", async (_, now) => {
    const hold = await held();
    const before = [await count("consents"), await count("terms_acceptances")];
    await moves(now);
    const answer = await pays(hold);
    expect([answer.status, await answer.json()]).toMatchObject([409, { error: { code: "hold_expired" } }]);
    expect([payments.made.orders, await rowOf(hold)]).toMatchObject([[], { state: "held", confirmed_at: null }]);
    expect([await count("consents"), await count("terms_acceptances")]).toEqual(before);
  });

  it("is refused where it is free, and never confirmed", async () => {
    const hold = await held();
    await free(hold);
    await moves(NEAR);
    expect((await pays(hold)).status).toBe(409);
    expect(await rowOf(hold)).toMatchObject({ confirmed_at: null });
  });

  it.each([
    ["another address in the same pincode", HERE],
    ["the address changed and changed back", NEAR],
  ])("is good with %s", async (_, first) => {
    const hold = await held();
    await moves(first);
    await moves(HERE);
    expect((await pays(hold)).status).toBe(201);
  });

  it("is good where it was made before a pincode was kept", async () => {
    const hold = await held();
    await env.DB.prepare("UPDATE slot_holds SET pincode = NULL WHERE id = ?1").bind(hold).run();
    await moves(NEAR);
    expect((await pays(hold)).status).toBe(201);
  });

  it("confirmed before they left, is still booked as its request is sent again", async () => {
    const hold = await held();
    await free(hold);
    await env.DB.prepare("UPDATE slot_holds SET confirmed_at = ?2 WHERE id = ?1").bind(hold, NOW.toISOString()).run();
    await moves(NEAR);
    expect(await startBooking({ db: env.DB, payments, now: NOW }, hold, PERSON)).toEqual({ kind: "free" });
  });

  it("does not move a visit there", async () => {
    const booked = await held();
    await captured(await orderOn(booked), booked);
    const visit = await env.DB.prepare("SELECT appointment_id FROM slot_holds WHERE id = ?1")
      .bind(booked)
      .first<string>("appointment_id");
    const hold = await held({ date: "2026-09-25", moving: visit });
    const stands = () =>
      env.DB.prepare("SELECT window_start, status FROM appointments WHERE id = ?1").bind(visit).first();
    const before = await stands();
    await moves(NEAR);
    const answer = await send(`/api/appointments/${visit ?? ""}/reschedule`, { hold_id: hold });
    expect([answer.status, await stands()]).toEqual([409, before]);
  });
});

describe("an order that stands on such a time", () => {
  it.each([
    ["nothing was paid on it", []],
    ["each payment on it failed", ["failed", "failed"]],
  ])("goes with it where %s; then the time can go too, and a late payment comes back once", async (_, made) => {
    const hold = await held();
    const order = await orderOn(hold);
    payments.paymentsOn.set(
      order,
      made.map((status) => payment(order, status)),
    );
    await moves(NEAR);
    // Pressed twice at once.
    const answers = await Promise.all([pays(hold), pays(hold)]);
    expect(answers.map((answer) => answer.status)).toEqual([409, 409]);
    expect([await count("dropped_orders"), payments.made.orders.length]).toEqual([1, 1]);
    await send(`/api/holds/${hold}`, undefined, "DELETE");
    expect(await rowOf(hold)).toEqual({ state: "released", confirmed_at: null, razorpay_order_id: null });

    const visits = await count("appointments");
    expect([...(await captured(order, hold)), ...(await captured(order, hold))]).toEqual([]);
    expect(payments.made.refunds).toEqual([{ paymentId: "pay_1", amount: 200_000 }]);
    expect(await count("appointments")).toBe(visits);
  });

  it.each(["created", "authorized", "captured"])(
    "is kept, and answered with, where one on it is %s",
    async (status) => {
      const hold = await held();
      const order = await orderOn(hold);
      payments.paymentsOn.set(order, [payment(order, status)]);
      await moves(NEAR);
      expect([await orderOn(hold), await count("dropped_orders")]).toEqual([order, 0]);
      await captured(order, hold);
      expect([(await rowOf(hold))?.state, payments.made.refunds]).toEqual(["booked", []]);
    },
  );

  it("is kept where Razorpay cannot be asked", async () => {
    const hold = await held();
    const order = await orderOn(hold);
    await moves(NEAR);
    payments = { ...payments, orderPayments: () => Promise.reject(new Error("no answer")) };
    expect([await orderOn(hold), await count("dropped_orders")]).toEqual([order, 0]);
  });

  it("paid as Razorpay is asked, and heard of, is not let go: its visit is booked", async () => {
    const hold = await held();
    const order = await orderOn(hold);
    await moves(NEAR);
    const asked = payments;
    payments = {
      ...asked,
      orderPayments: async () => {
        await captured(order, hold);
        return [];
      },
    };
    expect((await pays(hold)).status).toBe(409);
    expect([(await rowOf(hold))?.state, await count("dropped_orders"), asked.made.refunds]).toEqual(["booked", 0, []]);
  });
});

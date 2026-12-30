// A one visit's hair system, approved and paid for by the client in their app before the fit starts
// (docs/decisions/0358-the-fit-is-paid-before-it-starts.md): the technician sends the one chosen, the client enters
// their code and pays by Checkout, Razorpay's capture pays it, and only then does the piece step take the fit. NOW is
// Monday 21 September 2026, 12 noon in India; the visit is today at 13:00. Every name, number and price is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { outstandingTasks } from "../../../src/domain/ops/tasks.ts";
import { TASK_SLA_HOURS } from "../../../src/policy/tasks.ts";
import { alertUnpaidFits } from "../../../src/domain/money/fit-approvals.ts";
import { composeFitRefunded } from "../../../src/domain/money/payment-links-paid.ts";
import { giveBackInFull } from "../../../src/domain/money/visit-given-back.ts";
import { renderMessage } from "../../../src/config/message-templates.ts";
import { createStubPayments } from "../../../src/providers/payments/stub.ts";
import { PaymentUnanswered } from "../../../src/providers/provider-error.ts";
import { make } from "../booking/discount-code-entries-fixtures.ts";
import { aHold, anAdvance, anOutcome, aPackage, aVisit } from "../fixtures/index.ts";
import { useOnNewHold } from "../../../src/domain/money/discount-code-holds.ts";
import { catchUpWithRazorpay } from "../../../src/domain/money/razorpay-catch-up.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { signedIn } from "../clients.ts";
import {
  appFor,
  captureLogs,
  deliverRazorpay,
  fakeDependencies,
  fakeQueue,
  markDatabase,
  NOW,
  request,
} from "../helpers.ts";
import { IMRAN, JOB, PERSON, type Working } from "../job-fixtures.ts";
import { A_PIECE, closeAsDone, NATURAL, oneVisit, path, toThePiece } from "../booking/one-visit-fixtures.ts";

const PAYS_FIRST = { payBeforeFit: true };

beforeEach(async () => {
  captureLogs();
  await markDatabase();
});

/** The one visit, its technician's phone, and the client's app, sharing one Razorpay. */
async function visit() {
  const payments = createStubPayments();
  const job = await oneVisit({ payments }, PAYS_FIRST);
  const deps = fakeDependencies({ payments });
  const app = appFor("local", deps, PAYS_FIRST, "client");
  const cookie = await signedIn(PERSON);
  const client = (route: string, method = "POST", body?: unknown) =>
    request(app, route, {
      method,
      headers: { Cookie: cookie, "Content-Type": "application/json", Origin: "https://maneman.test" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  return { job, payments, client };
}

const ask = (job: Working, product: string, eventId = "event-ask-01") =>
  job.post(`/api/tech/jobs/${JOB}/fit-approval`, { product }, eventId);

/** Razorpay's word that the client paid the order, delivered to the webhook, with what it tells ops. */
const paid = (orderId: string, amount: number, id = "pay_fit_1", deps = fakeDependencies()) =>
  deliverRazorpay(
    {
      entity: "event",
      event: "payment.captured",
      payload: {
        payment: {
          entity: {
            id,
            amount,
            currency: "INR",
            status: "captured",
            order_id: orderId,
            method: "upi",
            contact: "+919810000001",
            notes: { fit_approval: JOB, appointment_id: JOB, person_id: PERSON },
            created_at: Math.floor(NOW.getTime() / 1000),
          },
        },
      },
    },
    { bindings: { MESSAGE_QUEUE: fakeQueue() }, deps },
  );

/** The client goes to pay: Checkout's order and its amount. */
async function payNow(client: Awaited<ReturnType<typeof visit>>["client"]) {
  const answer = await (
    await client(`/api/visits/${JOB}/fit-approval/pay`)
  ).json<{
    checkout: { order_id: string; amount: number };
  }>();
  return answer.checkout;
}

const approval = () =>
  env.DB.prepare("SELECT state, tier, asks FROM fit_approvals WHERE appointment_id = ?1").bind(JOB).first();

describe("the technician sends the hair system chosen", () => {
  it("asks the client in their app, never showing the technician an amount", async () => {
    const { job } = await visit();
    await job.workTo("piece");
    const asked = await ask(job, NATURAL.tier);
    expect(asked.status).toBe(200);
    const answer = await asked.json<Record<string, unknown>>();
    expect(answer).toMatchObject({ state: "asked", product: NATURAL.tier, asks: 1, paid_at: null });
    expect(JSON.stringify(answer)).not.toContain(String(NATURAL.amount));
    const card = await (await job.get(`/api/tech/jobs/${JOB}`)).json<Record<string, unknown>>();
    expect(card).toMatchObject({ pay_before_fit: true, fit_approval: { state: "asked", product: NATURAL.tier } });
    const alerts = await env.DB.prepare("SELECT kind FROM client_app_alerts WHERE kind = 'fit_approval_asked'").all();
    expect(alerts.results).toHaveLength(1);
  });

  it("asks again for another hair system, once however often the same event lands", async () => {
    const { job } = await visit();
    await job.workTo("piece");
    await ask(job, "standard");
    await ask(job, NATURAL.tier, "event-ask-02");
    await ask(job, NATURAL.tier, "event-ask-02");
    expect(await approval()).toEqual({ state: "asked", tier: NATURAL.tier, asks: 2 });
    const alerts = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM client_app_alerts WHERE kind = 'fit_approval_asked'",
    ).first<{ n: number }>();
    expect(alerts?.n).toBe(2);
  });

  it("refuses a product not offered that day", async () => {
    const { job } = await visit();
    expect((await ask(job, "no_such_tier")).status).toBe(400);
  });

  it("refuses every ask while the switch is off, as the fit is paid by a link once fitted", async () => {
    const off = await oneVisit({}, {});
    expect((await ask(off, NATURAL.tier)).status).toBe(400);
  });
});

describe("the fit waits for the client to pay", () => {
  it("refuses the piece step until it is paid, then takes it, and closes with no link", async () => {
    const { job, payments, client } = await visit();
    await job.workTo("piece");
    const early = await job.post(path("piece"), { ...A_PIECE, product: NATURAL.tier }, "event-piece-00");
    expect(early.status).toBe(409);
    expect(await early.json()).toMatchObject({ error: { code: "not_paid" } });

    await ask(job, NATURAL.tier);
    const pay = await client(`/api/visits/${JOB}/fit-approval/pay`);
    expect(pay.status).toBe(200);
    const { checkout } = await pay.json<{ checkout: { order_id: string; amount: number; description: string } }>();
    expect(checkout).toMatchObject({
      amount: NATURAL.amount,
      description: expect.stringContaining("Natural") as string,
    });
    expect(payments.made.orders).toHaveLength(1);
    // Paying again before Razorpay's word comes answers the same order.
    const again = await (
      await client(`/api/visits/${JOB}/fit-approval/pay`)
    ).json<{ checkout: { order_id: string } }>();
    expect(again.checkout.order_id).toBe(checkout.order_id);
    expect(payments.made.orders).toHaveLength(1);

    expect((await paid(checkout.order_id, checkout.amount)).status).toBe(200);
    expect(await approval()).toMatchObject({ state: "paid" });
    const payment = await env.DB.prepare(
      "SELECT appointment_id FROM payments WHERE razorpay_payment_id = 'pay_fit_1'",
    ).first();
    expect(payment).toEqual({ appointment_id: JOB });
    const receipt = await env.DB.prepare("SELECT kind FROM outbound_messages WHERE kind = 'link_paid'").all();
    expect(receipt.results).toHaveLength(1);

    expect((await toThePiece(job, { ...A_PIECE, product: NATURAL.tier })).status).toBe(202);
    expect((await closeAsDone(job)).status).toBe(202);
    expect(payments.made.links).toEqual([]);
    expect(await env.DB.prepare("SELECT one_visit FROM appointments WHERE id = ?1").bind(JOB).first()).toEqual({
      one_visit: "fitted",
    });
  });

  // Another hair system after paying is a refund in full and a new ask (ADR 0358, decision 5).
  it("takes the fit of the hair system paid for, and no other", async () => {
    const { job, client } = await visit();
    await aPackage({ code: "celebrity", name: "Mane Man Celebrity", firstFit: 6_000_000, validFrom: "2026-09-01" });
    await job.workTo("piece");
    await ask(job, NATURAL.tier);
    const checkout = await payNow(client);
    await paid(checkout.order_id, checkout.amount);
    const dearer = await job.post(path("piece"), { ...A_PIECE, product: "celebrity" }, "event-piece-00");
    expect(dearer.status).toBe(409);
    const cheaper = await job.post(path("piece"), { ...A_PIECE, product: "standard" }, "event-piece-01");
    expect(cheaper.status).toBe(409);
  });

  it("refuses a piece whose hair system is another product than the one paid for", async () => {
    const { job, client } = await visit();
    await job.workTo("piece");
    await ask(job, NATURAL.tier);
    const checkout = await payNow(client);
    await paid(checkout.order_id, checkout.amount);
    const codeOf = (product: string) =>
      env.DB.prepare("SELECT code FROM hair_systems WHERE product = ?1").bind(product).first<string>("code");
    const piece = async (product: string) => ({ ...A_PIECE, product: NATURAL.tier, stock_code: await codeOf(product) });
    const other = await job.post(path("piece"), await piece("standard"), "event-piece-00");
    expect(other.status).toBe(400);
    expect(await other.json()).toMatchObject({ error: { code: "invalid_request", fields: ["stock_code"] } });
    expect((await job.post(path("piece"), await piece(NATURAL.tier), "event-piece-01")).status).toBe(202);
  });

  it("asks again once ops give the payment back in full, and not before", async () => {
    const { job, client } = await visit();
    await job.workTo("piece");
    await ask(job, NATURAL.tier);
    const checkout = await payNow(client);
    await paid(checkout.order_id, checkout.amount);
    await ask(job, "standard", "event-ask-02");
    expect(await approval()).toMatchObject({ state: "paid", tier: NATURAL.tier });
    await env.DB.prepare("UPDATE payments SET refunded_amount = amount WHERE razorpay_payment_id = 'pay_fit_1'").run();
    // Given back, it is no longer paid for: the fit waits for the next ask to be paid.
    const refunded = await job.post(path("piece"), { ...A_PIECE, product: NATURAL.tier }, "event-piece-00");
    expect(await refunded.json()).toMatchObject({ error: { code: "not_paid" } });
    // The first payment's receipt went before the new ask, as it would, the clock here standing still.
    await env.DB.prepare(
      "UPDATE outbound_messages SET created_at = '2026-09-21T06:00:00.000Z' WHERE kind = 'link_paid'",
    ).run();
    await ask(job, "standard", "event-ask-03");
    expect(await approval()).toMatchObject({ state: "asked", tier: "standard", asks: 2 });
    // The new hair system paid, with a receipt of its own.
    const again = await payNow(client);
    await paid(again.order_id, again.amount, "pay_fit_2");
    expect(await approval()).toMatchObject({ state: "paid", tier: "standard" });
    const receipts = await env.DB.prepare("SELECT id FROM outbound_messages WHERE kind = 'link_paid'").all();
    expect(receipts.results).toHaveLength(2);
  });

  it("approves free a hair system the client's code leaves nothing to pay for", async () => {
    const { job, client, payments } = await visit();
    await make({ code: "ALLOFF", value: 100, covers: ["first_fit"], oncePerClient: false });
    await job.workTo("piece");
    await ask(job, NATURAL.tier);
    const entered = await client(`/api/visits/${JOB}/fit-approval/discount-code`, "POST", { code: "alloff" });
    expect(entered.status).toBe(200);
    expect(await entered.json()).toMatchObject({ code: "ALLOFF", price: { amount: 0 } });
    expect(await (await client(`/api/visits/${JOB}/fit-approval/pay`)).json()).toEqual({ kind: "free" });
    expect(payments.made.orders).toEqual([]);
    // Nothing was paid, so another hair system may be asked for, and this one again.
    await ask(job, "standard", "event-ask-free-2");
    expect(await approval()).toMatchObject({ state: "asked", tier: "standard", asks: 2 });
    await ask(job, NATURAL.tier, "event-ask-free-3");
    expect(await (await client(`/api/visits/${JOB}/fit-approval/pay`)).json()).toEqual({ kind: "free" });
    expect((await toThePiece(job, { ...A_PIECE, product: NATURAL.tier })).status).toBe(202);
    // Once fitted, another ask is answered as it stands: the client is never asked to pay for one not fitted.
    const late = await ask(job, "standard", "event-ask-free-4");
    expect(late.status).toBe(200);
    expect(await late.json()).toMatchObject({ state: "free", product: NATURAL.tier, asks: 3, refunded: false });
    expect(await approval()).toMatchObject({ state: "free", tier: NATURAL.tier, asks: 3 });
    expect((await closeAsDone(job)).status).toBe(202);
    expect(payments.made.links).toEqual([]);
    const told = await env.DB.prepare("SELECT kind FROM outbound_messages WHERE kind = 'nothing_to_pay'").all();
    expect(told.results).toHaveLength(1);
  });

  // Its parts are the hair system, the code taken off it, and the package's service visit (ADR 0361).
  it("shows the client the price in its parts, with the code off the hair system, and none once it is free", async () => {
    const { job, client } = await visit();
    await make({ code: "TENOFF", value: 10, covers: ["first_fit"], oncePerClient: false });
    await make({ code: "ALLOFF", value: 100, covers: ["first_fit"], oncePerClient: false });
    await job.workTo("piece");
    await ask(job, NATURAL.tier);
    // Before any code: the same whatever the code takes, so the client reads what it came off.
    const listed = {
      list_price: { amount: NATURAL.amount },
      list_parts: { hair_system: { amount: NATURAL.amount - 200_000 }, service_visit: { amount: 200_000 } },
    };
    const visits = await (await client("/api/visits", "GET")).json<{ upcoming: { fit_approval: unknown }[] }>();
    expect(visits.upcoming[0]?.fit_approval).toMatchObject({
      ...listed,
      price: { amount: NATURAL.amount },
      parts: listed.list_parts,
      advance: null,
      advance_paid_on: null,
    });
    const tenOff = await client(`/api/visits/${JOB}/fit-approval/discount-code`, "POST", { code: "TENOFF" });
    expect(await tenOff.json()).toMatchObject({
      ...listed,
      price: { amount: 4_050_000 },
      parts: { hair_system: { amount: 3_850_000 }, service_visit: { amount: 200_000 } },
    });
    expect((await client(`/api/visits/${JOB}/fit-approval/discount-code`, "DELETE")).status).toBe(204);
    const allOff = await client(`/api/visits/${JOB}/fit-approval/discount-code`, "POST", { code: "ALLOFF" });
    expect(await allOff.json()).toMatchObject({ ...listed, price: { amount: 0 }, parts: null });
  });

  it("makes a new order once the client's code changes the price, and one on the old order is for ops", async () => {
    const { job, client, payments } = await visit();
    await make({ code: "TENOFF", value: 10, covers: ["first_fit"], oncePerClient: false });
    await job.workTo("piece");
    await ask(job, NATURAL.tier);
    const first = await (
      await client(`/api/visits/${JOB}/fit-approval/pay`)
    ).json<{
      checkout: { order_id: string; amount: number };
    }>();
    await client(`/api/visits/${JOB}/fit-approval/discount-code`, "POST", { code: "TENOFF" });
    const second = await (
      await client(`/api/visits/${JOB}/fit-approval/pay`)
    ).json<{
      checkout: { order_id: string; amount: number };
    }>();
    expect(second.checkout.amount).toBe(4_050_000);
    expect(second.checkout.order_id).not.toBe(first.checkout.order_id);
    expect(payments.made.orders).toHaveLength(2);
    // Taken off again, with nothing to show: the client reads their visit afresh, and pays the price as set.
    expect((await client(`/api/visits/${JOB}/fit-approval/discount-code`, "DELETE")).status).toBe(204);
    const third = await (await client(`/api/visits/${JOB}/fit-approval/pay`)).json<{ checkout: { amount: number } }>();
    expect(third.checkout.amount).toBe(NATURAL.amount);
    // Paid on an order let go: kept as the visit's, the fit still waits, and ops are told to give it back.
    await paid(first.checkout.order_id, first.checkout.amount, "pay_old");
    expect(await approval()).toMatchObject({ state: "asked" });
  });

  it("sends it back to the technician when the client asks for another", async () => {
    const { job, client } = await visit();
    await job.workTo("piece");
    await ask(job, NATURAL.tier);
    const answer = await client(`/api/visits/${JOB}/fit-approval/not-this-one`);
    expect(await answer.json()).toMatchObject({ state: "not_this_one" });
    expect((await client(`/api/visits/${JOB}/fit-approval/pay`)).status).toBe(409);
    await ask(job, "standard", "event-ask-02");
    expect(await approval()).toMatchObject({ state: "asked", tier: "standard", asks: 2 });
  });

  it("finds a payment whose word never came when the technician checks", async () => {
    const { job, client, payments } = await visit();
    await job.workTo("piece");
    await ask(job, NATURAL.tier);
    const { checkout } = await (
      await client(`/api/visits/${JOB}/fit-approval/pay`)
    ).json<{
      checkout: { order_id: string; amount: number };
    }>();
    payments.paymentsOn.set(checkout.order_id, [
      {
        id: "pay_quiet",
        amount: checkout.amount,
        currency: "INR",
        status: "captured",
        order_id: checkout.order_id,
        method: "upi",
        created_at: Math.floor(NOW.getTime() / 1000),
      },
    ]);
    const checked = await job.post(`/api/tech/jobs/${JOB}/fit-approval/check`, {}, "event-check-01");
    expect(await checked.json()).toMatchObject({ state: "paid" });
  });
});

describe("what may never pay the fit", () => {
  it("lets the order go as the client's code comes off, so the cheaper order pays nothing", async () => {
    const { job, client } = await visit();
    await make({ code: "TENOFF", value: 10, covers: ["first_fit"], oncePerClient: false });
    await job.workTo("piece");
    await ask(job, NATURAL.tier);
    await client(`/api/visits/${JOB}/fit-approval/discount-code`, "POST", { code: "TENOFF" });
    const discounted = await payNow(client);
    expect(discounted.amount).toBe(4_050_000);
    expect((await client(`/api/visits/${JOB}/fit-approval/discount-code`, "DELETE")).status).toBe(204);
    const told = fakeDependencies();
    await paid(discounted.order_id, discounted.amount, "pay_cheap", told);
    expect(await approval()).toMatchObject({ state: "asked" });
    expect(told.alerts.join(" ")).toContain("Refund payment pay_cheap in full");
    expect((await job.post(path("piece"), { ...A_PIECE, product: NATURAL.tier }, "event-piece-00")).status).toBe(409);
  });

  // A code the client typed as they booked stays on the hold that booked the visit, not on the visit itself.
  it("pays nothing on the cheaper order once a code from the booking comes off", async () => {
    const { job, client } = await visit();
    await make({ code: "TENOFF", value: 10, covers: ["first_fit"], oncePerClient: false });
    const code = await env.DB.prepare("SELECT id FROM discount_codes WHERE code = 'TENOFF'").first<{ id: string }>();
    const hold = await aHold({
      person_id: PERSON,
      technician_id: IMRAN,
      type: "first_fit",
      state: "booked",
      appointment_id: JOB,
    });
    await useOnNewHold(env.DB, { codeId: code?.id ?? "", personId: PERSON, holdId: hold.id ?? "" }, NOW).run();
    await job.workTo("piece");
    await ask(job, NATURAL.tier);
    const discounted = await payNow(client);
    expect(discounted.amount).toBe(4_050_000);
    expect((await client(`/api/visits/${JOB}/fit-approval/discount-code`, "DELETE")).status).toBe(204);
    const told = fakeDependencies();
    await paid(discounted.order_id, discounted.amount, "pay_booked_code", told);
    expect(await approval()).toMatchObject({ state: "asked" });
    expect(told.alerts.join(" ")).toContain("Refund payment pay_booked_code in full");
  });

  it("makes one order the client pays however many pays arrive at once", async () => {
    const { job, client } = await visit();
    await job.workTo("piece");
    await ask(job, NATURAL.tier);
    const [first, second] = await Promise.all([payNow(client), payNow(client)]);
    expect(first.order_id).toBe(second.order_id);
    const row = await env.DB.prepare("SELECT razorpay_order_id FROM fit_approvals").first<{
      razorpay_order_id: string;
    }>();
    expect(row?.razorpay_order_id).toBe(first.order_id);
  });

  it("refuses to pay, or to be paid, once the visit has closed", async () => {
    const { job, client } = await visit();
    await job.workTo("piece");
    await ask(job, NATURAL.tier);
    const checkout = await payNow(client);
    await env.DB.prepare("UPDATE appointments SET status = 'cancelled' WHERE id = ?1").bind(JOB).run();
    expect((await client(`/api/visits/${JOB}/fit-approval/pay`)).status).toBe(409);
    const told = fakeDependencies();
    await paid(checkout.order_id, checkout.amount, "pay_late", told);
    expect(await approval()).toMatchObject({ state: "asked" });
    expect(told.alerts.join(" ")).toContain("Refund payment pay_late in full");
  });

  it("sends the client's receipt once, however often Razorpay says it was paid", async () => {
    const { job, client } = await visit();
    await job.workTo("piece");
    await ask(job, NATURAL.tier);
    const checkout = await payNow(client);
    await paid(checkout.order_id, checkout.amount);
    await paid(checkout.order_id, checkout.amount);
    const receipts = await env.DB.prepare("SELECT id FROM outbound_messages WHERE kind = 'link_paid'").all();
    expect(receipts.results).toHaveLength(1);
  });

  it("is found by the cron where Razorpay's word never came", async () => {
    const { job, client, payments } = await visit();
    await job.workTo("piece");
    await ask(job, NATURAL.tier);
    const checkout = await payNow(client);
    payments.paymentsOn.set(checkout.order_id, [
      {
        id: "pay_unheard",
        amount: checkout.amount,
        currency: "INR",
        status: "captured",
        order_id: checkout.order_id,
        method: "upi",
        created_at: Math.floor(NOW.getTime() / 1000),
      },
    ]);
    const told: string[] = [];
    const deps = {
      payments,
      alertOnce: (alert: { message: string }) => {
        told.push(alert.message);
        return Promise.resolve();
      },
      resolveAlert: () => Promise.resolve(),
      log: createLogger(),
      hashSalt: "salt",
      book: () => Promise.resolve(),
    };
    const later = new Date(NOW.getTime() + 30 * 60_000);
    expect(await catchUpWithRazorpay(env.DB, deps, createCallBudget(10), later)).toBe(1);
    expect(await approval()).toMatchObject({ state: "paid" });
    expect(told).toHaveLength(1);
  });
});

describe("a visit that fitted nothing", () => {
  it("gives a payment back in full when the client decides against the fit", async () => {
    const { job, client, payments } = await visit();
    await job.workTo("piece");
    await ask(job, NATURAL.tier);
    const { checkout } = await (
      await client(`/api/visits/${JOB}/fit-approval/pay`)
    ).json<{
      checkout: { order_id: string; amount: number };
    }>();
    await paid(checkout.order_id, checkout.amount);
    await toThePiece(job, { declined: true });
    expect((await closeAsDone(job)).status).toBe(202);
    expect(payments.made.refunds).toEqual([{ paymentId: "pay_fit_1", amount: NATURAL.amount }]);
    const told = await env.DB.prepare("SELECT kind FROM outbound_messages WHERE kind = 'fit_refunded'").all();
    expect(told.results).toHaveLength(1);
    const composed = await composeFitRefunded(env.DB, JOB, PERSON);
    expect("template" in composed && renderMessage(composed.template, composed.params)).toBe(
      "Hi Rohit, your refund is on its way.\nWe've refunded Rs. 45,000 for your Mane Man Natural hair patch to your UPI (5 to 7 working days).",
    );
  });

  it("tells the client of a refund Razorpay made before under the same receipt, which it answers without an ID", async () => {
    const { job, client, payments } = await visit();
    await job.workTo("piece");
    await ask(job, NATURAL.tier);
    const { checkout } = await (
      await client(`/api/visits/${JOB}/fit-approval/pay`)
    ).json<{
      checkout: { order_id: string; amount: number };
    }>();
    await paid(checkout.order_id, checkout.amount);
    // A close asked before, whose refund Razorpay made without saying so.
    await payments.refund("pay_fit_1", { amount: NATURAL.amount, receipt: `nf-${JOB}`, notes: {} });
    await toThePiece(job, { declined: true });
    expect((await closeAsDone(job)).status).toBe(202);
    const told = await env.DB.prepare("SELECT kind FROM outbound_messages WHERE kind = 'fit_refunded'").all();
    expect(told.results).toHaveLength(1);
    const composed = await composeFitRefunded(env.DB, JOB, PERSON);
    expect("template" in composed && renderMessage(composed.template, composed.params)).toContain(
      "We've refunded Rs. 45,000 for your Mane Man Natural hair patch",
    );
  });

  it("is Finance's to check after a refund with no answer, and a close sent again does not ask for it", async () => {
    const { job, client, payments } = await visit();
    await job.workTo("piece");
    await ask(job, NATURAL.tier);
    const { checkout } = await (
      await client(`/api/visits/${JOB}/fit-approval/pay`)
    ).json<{
      checkout: { order_id: string; amount: number };
    }>();
    await paid(checkout.order_id, checkout.amount);
    let asks = 0;
    payments.refund = () => {
      asks += 1;
      return Promise.reject(new PaymentUnanswered("refund", new Error("The operation timed out.")));
    };
    const fit = { appointmentId: JOB, razorpayPaymentId: "pay_fit_1" };
    const deps = { ...fakeDependencies({ payments }), log: createLogger() };
    await giveBackInFull(env.DB, deps, fit, NOW);
    const asked = asks;
    expect(asked).toBeGreaterThan(0);
    await giveBackInFull(env.DB, deps, fit, NOW);
    expect(asks).toBe(asked);
    const open = await env.DB.prepare(
      "SELECT unanswered, count FROM alerts WHERE key = 'fit_refund:' || ?1 AND resolved_at IS NULL",
    )
      .bind(JOB)
      .all();
    expect(open.results).toEqual([{ unanswered: 1, count: 1 }]);
  });

  it("leaves a payment for a fit booked for later to ops, on the Tasks board", async () => {
    const { job, client, payments } = await visit();
    await job.workTo("piece");
    await ask(job, NATURAL.tier);
    const { checkout } = await (
      await client(`/api/visits/${JOB}/fit-approval/pay`)
    ).json<{
      checkout: { order_id: string; amount: number };
    }>();
    await paid(checkout.order_id, checkout.amount);
    await toThePiece(job, { product: NATURAL.tier, fit_later: true });
    await closeAsDone(job);
    expect(payments.made.refunds).toEqual([]);
    const { tasks } = await outstandingTasks(env.DB, NOW, TASK_SLA_HOURS);
    const notFitted: unknown = expect.objectContaining({ why: "not_fitted" });
    expect(tasks).toContainEqual(expect.objectContaining({ group: "payment_to_refund", facts: notFitted }));
  });

  it("asks nobody to refund a payment whose refund waits, until it is left to Finance", async () => {
    const { job, client, payments } = await visit();
    await job.workTo("piece");
    await ask(job, NATURAL.tier);
    const checkout = await payNow(client);
    await paid(checkout.order_id, checkout.amount);
    // A drawer's refund of it is being asked for, whenever the close comes.
    await env.DB.prepare(
      `INSERT INTO refund_asks (drawer_key, payment_id, amount, receipt, asked_at, nth)
       SELECT 'drawer', id, 10000, 'part-1', '2026-12-31T00:00:00.000Z', 1 FROM payments
        WHERE razorpay_payment_id = 'pay_fit_1'`,
    ).run();
    await toThePiece(job, { declined: true });
    await closeAsDone(job);
    expect(payments.made.refunds).toEqual([]);
    expect(await env.DB.prepare("SELECT kind, settled_at FROM refunds_owed").all()).toMatchObject({
      results: [{ kind: "not_fitted", settled_at: null }],
    });
    const toRefund = async () =>
      (await outstandingTasks(env.DB, NOW, TASK_SLA_HOURS)).tasks.filter((task) => task.group === "payment_to_refund");
    expect(await toRefund()).toEqual([]);

    await env.DB.prepare("UPDATE refunds_owed SET settled_at = ?1").bind(NOW.toISOString()).run();
    expect(await toRefund()).toHaveLength(1);
  });

  it("lets an ask go unpaid when the client decides against the fit", async () => {
    const { job } = await visit();
    await job.workTo("piece");
    await ask(job, NATURAL.tier);
    await toThePiece(job, { declined: true });
    await closeAsDone(job);
    expect(await approval()).toMatchObject({ state: "withdrawn" });
  });
});

// docs/decisions/0432-an-advance-on-the-fit.md
describe("a client who paid an advance", () => {
  const fitOfAdvance = (id: string | undefined) =>
    env.DB.prepare("SELECT fit_id FROM advance_links WHERE id = ?1")
      .bind(id ?? null)
      .first<{ fit_id: string | null }>();

  it("pays the fit less the advance, which is then the visit's, and freed once they decide against the fit", async () => {
    const { job, client } = await visit();
    // Paid at half past midnight on the 21st in India, the 20th in UTC.
    const { advance } = await anAdvance({ person_id: PERSON, paid_at: "2026-09-20T19:00:00.000Z" });
    await job.workTo("piece");
    await ask(job, NATURAL.tier);
    const visits = await (await client("/api/visits", "GET")).json<{ upcoming: { fit_approval: unknown }[] }>();
    expect(visits.upcoming[0]?.fit_approval).toMatchObject({
      price: { amount: NATURAL.amount },
      advance: 600_000,
      advance_paid_on: "2026-09-21",
    });
    const first = await payNow(client);
    expect(first.amount).toBe(NATURAL.amount - 600_000);
    expect(await fitOfAdvance(advance.id)).toEqual({ fit_id: JOB });
    expect((await payNow(client)).order_id).toBe(first.order_id);
    await toThePiece(job, { declined: true });
    await closeAsDone(job);
    expect(await fitOfAdvance(advance.id)).toEqual({ fit_id: null });
  });

  it("approves free a fit the advance pays in full", async () => {
    const { job, client, payments } = await visit();
    const { advance } = await anAdvance({ person_id: PERSON, amount: NATURAL.amount, amount_ex_gst: NATURAL.amount });
    await job.workTo("piece");
    await ask(job, NATURAL.tier);
    expect(await (await client(`/api/visits/${JOB}/fit-approval/pay`)).json()).toEqual({ kind: "free" });
    expect(payments.made.orders).toEqual([]);
    expect(await fitOfAdvance(advance.id)).toEqual({ fit_id: JOB });
  });
});

describe("ops", () => {
  it("read in the visit's story the hair system sent, by its name, and where its payment stands", async () => {
    const { job, client } = await visit();
    await job.workTo("piece");
    await ask(job, NATURAL.tier);
    const story = async () =>
      (await (await request(job.ops, `/api/visits/${JOB}/story`)).json<{ fit_approval: unknown }>()).fit_approval;
    expect(await story()).toMatchObject({ state: "asked", product_name: NATURAL.name, paid_at: null });
    const checkout = await payNow(client);
    await paid(checkout.order_id, checkout.amount);
    expect(await story()).toMatchObject({ state: "paid", product_name: NATURAL.name, refunded: false });
  });

  // A full refund read "Refunded: not fitted" on the board, a refund after the fit as well.
  it.each([
    ["fitted", { ...A_PIECE, product: NATURAL.tier }, true],
    ["decided against", { declined: true }, false],
  ] as const)(
    "read a payment given back once the client was %s as one for a fit made or not",
    async (_, piece, fitted) => {
      const { job, client } = await visit();
      await job.workTo("piece");
      await ask(job, NATURAL.tier);
      const checkout = await payNow(client);
      await paid(checkout.order_id, checkout.amount);
      await toThePiece(job, piece);
      await closeAsDone(job);
      await env.DB.prepare(
        "UPDATE payments SET refunded_amount = amount WHERE razorpay_payment_id = 'pay_fit_1'",
      ).run();
      const story = await (await request(job.ops, `/api/visits/${JOB}/story`)).json<{ fit_approval: unknown }>();
      expect(story.fit_approval).toMatchObject({ state: "paid", refunded: true, fitted });
    },
  );

  it("are told once of an ask still unpaid a quarter of an hour on", async () => {
    const { job } = await visit();
    await job.workTo("piece");
    await ask(job, NATURAL.tier);
    const raised: string[] = [];
    const alertOnce = (alert: { key: string }) => {
      raised.push(alert.key);
      return Promise.resolve();
    };
    // Another visit closed elsewhere leaves this one's alert alone.
    const other = await aVisit({ person_id: PERSON, technician_id: IMRAN });
    await anOutcome({ id: other.id ?? "", technicianId: IMRAN }, NOW.toISOString());
    expect(await alertUnpaidFits(env.DB, alertOnce, new Date(NOW.getTime() + 10 * 60_000))).toBe(0);
    expect(await alertUnpaidFits(env.DB, alertOnce, new Date(NOW.getTime() + 16 * 60_000))).toBe(1);
    expect(await alertUnpaidFits(env.DB, alertOnce, new Date(NOW.getTime() + 30 * 60_000))).toBe(0);
    expect(raised).toEqual([`fit_unpaid:${JOB}:1`]);
  });
});

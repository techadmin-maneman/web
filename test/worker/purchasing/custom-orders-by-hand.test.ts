// A custom order free for a client with a paid first fit, and one paid and refunded outside Razorpay, recorded by ops
// (docs/decisions/0427-free-and-hand-recorded-custom-orders.md); and who a paid one's tasks name its client to
// (docs/decisions/0174-custom-orders.md).

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { composeCustomOrderPaid } from "../../../src/domain/money/custom-order-payments.ts";
import { composeCustomOrderRefunded } from "../../../src/domain/money/custom-order-refunds.ts";
import { exitStatement } from "../../../src/domain/ops/task-exits.ts";
import { outstandingTasks } from "../../../src/domain/ops/tasks.ts";
import { indiaDate } from "../../../src/lib/india-time.ts";
import { createStubPayments, type StubPayments } from "../../../src/providers/payments/stub.ts";
import { TASK_SLA_HOURS } from "../../../src/policy/tasks.ts";
import { servedPincode } from "../app/client-profile-fixtures.ts";
import { captureLogs, deliverRazorpay, markDatabase, NOW, request } from "../helpers.ts";
import { JOB, PERSON, working, type Working } from "../job-fixtures.ts";
import { aPayment, aPaymentLink } from "../fixtures/index.ts";
import { AT, nextSerial, writeRow } from "../fixtures/rows.ts";
import { enforce, listStaff, opsAs, person, post } from "../ops/staff-fixtures.ts";

interface Order {
  id: string;
  number: number;
  status: string;
  amount: number;
  paid_by: string | null;
  short_url: string | null;
  po_number: number | null;
  po_id: string | null;
  may_cancel: boolean;
}
interface Orders {
  orders: Order[];
  first_fit_paid_at: string | null;
}

let job: Working;
let payments: StubPayments;
let supplier: string;
const TODAY = indiaDate(NOW);

const orders = async () => (await request(job.ops, `/api/clients/${PERSON}/custom-orders`)).json<Orders>();
const codeOf = async (res: Response) => (await res.json<{ error: { code: string; fields?: string[] } }>()).error;
const raise = (amount = 4_500_000) =>
  job.opsPost(`/api/clients/${PERSON}/custom-orders`, {
    supplier_id: supplier,
    supplier_price: 15_000,
    amount,
    promised_on: "2026-10-20",
    note: null,
  });
const raised = async (amount?: number): Promise<Order> => {
  const [order] = (await (await raise(amount)).json<Orders>()).orders;
  if (order === undefined) throw new Error("no order raised");
  return order;
};
const pay = (id: string, over: Record<string, unknown> = {}) =>
  job.opsPost(`/api/custom-orders/${id}/payment`, {
    amount: 4_500_000,
    method: "bank_transfer",
    reference: "hdfc000123",
    paid_on: TODAY,
    ...over,
  });
const refundByHand = (id: string, over: Record<string, unknown> = {}) =>
  job.opsPost(`/api/custom-orders/${id}/refund-by-hand`, {
    reason: "not_ordered",
    reference: "neft998877",
    refunded_on: TODAY,
    ...over,
  });
const queued = async (kind: string) =>
  (
    await env.DB.prepare("SELECT subject_id FROM outbound_messages WHERE kind = ?1").bind(kind).all<{
      subject_id: string;
    }>()
  ).results.map((row) => row.subject_id);
const audited = (action: string) =>
  env.DB.prepare("SELECT actor_kind, actor, subject_id, detail FROM audit_log WHERE action = ?1")
    .bind(action)
    .first<{ actor_kind: string; actor: string; subject_id: string; detail: string }>();

/** The first fit's visit payment, held as Razorpay captured it or since part refunded. */
const fitPaid = (status = "captured") =>
  aPayment({ person_id: PERSON, appointment_id: JOB, status, captured_at: NOW.toISOString() });

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  payments = createStubPayments();
  job = await working("first_fit", { payments });
  await env.DB.prepare(
    `INSERT INTO services (kind, tier, name, minutes, sort, updated_by, updated_at)
     VALUES ('first_fit', 'essential', 'Mane Man Essential', 120, 1, 'test', ?1)`,
  )
    .bind(NOW.toISOString())
    .run();
  const added = await job.opsPost("/api/suppliers", {
    name: "Lumina Hair Co",
    gstin: null,
    country: "CN",
    currency: "USD",
    contact_name: null,
    contact_phone: null,
    contact_email: null,
    payment_terms_days: 30,
    warranty_days: 90,
  });
  supplier = (await added.json<{ suppliers: { id: string }[] }>()).suppliers[0]?.id ?? "";
  await env.DB.prepare(
    `INSERT INTO hair_profiles (id, person_id, staff, created_at, product, base_width_in, base_length_in, colour,
       grey_percent, density_percent)
     VALUES ('hp-1', ?1, 'ops@localhost', ?2, 'essential', 7.5, 9, '1B', 30, 120)`,
  )
    .bind(PERSON, NOW.toISOString())
    .run();
});

describe("a custom order for a client whose first fit is paid", () => {
  it("is free and ordered at once: no link, no message, nothing to Books, whatever amount was sent", async () => {
    await fitPaid("partially_refunded");
    expect((await orders()).first_fit_paid_at).toBe(NOW.toISOString());
    const order = await raised(4_500_000);
    expect(order).toMatchObject({ status: "paid", amount: 0, paid_by: "free", short_url: null });
    expect(order.po_number).not.toBeNull();
    expect(payments.made.links).toEqual([]);
    expect(await queued("payment_link")).toEqual([]);
    // Only the fit's own payment: none for the order, so Books has nothing to take.
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM payments").first<number>("n")).toBe(1);
    expect(JSON.parse((await audited("custom_order.raise"))?.detail ?? "{}")).toMatchObject({ amount: 0, free: true });
  });

  it("is cancelled with its purchase order while that is a draft or approved, and not once it is sent", async () => {
    await fitPaid();
    const poState = (id: string) =>
      env.DB.prepare("SELECT state, cancel_reason FROM purchase_orders WHERE id = ?1").bind(id).first();
    // The read says whether it may be cancelled, as the cancel itself holds it.
    const mayCancel = async (id: string) => (await orders()).orders.find((each) => each.id === id)?.may_cancel;
    const drafted = await raised(0);
    expect(await mayCancel(drafted.id)).toBe(true);
    expect((await job.opsPost(`/api/custom-orders/${drafted.id}/cancel`)).status).toBe(200);
    expect(await mayCancel(drafted.id)).toBe(false);
    // Cancelled, it still reads as free, not as Rs. 0.
    expect((await orders()).orders.find((each) => each.id === drafted.id)).toMatchObject({
      status: "cancelled",
      paid_by: "free",
    });
    expect(await poState(drafted.po_id ?? "")).toEqual({
      state: "cancelled",
      cancel_reason: `CU-${String(drafted.number).padStart(4, "0")} cancelled before it was sent`,
    });
    expect(await audited("custom_order.cancel")).not.toBeNull();

    const approved = await raised(0);
    await env.DB.prepare("UPDATE purchase_orders SET state = 'approved' WHERE id = ?1").bind(approved.po_id).run();
    expect(await mayCancel(approved.id)).toBe(true);
    expect((await job.opsPost(`/api/custom-orders/${approved.id}/cancel`)).status).toBe(200);
    expect(await poState(approved.po_id ?? "")).toMatchObject({ state: "cancelled" });

    const sent = await raised(0);
    await env.DB.prepare("UPDATE purchase_orders SET state = 'sent' WHERE id = ?1").bind(sent.po_id).run();
    expect(await mayCancel(sent.id)).toBe(false);
    const refused = await job.opsPost(`/api/custom-orders/${sent.id}/cancel`);
    expect(refused.status).toBe(409);
    expect(await codeOf(refused)).toMatchObject({ code: "order_state" });
    expect(await poState(sent.po_id ?? "")).toMatchObject({ state: "sent" });
    expect((await orders()).orders.find((each) => each.id === sent.id)?.status).toBe("ordered");

    // Its draft cancelled on Purchasing, it still reads as paid, and may no longer be cancelled.
    const dropped = await raised(0);
    await env.DB.prepare("UPDATE purchase_orders SET state = 'cancelled' WHERE id = ?1").bind(dropped.po_id).run();
    expect((await orders()).orders.find((each) => each.id === dropped.id)?.status).toBe("paid");
    expect(await mayCancel(dropped.id)).toBe(false);
    expect((await job.opsPost(`/api/custom-orders/${dropped.id}/cancel`)).status).toBe(409);
  });

  it("is cancelled by Care only while its purchase order is a draft: once approved, by who may cancel that", async () => {
    await fitPaid();
    const CARE = "care@maneman.test";
    const BOTH = "supply@maneman.test";
    await listStaff(CARE, ["customer_care:act:national"]);
    await listStaff(BOTH, ["customer_care:act:national", "supply_chain:manage:national"]);
    const approved = await raised(0);
    const drafted = await raised(0);
    await enforce();
    await env.DB.prepare("UPDATE purchase_orders SET state = 'approved' WHERE id = ?1").bind(approved.po_id).run();
    const as = (email: string) => {
      const app = opsAs(person(email));
      return {
        may: async (id: string) =>
          (await (await request(app, `/api/clients/${PERSON}/custom-orders`)).json<Orders>()).orders.find(
            (each) => each.id === id,
          )?.may_cancel,
        cancel: (id: string) => post(app, `/api/custom-orders/${id}/cancel`, {}),
      };
    };
    const [care, supply] = [as(CARE), as(BOTH)];

    const logs = captureLogs();
    const refusals = () => logs.lines().filter(({ event }) => event === "staff_access_refused").length;
    expect([await care.may(drafted.id), await care.may(approved.id)]).toEqual([true, false]);
    // Only what is asked for and refused is logged as refused.
    expect(refusals()).toBe(0);
    const refused = await care.cancel(approved.id);
    expect(refusals()).toBe(1);
    expect(refused.status).toBe(403);
    expect(await codeOf(refused)).toMatchObject({ code: "not_permitted" });
    const state = "SELECT state FROM purchase_orders WHERE id = ?1";
    expect(await env.DB.prepare(state).bind(approved.po_id).first("state")).toBe("approved");
    expect((await care.cancel(drafted.id)).status).toBe(200);

    expect(await supply.may(approved.id)).toBe(true);
    expect((await supply.cancel(approved.id)).status).toBe(200);
    expect(await env.DB.prepare(state).bind(approved.po_id).first("state")).toBe("cancelled");
  });

  it("is read on the server when it is raised: a fit paid in the app counts, a waived or cancelled one does not", async () => {
    // Its payment refunded in full, or the fit deleted, or cancelled: the order is no longer free.
    await fitPaid("refunded");
    expect((await orders()).first_fit_paid_at).toBeNull();
    await env.DB.prepare("UPDATE payments SET status = 'captured' WHERE appointment_id = ?1").bind(JOB).run();
    await env.DB.prepare("UPDATE appointments SET deleted_at = ?2 WHERE id = ?1").bind(JOB, NOW.toISOString()).run();
    expect((await orders()).first_fit_paid_at).toBeNull();
    await env.DB.prepare("UPDATE appointments SET deleted_at = NULL, status = 'cancelled' WHERE id = ?1")
      .bind(JOB)
      .run();
    expect((await orders()).first_fit_paid_at).toBeNull();
    expect(await codeOf(await raise(0))).toMatchObject({ code: "invalid_request", fields: ["amount"] });
    // A one visit: the fit approved and paid in the app (docs/decisions/0358-the-fit-is-paid-before-it-starts.md).
    await env.DB.prepare("UPDATE appointments SET status = 'scheduled', type = 'consultation' WHERE id = ?1")
      .bind(JOB)
      .run();
    await env.DB.prepare(
      `INSERT INTO fit_approvals (appointment_id, tier, state, asks, asked_at, updated_at)
       VALUES (?1, 'essential', 'free', 1, ?2, ?2)`,
    )
      .bind(JOB, NOW.toISOString())
      .run();
    expect((await orders()).first_fit_paid_at).toBeNull();
    await env.DB.prepare("UPDATE fit_approvals SET state = 'paid' WHERE appointment_id = ?1").bind(JOB).run();
    // Its visit deleted, or cancelled: the fit paid in the app no longer counts either.
    await env.DB.prepare("UPDATE appointments SET deleted_at = ?2 WHERE id = ?1").bind(JOB, NOW.toISOString()).run();
    expect((await orders()).first_fit_paid_at).toBeNull();
    await env.DB.prepare("UPDATE appointments SET deleted_at = NULL, status = 'cancelled' WHERE id = ?1")
      .bind(JOB)
      .run();
    expect((await orders()).first_fit_paid_at).toBeNull();
    await env.DB.prepare("UPDATE appointments SET status = 'scheduled' WHERE id = ?1").bind(JOB).run();
    expect((await raised(0)).paid_by).toBe("free");
  });

  it("does not count a payment of an add-on's own link as the fit paid", async () => {
    // A fit a code waived, with dye added at the visit and paid by its own link (docs/decisions/0431-add-ons.md).
    await aPayment({ person_id: PERSON, appointment_id: JOB, razorpay_payment_id: "pay_dye00000001" });
    await aPaymentLink({
      add_on_appointment_id: JOB,
      add_on: "dye",
      razorpay_payment_id: "pay_dye00000001",
      paid_at: TODAY,
    });
    expect((await orders()).first_fit_paid_at).toBeNull();
    await fitPaid();
    expect((await orders()).first_fit_paid_at).toBe(NOW.toISOString());
  });
});

describe("a custom order for a client who pays", () => {
  it("is refused at 0 and below 100 paise, and still sends its link", async () => {
    expect((await orders()).first_fit_paid_at).toBeNull();
    expect(await codeOf(await raise(0))).toMatchObject({ code: "invalid_request", fields: ["amount"] });
    expect((await raise(99)).status).toBe(400);
    const order = await raised();
    expect(order).toMatchObject({ status: "awaiting_payment", paid_by: null });
    expect(payments.made.links).toHaveLength(1);
  });
});

describe("a custom order's payment recorded by hand", () => {
  it("is its client's captured payment with the next receipt, their receipt queued, its link closed and its order drafted", async () => {
    const order = await raised();
    const linkId = await env.DB.prepare("SELECT razorpay_link_id FROM custom_orders").first<string>("razorpay_link_id");
    const recorded = await pay(order.id);
    expect(recorded.status).toBe(200);
    const [shown] = (await recorded.json<Orders>()).orders;
    expect(shown).toMatchObject({ status: "paid", paid_by: "bank_transfer" });
    expect(shown?.po_number).not.toBeNull();
    const payment = await env.DB.prepare(
      "SELECT id, amount, method, status, reference, appointment_id FROM payments WHERE razorpay_payment_id = ?1",
    )
      .bind("manual:HDFC000123")
      .first();
    expect(payment).toMatchObject({
      amount: 4_500_000,
      method: "bank_transfer",
      status: "captured",
      appointment_id: null,
    });
    expect(payment?.reference).toEqual(expect.any(String));
    expect(await queued("custom_order_paid")).toEqual([payment?.id]);
    expect(payments.made.cancelledLinks).toEqual([linkId]);
    expect(await composeCustomOrderPaid(env.DB, String(payment?.id), PERSON)).toEqual({
      template: "custom_order_paid_v1",
      params: ["Rohit", expect.stringMatching(/^CU-\d{4,}$/), "", "", "", "Rs. 45,000", payment?.reference],
      hindi: {},
    });
    const audit = await audited("custom_order.payment_record");
    expect(audit).toMatchObject({ actor_kind: "staff", subject_id: PERSON });
    expect(JSON.parse(audit?.detail ?? "{}")).toMatchObject({ custom_order: order.id, method: "bank_transfer" });
  });

  it("is refused for any amount but the order's, a day ahead, a reference used already, or an order not awaiting it", async () => {
    const order = await raised();
    expect(await codeOf(await pay(order.id, { amount: 4_000_000 }))).toMatchObject({ fields: ["amount"] });
    expect(await codeOf(await pay(order.id, { paid_on: "2099-01-01" }))).toMatchObject({ fields: ["paid_on"] });
    expect((await pay(order.id)).status).toBe(200);
    expect(await codeOf(await pay(order.id, { reference: "other0001" }))).toMatchObject({ code: "order_state" });
    const another = await raised();
    expect(await codeOf(await pay(another.id, { reference: "HDFC000123" }))).toMatchObject({ code: "reference_used" });
    // A UPI payment at a visit under the same reference is the same money too.
    await aPayment({ person_id: PERSON, razorpay_payment_id: "upi:UTR55555", amount: 100 });
    expect(await codeOf(await pay(another.id, { reference: "utr55555" }))).toMatchObject({ code: "reference_used" });
  });

  it("is refused, not failed, when the same reference comes for two orders at the same time", async () => {
    const [first, second] = [await raised(), await raised()];
    const answers = await Promise.all([
      pay(first.id, { reference: "SAME0001" }),
      pay(second.id, { reference: "SAME0001" }),
    ]);
    expect(answers.map((each) => each.status).sort()).toEqual([200, 409]);
    const refused = answers.find((each) => each.status === 409);
    expect(await codeOf(refused ?? answers[0])).toMatchObject({ code: "reference_used" });
  });

  it("and its refund by hand need Money MANAGE", async () => {
    const order = await raised();
    await enforce();
    await listStaff("finance@maneman.in", ["money:act:national", "clients_care:manage:national"]);
    const app = opsAs(person("finance@maneman.in"));
    expect((await post(app, `/api/custom-orders/${order.id}/payment`, {})).status).toBe(403);
    expect((await post(app, `/api/custom-orders/${order.id}/refund-by-hand`, {})).status).toBe(403);
  });
});

describe("a custom order's refund", () => {
  it("by hand shows on the order, refunds the payment, cancels the draft, tells the client, and is written once", async () => {
    const order = await raised();
    await pay(order.id);
    const refunded = await refundByHand(order.id);
    expect(refunded.status).toBe(200);
    expect((await refunded.json<Orders>()).orders[0]).toMatchObject({ status: "refunded", paid_by: "bank_transfer" });
    expect(
      await env.DB.prepare(
        "SELECT status, refunded_amount FROM payments WHERE razorpay_payment_id LIKE 'manual:%'",
      ).first(),
    ).toEqual({ status: "refunded", refunded_amount: 4_500_000 });
    expect(await env.DB.prepare("SELECT razorpay_refund_id, amount, status FROM refunds").first()).toEqual({
      razorpay_refund_id: "manual:NEFT998877",
      amount: 4_500_000,
      status: "processed",
    });
    expect(await env.DB.prepare("SELECT state FROM purchase_orders").first<string>("state")).toBe("cancelled");
    expect(await queued("custom_order_refunded")).toEqual([order.id]);
    expect(await composeCustomOrderRefunded(env.DB, order.id, PERSON)).toMatchObject({
      template: "custom_order_refunded_v1",
      params: expect.arrayContaining(["Rs. 45,000", "bank account"]) as string[],
    });
    expect(await audited("custom_order.refund_record")).toMatchObject({ actor_kind: "staff", subject_id: PERSON });
    expect((await refundByHand(order.id, { reference: "neft000001" })).status).toBe(409);
    expect(payments.made.refunds).toEqual([]);
    expect(await queued("custom_order_refunded")).toHaveLength(1);
  });

  it("by hand may be dated from the day the money came, not the day it was recorded", async () => {
    const order = await raised();
    const daysAgo = (days: number) => indiaDate(new Date(NOW.getTime() - days * 86_400_000));
    await env.DB.prepare("UPDATE custom_orders SET raised_at = ?2 WHERE id = ?1")
      .bind(order.id, new Date(NOW.getTime() - 5 * 86_400_000).toISOString())
      .run();
    expect((await pay(order.id, { paid_on: daysAgo(3) })).status).toBe(200);
    expect(await codeOf(await refundByHand(order.id, { refunded_on: daysAgo(4) }))).toMatchObject({
      fields: ["refunded_on"],
    });
    expect((await refundByHand(order.id, { refunded_on: daysAgo(3) })).status).toBe(200);
  });

  it("through Razorpay tells the client once when two presses come at the same time", async () => {
    const linked = await raised();
    const linkId =
      (await env.DB.prepare("SELECT razorpay_link_id FROM custom_orders WHERE id = ?1")
        .bind(linked.id)
        .first<string>("razorpay_link_id")) ?? "";
    await deliverRazorpay(linkPaid({ id: linkId, reference_id: linked.id }), { deps: job.deps });
    const press = () => job.opsPost(`/api/custom-orders/${linked.id}/refund`, { reason: "not_ordered" });
    const answers = await Promise.all([press(), press()]);
    expect(answers.map((each) => each.status)).toContain(200);
    expect(payments.made.refunds).toHaveLength(1);
    expect(await queued("custom_order_refunded")).toEqual([linked.id]);
  });

  it("never goes through Razorpay for an order paid by hand, nor by hand for one paid through Razorpay", async () => {
    const byHand = await raised();
    await pay(byHand.id);
    const viaRazorpay = await job.opsPost(`/api/custom-orders/${byHand.id}/refund`, { reason: "not_ordered" });
    expect(await codeOf(viaRazorpay)).toMatchObject({ code: "refund_not_due" });
    expect(payments.made.refunds).toEqual([]);

    const linked = await raised();
    const linkId =
      (await env.DB.prepare("SELECT razorpay_link_id FROM custom_orders WHERE id = ?1")
        .bind(linked.id)
        .first<string>("razorpay_link_id")) ?? "";
    await deliverRazorpay(linkPaid({ id: linkId, reference_id: linked.id }), { deps: job.deps });
    expect(await codeOf(await refundByHand(linked.id))).toMatchObject({ code: "refund_not_due" });
    // Through Razorpay, the client is told as well.
    expect((await job.opsPost(`/api/custom-orders/${linked.id}/refund`, { reason: "not_ordered" })).status).toBe(200);
    expect(await queued("custom_order_refunded")).toEqual([linked.id]);
    expect(await composeCustomOrderRefunded(env.DB, linked.id, PERSON)).toMatchObject({
      params: expect.arrayContaining(["UPI"]) as string[],
    });
  });

  it("by hand is refused under a reference used already, and for a free order", async () => {
    const first = await raised();
    await pay(first.id);
    await refundByHand(first.id);
    const second = await raised();
    await pay(second.id, { reference: "hdfc000999" });
    expect(await codeOf(await refundByHand(second.id))).toMatchObject({ code: "reference_used" });
    await fitPaid();
    const free = await raised(0);
    expect(await codeOf(await refundByHand(free.id))).toMatchObject({ code: "refund_not_due" });
    expect(
      await codeOf(await job.opsPost(`/api/custom-orders/${free.id}/refund`, { reason: "not_ordered" })),
    ).toMatchObject({ code: "refund_not_due" });
  });
});

/** Razorpay's word that the order's link was paid, by UPI. */
function linkPaid(link: { id: string; reference_id: string }) {
  return {
    entity: "event",
    event: "payment_link.paid",
    contains: ["payment_link", "order", "payment"],
    payload: {
      payment_link: { entity: { ...link, status: "paid", amount: 4_500_000, amount_paid: 4_500_000 } },
      payment: {
        entity: {
          id: "pay_custom_1",
          entity: "payment",
          amount: 4_500_000,
          currency: "INR",
          status: "captured",
          order_id: "order_custom_1",
          method: "upi",
          contact: "+919810000001",
          notes: [],
          created_at: 1790067435,
        },
      },
    },
  };
}

describe("a paid custom order's tasks", () => {
  /** A paid order for a client in Gurgaon, and logins that may and may not see them. */
  async function seenByRoles() {
    const { id, number } = await raised();
    expect((await pay(id)).status).toBe(200);
    await servedPincode("122018", "Gurgaon");
    const STOCK = "stock.gurgaon@maneman.test";
    const BOTH = "ops.gurgaon@maneman.test";
    const ELSEWHERE = "head@maneman.test";
    await listStaff(STOCK, ["supply_chain:act:city:Gurgaon", "dispatch:view:city:Gurgaon"]);
    await listStaff(BOTH, [
      "supply_chain:act:city:Gurgaon",
      "dispatch:view:city:Gurgaon",
      "clients_care:view:city:Gurgaon",
    ]);
    await listStaff(ELSEWHERE, [
      "supply_chain:view:national",
      "dispatch:view:national",
      "clients_care:view:city:Mumbai",
    ]);
    await enforce();
    const client = await env.DB.prepare("SELECT name, mobile_e164 AS mobile FROM people WHERE id = ?1")
      .bind(PERSON)
      .first<{ name: string; mobile: string }>();
    const readBy = async (email: string, path: string) => {
      const answer = await request(opsAs(person(email)), path);
      expect(answer.status).toBe(200);
      return answer.text();
    };
    const expectKept = (said: string) => {
      for (const theirs of [PERSON, client?.name, client?.mobile]) expect(said).not.toContain(theirs);
    };
    return { id, STOCK, BOTH, ELSEWHERE, named: { id: PERSON, name: client?.name }, number, readBy, expectKept };
  }

  const tasksOn = (said: string, group: string) =>
    (JSON.parse(said) as { groups: { group: string; tasks: unknown[] }[] }).groups.find((each) => each.group === group)
      ?.tasks ?? [];

  it("names its client on the board only to who may see them, and goes by its number for the rest", async () => {
    const { id, STOCK, BOTH, ELSEWHERE, named, number, readBy, expectKept } = await seenByRoles();
    const boardOf = (said: string) => tasksOn(said, "custom_order_to_send");

    expect(boardOf(await readBy(BOTH, "/api/tasks"))).toMatchObject([{ id, person: named, facts: { order: number } }]);
    for (const email of [STOCK, ELSEWHERE]) {
      const said = await readBy(email, "/api/tasks");
      expect(boardOf(said)).toMatchObject([{ id, person: null, facts: { order: number } }]);
      expectKept(said);
    }
    // Asked for by the client's ID, it is not said to be theirs.
    expect(boardOf(await readBy(BOTH, `/api/tasks?person=${PERSON}`))).toHaveLength(1);
    expect(boardOf(await readBy(STOCK, `/api/tasks?person=${PERSON}`))).toEqual([]);
  });

  it("names the client of its piece to fit on the board only to who may see them", async () => {
    const { id, STOCK, BOTH, ELSEWHERE, named, number, readBy, expectKept } = await seenByRoles();
    // A client with a fit still to come has no piece to book.
    await env.DB.prepare("UPDATE appointments SET status = 'completed' WHERE id = ?1").bind(JOB).run();
    const serial = nextSerial();
    const made =
      (await env.DB.prepare("SELECT consumable_code FROM po_lines WHERE custom_order_id = ?1")
        .bind(id)
        .first<string>("consumable_code")) ?? "";
    const unit = { code: `MM-TST-${String(serial).padStart(7, "0")}-K`, serial, consumable_code: made };
    const held = { state: "held", place: "central", custom_order_id: id, labelled_at: AT, moved_at: AT };
    await writeRow("stock_units", { id: crypto.randomUUID(), ...unit, ...held }, {});
    const toFit = (said: string) => tasksOn(said, "custom_piece_to_fit");

    const facts = { order: number, piece_code: unit.code };
    expect(toFit(await readBy(BOTH, "/api/tasks"))).toMatchObject([{ id, person: named, facts }]);
    for (const email of [STOCK, ELSEWHERE]) {
      const said = await readBy(email, "/api/tasks");
      expect(toFit(said)).toMatchObject([{ id, person: null, facts }]);
      expectKept(said);
    }
  });

  it("names its client in Done only to who may see them, by its exit or an older span", async () => {
    const { id, STOCK, BOTH, ELSEWHERE, named, number, readBy, expectKept } = await seenByRoles();
    const { tasks } = await outstandingTasks(env.DB, NOW, TASK_SLA_HOURS, { person: PERSON });
    const sent = tasks.filter((task) => task.id === id);
    await exitStatement(env.DB, sent, { how: "other", by: null, at: NOW }).run();
    await env.DB.prepare(
      `INSERT INTO task_spans (id, task_group, subject_id, episode, city, person_id, opened_at, closed_at)
       VALUES ('s-1', 'custom_piece_to_fit', ?1, '', 'Gurgaon', ?2, ?3, ?3)`,
    )
      .bind(id, PERSON, NOW.toISOString())
      .run();
    const day = indiaDate(NOW);
    const done = (group: string) => `/api/tasks/done?from=${day}&to=${day}&group=${group}`;
    const doneOf = (said: string) => (JSON.parse(said) as { tasks: unknown[] }).tasks;

    const exit = done("custom_order_to_send");
    expect(doneOf(await readBy(BOTH, exit))).toMatchObject([{ person: named, facts: { order: number } }]);
    for (const email of [STOCK, ELSEWHERE]) {
      const said = await readBy(email, exit);
      expect(doneOf(said)).toMatchObject([{ person: null, erased: false, facts: { order: number } }]);
      expectKept(said);
    }
    const span = await readBy(STOCK, done("custom_piece_to_fit"));
    expect(doneOf(span)).toMatchObject([{ person: null, erased: false }]);
    expectKept(span);
  });
});

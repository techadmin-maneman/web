// A payment refunded by ops, with why (src/routes/ops/payment-refunds.ts): what is left of it, asked of Razorpay once
// and audited. Every name, number and amount is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { refundAtOnce } from "../../../src/domain/money/cancel-refunds.ts";
import { recordRefund } from "../../../src/domain/money/payments.ts";
import { claimRefund, endRefundAsk, refundsSoFarOf } from "../../../src/domain/money/refund-asks.ts";
import { settleNoShowRefund } from "../../../src/domain/no-shows/after-a-ruling.ts";
import { createLogger } from "../../../src/log.ts";
import { createStubPayments, type StubPayments } from "../../../src/providers/payments/stub.ts";
import { PaymentUnanswered } from "../../../src/providers/provider-error.ts";
import { aHold, anAdvance, aTechnician, aVisit } from "../fixtures/index.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";

const PERSON = "11111111-1111-4111-8111-111111111111";
const PAYMENT = "55555555-5555-4555-8555-000000000001";

let payments: StubPayments;

/** The key a console drawer makes once, when it opens, for the part refunds asked from it. */
const DRAWER = "77777777-7777-4777-8777-000000000001";

const OTHER = "77777777-7777-4777-8777-000000000002";

const seenNow = async (id = PAYMENT) => (await refundsSoFarOf(env.DB, PERSON)).get(id);

const send = (body: object, id = PAYMENT) =>
  request(appFor("local", fakeDependencies({ payments }), {}, "ops"), `/api/payments/${id}/refund`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "https://maneman.test" },
    body: JSON.stringify(body),
  });

/** Asked from a drawer opened just before. */
const refund = async (reason = "Paid twice for the same fit", part?: { amount: number; key?: string }) =>
  send({ reason, seen: await seenNow(), ...(part ?? { key: crypto.randomUUID() }) });

/** Every refund asked for so far, asked this many minutes earlier than it was. */
const askedEarlier = async (minutes: number) =>
  env.DB.prepare("UPDATE refund_asks SET asked_at = ?1")
    .bind(new Date(NOW.getTime() - minutes * 60_000).toISOString())
    .run();

const codeOf = async (answer: Response) =>
  answer.status === 200 ? "sent" : (await answer.json<{ error: { code: string } }>()).error.code;

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  payments = createStubPayments();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO people (id, created_at, mobile_e164, name) VALUES (?1, ?2, '+919810000001', 'Bharat Singh')",
    ).bind(PERSON, NOW.toISOString()),
    env.DB.prepare(
      `INSERT INTO payments (id, person_id, razorpay_payment_id, amount, currency, status, refunded_amount,
         captured_at, created_at, updated_at)
       VALUES (?1, ?2, 'pay_twice', 3_200_000, 'INR', 'partially_refunded', 200_000, ?3, ?3, ?3)`,
    ).bind(PAYMENT, PERSON, NOW.toISOString()),
  ]);
});

describe("POST /api/payments/{id}/refund", () => {
  it("asks back what is left of the payment, once, and audits why", async () => {
    const answer = await refund();
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ amount: 3_000_000 });
    expect(payments.made.refunds).toEqual([{ paymentId: "pay_twice", amount: 3_000_000 }]);

    const audit = await env.DB.prepare(
      "SELECT subject_id, detail FROM audit_log WHERE action = 'payment.refund'",
    ).first<{
      subject_id: string;
      detail: string;
    }>();
    expect(audit?.subject_id).toBe(PERSON);
    expect(JSON.parse(audit?.detail ?? "{}")).toEqual({
      payment: PAYMENT,
      amount: 3_000_000,
      reason: "Paid twice for the same fit",
    });
  });

  it("says a second press before Razorpay's webhook is refunded already, and audits the refund once", async () => {
    expect((await refund()).status).toBe(200);
    // Razorpay answers the payment's receipt with the refund it made: nothing more goes back.
    const again = await refund();
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ error: { code: "refund_not_due" } });
    expect(payments.made.refunds).toHaveLength(1);
    const audited = await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'payment.refund'").first<{
      n: number;
    }>();
    expect(audited?.n).toBe(1);
  });

  it("keeps who asked and why when Razorpay gives no answer, as it may have made the refund", async () => {
    const asked = { amount: 500_000, key: DRAWER };
    payments.refund = () => Promise.reject(new PaymentUnanswered("refund", new Error("The operation timed out.")));
    expect((await refund("The technician came late", asked)).status).toBe(503);
    const kept = await env.DB.prepare(
      "SELECT action, subject_id, detail FROM audit_log WHERE action LIKE 'payment.%'",
    ).all<{ detail: string }>();
    expect(kept.results.map((row) => ({ ...row, detail: JSON.parse(row.detail) as unknown }))).toEqual([
      {
        ...{ action: "payment.refund_unanswered", subject_id: PERSON },
        detail: { payment: PAYMENT, amount: 500_000, reason: "The technician came late" },
      },
    ]);
  });

  it("keeps no such entry of a refund Razorpay refuses", async () => {
    payments.refund = () => Promise.reject(new Error("The payment is too old to refund."));
    expect((await refund()).status).toBe(503);
    expect(await env.DB.prepare("SELECT action FROM audit_log WHERE action LIKE 'payment.%'").first()).toBeNull();
  });

  it("marks the alert of a refund with no answer as one to check, and not one Razorpay refused", async () => {
    const board = appFor("local", fakeDependencies(), {}, "ops");
    const listed = async () =>
      (await (await request(board, "/api/alerts")).json<{ alerts: { id: string; unanswered: boolean }[] }>()).alerts;
    payments.refund = () => Promise.reject(new Error("The payment is too old to refund."));
    expect((await refund()).status).toBe(503);
    expect(await listed()).toMatchObject([{ kind: "payment_refund", unanswered: false }]);

    payments.refund = () => Promise.reject(new PaymentUnanswered("refund", new Error("The operation timed out.")));
    expect((await refund()).status).toBe(503);
    const alerts = await listed();
    expect(alerts.map(({ unanswered }) => unanswered).sort()).toEqual([false, true]);
    const alert = alerts.find(({ unanswered }) => unanswered);

    await request(board, `/api/alerts/${alert?.id ?? ""}/resolve`, {
      method: "POST",
      headers: { Origin: "https://maneman.test" },
    });
    expect(
      await env.DB.prepare("SELECT detail FROM audit_log WHERE action = 'alert.resolve'").first<string>("detail"),
    ).toBe(JSON.stringify({ kind: "payment_refund", unanswered: true }));
  });

  const openAlerts = async () =>
    (
      await env.DB.prepare(
        "SELECT message, unanswered, count FROM alerts WHERE resolved_at IS NULL ORDER BY unanswered DESC, message DESC",
      ).all<{ message: string; unanswered: number; count: number }>()
    ).results;

  const silent = () => Promise.reject(new PaymentUnanswered("refund", new Error("The operation timed out.")));
  const refusing = () => Promise.reject(new Error("The payment has been fully refunded already."));

  // Rs. 5,000 may have gone, and be why the next is refused.
  it("says to check a refund refused while another of the payment has no answer, and the other still", async () => {
    payments.refund = silent;
    expect((await refund("Goodwill", { amount: 500_000, key: DRAWER })).status).toBe(503);
    await askedEarlier(2);
    payments.refund = refusing;
    expect((await refund("Goodwill", { amount: 300_000, key: OTHER })).status).toBe(503);
    const [first, second, ...others] = await openAlerts();
    expect(first).toMatchObject({ unanswered: 1, message: expect.stringContaining("Rs. 5,000") as string });
    expect(second).toMatchObject({ unanswered: 1, message: expect.stringContaining("Rs. 3,000") as string });
    expect(others).toEqual([]);
  });

  it("lets the payment go, and doubts no later refusal, once Razorpay tells of a refund it gave no answer to", async () => {
    payments.refund = silent;
    expect((await refund("Goodwill", { amount: 500_000, key: DRAWER })).status).toBe(503);
    const seconds = NOW.getTime() / 1000;
    const made = { id: "rfnd_late", payment_id: "pay_twice", amount: 500_000, status: "created", created_at: seconds };
    expect(await recordRefund(env.DB, { ...made, receipt: `pp-${DRAWER}` }, NOW)).toBe(true);
    await env.DB.prepare("UPDATE alerts SET resolved_at = ?1").bind(NOW.toISOString()).run();
    payments.refund = refusing;
    expect(await codeOf(await refund("Goodwill", { amount: 300_000, key: OTHER }))).toBe("unavailable");
    expect(await openAlerts()).toMatchObject([{ unanswered: 0 }]);
  });

  // Razorpay may refuse a payment already refunded before it reads the receipt.
  it.each([
    ["the same drawer", DRAWER],
    ["a drawer opened since", OTHER],
  ])("takes a refusal of the whole from %s, after no answer, as no answer", async (_, key) => {
    const seen = await seenNow();
    payments.refund = silent;
    expect(await codeOf(await send({ reason: "Paid twice", key: DRAWER, seen }))).toBe("unavailable");
    await askedEarlier(2);
    payments.refund = refusing;
    const now = key === DRAWER ? seen : await seenNow();
    expect(await codeOf(await send({ reason: "Paid twice", key, seen: now }))).toBe("unavailable");
    expect(await openAlerts()).toMatchObject([{ unanswered: 1, count: 2 }]);
  });

  it.each([
    ["a cancelled fit's advance", `payment_refund:${PAYMENT}:p-${PAYMENT}`],
    ["an add-on taken off", `add_on_refund:p-${PAYMENT}`],
  ])("takes a refusal of the whole as no answer where the refund of %s had none", async (_, key) => {
    await fakeDependencies().alertOnce({ key, message: "Rs. 30,000 may have gone back.", unanswered: true });
    payments.refund = refusing;
    expect(await codeOf(await refund())).toBe("unavailable");
    expect((await openAlerts()).map(({ unanswered }) => unanswered)).not.toContain(0);
  });

  // The first call made it and its answer was lost; the second is told the receipt is used.
  it("holds the payment, and keeps who asked, where a refund was made by a call with no answer", async () => {
    const working = payments;
    let calls = 0;
    payments = {
      ...working,
      refund: async (id, asked) => {
        calls += 1;
        if (calls > 1) return { id: null };
        await working.refund(id, asked);
        return silent();
      },
    };
    expect(await codeOf(await refund("Goodwill", { amount: 500_000, key: DRAWER }))).toBe("refund_not_due");
    payments = working;
    expect(await codeOf(await refund("Goodwill", { amount: 400_000, key: OTHER }))).toBe("refund_not_due");
    expect(payments.made.refunds).toEqual([{ paymentId: "pay_twice", amount: 500_000 }]);
    const kept = await env.DB.prepare("SELECT action FROM audit_log WHERE action LIKE 'payment.%'").all();
    expect(kept.results).toEqual([{ action: "payment.refund_unanswered" }]);
  });

  it("refuses a payment whose refund is on its way, and one we do not have", async () => {
    await env.DB.prepare(
      `INSERT INTO refunds (id, payment_id, razorpay_refund_id, amount, status, created_at, updated_at)
       VALUES ('r1', ?1, 'rfnd_1', 3_000_000, 'created', ?2, ?2)`,
    )
      .bind(PAYMENT, NOW.toISOString())
      .run();
    const owed = await refund();
    expect(owed.status).toBe(409);
    expect(await owed.json()).toMatchObject({ error: { code: "refund_not_due" } });

    await env.DB.prepare("DELETE FROM refunds").run();
    await env.DB.prepare("DELETE FROM payments").run();
    expect((await refund()).status).toBe(404);
    expect(payments.made.refunds).toEqual([]);
  });

  // A refund asked is on its way from the moment Razorpay takes it, not only once its webhook lands.
  it("records the refund it asked as on its way at once", async () => {
    expect((await refund()).status).toBe(200);
    const asked = await env.DB.prepare("SELECT payment_id, amount, status FROM refunds").all();
    expect(asked.results).toEqual([{ payment_id: PAYMENT, amount: 3_000_000, status: "created" }]);
  });

  // A late cancel keeps its late fee and owes the client the rest: until that refund is asked of Razorpay, only the fee
  // is left to give back here.
  it("leaves only what a cancel kept while the cancel's own refund is still owed", async () => {
    await aVisit({ id: "visit-1", person_id: PERSON, type: "first_fit", status: "cancelled" });
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO visit_changes (id, appointment_id, person_id, kind, notice, was_start, refund_amount, kept_amount,
           payment_id, created_at)
         VALUES ('change-1', 'visit-1', ?1, 'cancelled', 'late', ?2, 2_600_000, 400_000, ?3, ?2)`,
      ).bind(PERSON, NOW.toISOString(), PAYMENT),
    ]);
    const answer = await refund();
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ amount: 400_000 });
    expect(payments.made.refunds).toEqual([{ paymentId: "pay_twice", amount: 400_000 }]);
  });

  // A no-show ruling owes the client part of the visit's payment back: until that refund is asked of Razorpay, it is
  // not what is left here either.
  it("leaves out a no-show ruling's refund still owed", async () => {
    await aVisit({ id: "visit-2", person_id: PERSON, status: "terminated" });
    await env.DB.batch([
      env.DB.prepare("UPDATE payments SET appointment_id = 'visit-2' WHERE id = ?1").bind(PAYMENT),
      env.DB.prepare(
        `INSERT INTO no_show_refunds (id, appointment_id, why, amount, created_at)
         VALUES ('nsr-1', 'visit-2', 'waived', 2_900_000, ?1)`,
      ).bind(NOW.toISOString()),
    ]);
    const answer = await refund();
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ amount: 100_000 });
  });

  // The ruling's refund comes from the visit's own payment, so a late fee paid for the same visit is all still left.
  it("leaves a late fee of the visit whole while its no-show ruling's refund is owed", async () => {
    await aVisit({ id: "visit-3", person_id: PERSON, status: "terminated" });
    await env.DB.batch([
      env.DB.prepare("UPDATE payments SET appointment_id = 'visit-3', kind = 'late_fee' WHERE id = ?1").bind(PAYMENT),
      env.DB.prepare(
        `INSERT INTO no_show_refunds (id, appointment_id, why, amount, created_at)
         VALUES ('nsr-2', 'visit-3', 'waived', 2_900_000, ?1)`,
      ).bind(NOW.toISOString()),
    ]);
    const answer = await refund();
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ amount: 3_000_000 });
  });

  // A goodwill or part refund: Finance give back an amount up to what is left, and the rest stays refundable.
  it("refunds part of a payment, then the rest, each under a receipt of its own", async () => {
    const part = await refund("Visit cut short", { amount: 500_000, key: DRAWER });
    expect(part.status).toBe(200);
    expect(await part.json()).toEqual({ amount: 500_000 });
    const rest = await refund("The rest, as agreed");
    expect(rest.status).toBe(200);
    expect(await rest.json()).toEqual({ amount: 2_500_000 });
    expect(payments.made.refunds).toEqual([
      { paymentId: "pay_twice", amount: 500_000 },
      { paymentId: "pay_twice", amount: 2_500_000 },
    ]);
  });

  it("gives an advance back only in full", async () => {
    await env.DB.prepare("UPDATE payments SET kind = 'advance' WHERE id = ?1").bind(PAYMENT).run();
    const part = await refund("Changed their mind", { amount: 500_000, key: DRAWER });
    expect(part.status).toBe(400);
    expect(payments.made.refunds).toEqual([]);
    expect(await (await refund("Changed their mind")).json()).toEqual({ amount: 3_000_000 });
    expect(payments.made.refunds).toEqual([{ paymentId: "pay_twice", amount: 3_000_000 }]);
  });

  // A fit booked net of the advance is at Checkout: refunding it now would book that fit short by the advance.
  it("waits to give an advance back while a fit is being booked net of it, and gives it once that hold lets go", async () => {
    const { advance, payment } = await anAdvance({ person_id: PERSON });
    const technician = await aTechnician();
    await aHold({
      person_id: PERSON,
      technician_id: technician.id ?? "",
      type: "first_fit",
      razorpay_order_id: "order_net",
      advance_link_id: advance.id ?? null,
    });
    const refundAdvance = async () =>
      send({ reason: "Changed their mind", key: DRAWER, seen: await seenNow(payment.id ?? "") }, payment.id ?? "");
    const held = await refundAdvance();
    expect(held.status).toBe(409);
    expect(await held.json()).toMatchObject({ error: { code: "payment_held" } });
    expect(payments.made.refunds).toEqual([]);

    await env.DB.prepare("UPDATE slot_holds SET state = 'released'").run();
    expect(await (await refundAdvance()).json()).toEqual({ amount: advance.amount });
    expect(payments.made.refunds).toEqual([{ paymentId: advance.razorpay_payment_id, amount: advance.amount }]);
  });

  // The answer to a part refund was lost and Finance press again from the same drawer: its key keeps the receipt, so
  // Razorpay makes it once.
  it("makes a part refund pressed again from the same drawer once", async () => {
    const asked = { reason: "Visit cut short", amount: 500_000, key: DRAWER, seen: await seenNow() };
    expect((await send(asked)).status).toBe(200);
    const again = await send(asked);
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ error: { code: "refund_not_due" } });
    expect(payments.made.refunds).toEqual([{ paymentId: "pay_twice", amount: 500_000 }]);
  });

  it("refuses an amount above what is left, one of nothing, and a part with no drawer's key", async () => {
    const tooMuch = await refund("Goodwill", { amount: 3_000_001, key: DRAWER });
    expect(tooMuch.status).toBe(400);
    expect(await tooMuch.json()).toMatchObject({ error: { code: "invalid_request", fields: ["amount"] } });
    expect((await refund("Goodwill", { amount: 0, key: DRAWER })).status).toBe(400);
    const keyless = await refund("Goodwill", { amount: 500_000 });
    expect(keyless.status).toBe(400);
    expect(await keyless.json()).toMatchObject({ error: { code: "invalid_request", fields: ["key"] } });
    expect(payments.made.refunds).toEqual([]);
  });

  // Two people hold the same task: each drawer opened on Rs. 2,000 gone back.
  it("refuses a part from a drawer opened before another was sent", async () => {
    const seen = await seenNow();
    const part = (key: string, amount: number) => send({ reason: "Goodwill", amount, key, seen });
    expect(await codeOf(await part(DRAWER, 500_000))).toBe("sent");
    expect(await codeOf(await part(OTHER, 400_000))).toBe("terms_changed");
    // Pressed again, the first drawer's own is not a change.
    expect(await codeOf(await part(DRAWER, 500_000))).toBe("refund_not_due");
    expect(payments.made.refunds).toEqual([{ paymentId: "pay_twice", amount: 500_000 }]);
  });

  it("makes one of two sent at the same moment", async () => {
    const seen = await seenNow();
    const answers = await Promise.all(
      [DRAWER, OTHER].map((key) => send({ reason: "Goodwill", amount: 500_000, key, seen }).then(codeOf)),
    );
    // The other is told so as the lists then stand: the first still with Razorpay, or written down.
    const told = answers.filter((answer) => answer !== "sent");
    expect(told).toHaveLength(1);
    expect(["refund_not_due", "terms_changed"]).toContain(told[0]);
    expect(payments.made.refunds).toHaveLength(1);
  });

  // The sum in the lists changes only once Razorpay has answered.
  it("tells a drawer opened before another's refund what the lists show, while it is asked and once it is made", async () => {
    const seen = await seenNow();
    const part = (key: string) => send({ reason: "Goodwill", amount: 500_000, key, seen }).then(codeOf);
    const working = payments;
    let whileAsked = "";
    payments = {
      ...working,
      refund: async (id, asked) => {
        whileAsked = await part(OTHER);
        return working.refund(id, asked);
      },
    };
    expect(await part(DRAWER)).toBe("sent");
    expect(whileAsked).toBe("refund_not_due");
    expect(await part(OTHER)).toBe("terms_changed");
    expect(payments.made.refunds).toHaveLength(1);
  });

  it("sends one again after one Razorpay never answered, two minutes on, only from a drawer opened since", async () => {
    const seen = await seenNow();
    const working = payments;
    payments = { ...working, refund: silent };
    expect(await codeOf(await send({ reason: "Goodwill", amount: 500_000, key: DRAWER, seen }))).toBe("unavailable");
    payments = working;
    await askedEarlier(2);
    expect(await codeOf(await send({ reason: "Goodwill", amount: 500_000, key: OTHER, seen }))).toBe("refund_not_due");
    expect(payments.made.refunds).toEqual([]);
    expect(await codeOf(await refund("Goodwill", { amount: 500_000, key: crypto.randomUUID() }))).toBe("sent");
  });

  // Nothing went back and nothing is on its way, so nothing has changed for the other person.
  it("sends one from a drawer opened before another's that Razorpay refused, and from one opened while it was asked", async () => {
    const seen = await seenNow();
    const working = payments;
    let since = seen;
    payments = {
      ...working,
      refund: async () => {
        since = await seenNow();
        throw new Error("The payment is too old to refund.");
      },
    };
    expect(await codeOf(await send({ reason: "Goodwill", amount: 500_000, key: DRAWER, seen }))).toBe("unavailable");
    payments = working;
    expect(since).toEqual({ given_back: 200_000, sent: 200_000, failed: 0, asked: 1 });
    expect(await codeOf(await send({ reason: "Goodwill", amount: 500_000, key: OTHER, seen }))).toBe("sent");
    // The one opened meanwhile saw the refused ask, and not the one made since.
    const last = { reason: "Goodwill", amount: 500_000, key: crypto.randomUUID(), seen: since };
    expect(await codeOf(await send(last))).toBe("terms_changed");
    expect(payments.made.refunds).toHaveLength(1);
  });

  // The refused ask is past; the one after it may have been made, and the sum does not say so.
  it("sends none from a drawer opened before one refused and then one never answered", async () => {
    const seen = await seenNow();
    const working = payments;
    payments = { ...working, refund: refusing };
    expect(await codeOf(await send({ reason: "Goodwill", amount: 500_000, key: DRAWER, seen }))).toBe("unavailable");
    const opened = await seenNow();
    payments = { ...working, refund: silent };
    expect(await codeOf(await refund("Goodwill", { amount: 400_000, key: OTHER }))).toBe("unavailable");
    payments = working;
    await askedEarlier(2);
    for (const each of [seen, opened]) {
      const asked = { reason: "Goodwill", amount: 300_000, key: crypto.randomUUID(), seen: each };
      expect(await codeOf(await send(asked))).toBe("refund_not_due");
    }
    expect(payments.made.refunds).toEqual([]);
  });

  // The refused ask was seen; pressed again since, it may have been made, and the sum does not say so.
  it("sends none from a drawer opened before one refused was asked for again and never answered", async () => {
    const seen = await seenNow();
    const working = payments;
    const first = () => send({ reason: "Goodwill", amount: 500_000, key: DRAWER, seen }).then(codeOf);
    payments = { ...working, refund: refusing };
    expect(await first()).toBe("unavailable");
    const opened = await seenNow();
    payments = { ...working, refund: silent };
    expect(await first()).toBe("unavailable");
    payments = working;
    await askedEarlier(2);
    const asked = { reason: "Goodwill", amount: 400_000, key: OTHER, seen: opened };
    expect(await codeOf(await send(asked))).toBe("refund_not_due");
    expect(payments.made.refunds).toEqual([]);
  });

  const VISIT = "visit-owed";
  const OWED = { appointmentId: VISIT, personId: PERSON, amount: 500_000 };

  const refusingDeps = () => fakeDependencies({ payments: { ...payments, refund: refusing } });

  /** Owed by a cancel or a ruling, and kept; what it gives has Razorpay refuse it. */
  const owedBy = {
    cancel: async () => {
      await env.DB.prepare(
        `INSERT INTO visit_changes (id, appointment_id, person_id, kind, notice, was_start, refund_amount, kept_amount,
           payment_id, created_at)
         VALUES ('change-owed', ?1, ?2, 'cancelled', 'late', ?3, 500_000, 0, ?4, ?3)`,
      )
        .bind(VISIT, PERSON, NOW.toISOString(), PAYMENT)
        .run();
      const owed = { ...OWED, changeId: "change-owed", cancelledBy: "ops" as const, paymentId: PAYMENT };
      return (deps = refusingDeps()) => refundAtOnce({ db: env.DB, deps, owed, now: NOW, log: createLogger() });
    },
    ruling: async () => {
      await env.DB.batch([
        env.DB.prepare("UPDATE payments SET appointment_id = ?2 WHERE id = ?1").bind(PAYMENT, VISIT),
        env.DB.prepare(
          `INSERT INTO no_show_refunds (id, appointment_id, why, amount, created_at)
           VALUES ('nsr-owed', ?1, 'waived', 500_000, ?2)`,
        ).bind(VISIT, NOW.toISOString()),
      ]);
      const owed = { ...OWED, id: "nsr-owed", why: "waived" as const, askedAt: null };
      return (deps = refusingDeps()) => settleNoShowRefund(env.DB, deps, owed, NOW);
    },
  };

  /** Written down as Razorpay's webhook would, whoever asked for it. */
  const heardOf = (amount: number) =>
    env.DB.prepare(
      `INSERT INTO refunds (id, payment_id, razorpay_refund_id, amount, status, created_at, updated_at)
       VALUES ('rf-heard', ?1, 'rfnd_heard', ?2, 'created', ?3, ?3)`,
    )
      .bind(PAYMENT, amount, NOW.toISOString())
      .run();

  // What was owed drops out of the sum as Razorpay refuses it, and the refund made since brings the sum back.
  it.each([
    { owes: "cancel", made: "the console" },
    { owes: "ruling", made: "the console" },
    { owes: "cancel", made: "Razorpay's dashboard" },
  ] as const)(
    "refuses a drawer opened before a $owes's refund was refused and one of the same sum made from $made",
    async (one) => {
      await aVisit({ id: VISIT, person_id: PERSON, status: one.owes === "cancel" ? "cancelled" : "terminated" });
      const refuseIt = await owedBy[one.owes]();
      const seen = await seenNow();
      expect(seen?.given_back).toBe(700_000);
      await refuseIt();
      expect((await seenNow())?.given_back).toBe(200_000);
      if (one.made === "the console") {
        expect(await codeOf(await refund("Goodwill", { amount: 500_000, key: DRAWER }))).toBe("sent");
      } else await heardOf(500_000);
      const before = payments.made.refunds.length;
      expect((await seenNow())?.given_back).toBe(700_000);
      const older = { reason: "Goodwill", amount: 500_000, key: OTHER, seen };
      expect(await codeOf(await send(older))).toBe("refund_not_due");
      expect(payments.made.refunds).toHaveLength(before);
    },
  );

  // What was owed is now sent, so the sum given back reads the same before and after.
  it.each(["cancel", "ruling"] as const)(
    "refuses a drawer opened before a %s's own refund was made, and sends from one opened since",
    async (owes) => {
      await aVisit({ id: VISIT, person_id: PERSON, status: owes === "cancel" ? "cancelled" : "terminated" });
      const sendIt = await owedBy[owes]();
      const seen = await seenNow();
      expect(await sendIt(fakeDependencies({ payments }))).toBe(true);
      expect((await seenNow())?.given_back).toBe(seen?.given_back);
      const asked = { reason: "Goodwill", amount: 500_000, key: OTHER };
      expect(await codeOf(await send({ ...asked, seen }))).toBe("refund_not_due");
      expect(await codeOf(await send({ ...asked, key: DRAWER, seen: await seenNow() }))).toBe("sent");
      expect(payments.made.refunds).toHaveLength(2);
    },
  );

  // The first took the receipt of all that is left, while the cancel's part was still owed.
  it("sends all that is left again, under another receipt, once a cancel's own refund is refused", async () => {
    await aVisit({ id: VISIT, person_id: PERSON, status: "cancelled" });
    const refuseIt = await owedBy.cancel();
    const receipts: (string | undefined)[] = [];
    const working = payments;
    payments = {
      ...working,
      refund: (id, asked) => {
        receipts.push(asked.receipt);
        return working.refund(id, asked);
      },
    };
    expect(await codeOf(await refund())).toBe("sent");
    await refuseIt();
    expect(await codeOf(await refund())).toBe("sent");
    expect(receipts).toEqual([`p-${PAYMENT}`, `p1-${PAYMENT}`]);
    expect(payments.made.refunds.map(({ amount }) => amount)).toEqual([2_500_000, 500_000]);
  });

  // Rs. 2,000 fails and Rs. 1,000 that had failed is processed, as another drawer sends Rs. 1,000: the sums and the
  // failures all read as they did.
  it("refuses a drawer opened before another's refund was made, though a failure and one processed hide it", async () => {
    const heard = (id: string, amount: number, status: string) =>
      env.DB.prepare(
        `INSERT INTO refunds (id, payment_id, razorpay_refund_id, amount, status, created_at, updated_at)
         VALUES (?1, ?2, ?1, ?3, ?4, ?5, ?5)
         ON CONFLICT (razorpay_refund_id) DO UPDATE SET status = excluded.status`,
      )
        .bind(id, PAYMENT, amount, status, NOW.toISOString())
        .run();
    await heard("rfnd_failed", 100_000, "failed");
    await heard("rfnd_sent", 200_000, "created");
    const seen = await seenNow();
    expect(await codeOf(await refund("Goodwill", { amount: 100_000, key: DRAWER }))).toBe("sent");
    await heard("rfnd_sent", 200_000, "failed");
    await heard("rfnd_failed", 100_000, "created");
    expect(await seenNow()).toEqual({ ...seen, asked: 1 });
    expect(await codeOf(await send({ reason: "Goodwill", amount: 50_000, key: OTHER, seen }))).toBe("refund_not_due");
    expect(payments.made.refunds).toHaveLength(1);
  });

  it("tells a drawer its own refund went, its answer lost, though another's was refused before it", async () => {
    const seen = await seenNow();
    const working = payments;
    payments = { ...working, refund: refusing };
    expect(await codeOf(await refund("Goodwill", { amount: 400_000, key: OTHER }))).toBe("unavailable");
    payments = { ...working, refund: silent };
    const own = () => send({ reason: "Goodwill", amount: 500_000, key: DRAWER, seen }).then(codeOf);
    expect(await own()).toBe("unavailable");
    await heardOf(500_000);
    expect(await own()).toBe("refund_not_due");
  });

  // A part has its own receipt from each drawer, so Razorpay would make both.
  it("holds the payment two minutes for a part Razorpay may have made with no answer", async () => {
    const working = payments;
    payments = {
      ...working,
      refund: async (id, asked) => {
        if (payments.made.refunds.length === 0) await working.refund(id, asked);
        throw new PaymentUnanswered("refund", new Error("The operation timed out."));
      },
    };
    expect(await codeOf(await refund("Goodwill", { amount: 500_000, key: DRAWER }))).toBe("unavailable");
    payments = working;
    // Nothing the lists show has changed since either drawer opened, the one opened before the first was asked for too:
    // each is told of the refund that may be on its way.
    const seen = await seenNow();
    const again = { reason: "Goodwill", amount: 500_000, key: OTHER, seen };
    expect(await codeOf(await send(again))).toBe("refund_not_due");
    expect(await codeOf(await send({ ...again, seen: { ...seen, asked: 0 } }))).toBe("refund_not_due");
    expect(await codeOf(await send({ ...again, seen: { ...seen, failed: 1 } }))).toBe("terms_changed");
    expect(payments.made.refunds).toEqual([{ paymentId: "pay_twice", amount: 500_000 }]);
  });

  // The whole and a part go under different receipts, so Razorpay would not know the second for the first again.
  it("asks nothing for another sum from a drawer whose first press may have been made", async () => {
    const seen = await seenNow();
    const working = payments;
    const silence = new PaymentUnanswered("refund", new Error("The operation timed out."));
    payments = { ...working, refund: () => Promise.reject(silence) };
    expect(await codeOf(await send({ reason: "Goodwill", key: DRAWER, seen }))).toBe("unavailable");
    payments = working;
    expect(await codeOf(await send({ reason: "Goodwill", amount: 500_000, key: DRAWER, seen }))).toBe("refund_asked");
    expect(payments.made.refunds).toEqual([]);
    // All that is left, named as a sum, is the whole it asked for first: one receipt, one refund.
    const whole = { reason: "Goodwill", amount: 3_000_000, key: DRAWER, seen };
    let receipt = "";
    payments = {
      ...working,
      refund: (id, asked) => {
        receipt = asked.receipt;
        return working.refund(id, asked);
      },
    };
    expect(await codeOf(await send(whole))).toBe("sent");
    expect(receipt).toBe(`p-${PAYMENT}`);
  });

  it("counts a refund sent and failed since the drawer opened as a change", async () => {
    const seen = await seenNow();
    expect(await codeOf(await refund("Goodwill", { amount: 500_000, key: DRAWER }))).toBe("sent");
    await env.DB.prepare("UPDATE refunds SET status = 'failed'").run();
    expect(await codeOf(await send({ reason: "Goodwill", amount: 500_000, key: OTHER, seen }))).toBe("terms_changed");
  });

  // The sum is back where it was and no other drawer asked, so only the count of failures tells.
  it("refuses the drawer whose own refund failed since, as its receipt is used", async () => {
    const asked = { reason: "Goodwill", amount: 500_000, key: DRAWER, seen: await seenNow() };
    expect(await codeOf(await send(asked))).toBe("sent");
    await env.DB.prepare("UPDATE refunds SET status = 'failed'").run();
    expect(await codeOf(await send(asked))).toBe("terms_changed");
  });

  // Razorpay takes a receipt once, a refund it took and failed later included.
  it("sends the whole again, once, after a refund of the whole failed", async () => {
    expect(await codeOf(await refund())).toBe("sent");
    await env.DB.prepare("UPDATE refunds SET status = 'failed'").run();
    const seen = await seenNow();
    const again = (key: string) => send({ reason: "The first one failed", key, seen }).then(codeOf);
    const answers = await Promise.all([DRAWER, OTHER].map(again));
    expect(answers.filter((answer) => answer === "sent")).toHaveLength(1);
    expect(payments.made.refunds).toEqual([
      { paymentId: "pay_twice", amount: 3_000_000 },
      { paymentId: "pay_twice", amount: 3_000_000 },
    ]);
  });

  // One made from Razorpay's dashboard, its webhook landing between the payment's read and the claim.
  it("claims nothing where another sum has gone back than the drawer saw", async () => {
    const seen = { given_back: 100_000, sent: 200_000, failed: 0, asked: 0 };
    const ask = { paymentId: PAYMENT, key: DRAWER, amount: 500_000, receipt: `pp-${DRAWER}`, held: 0 };
    expect(await claimRefund(env.DB, { ...ask, seen }, NOW)).toBeNull();
    const now = { ...seen, given_back: 200_000 };
    expect(await claimRefund(env.DB, { ...ask, seen: now }, NOW)).toEqual({ askedBefore: false });
  });

  // Two people on one task often send the same sum: the first's was refused, the second's was made.
  it("tells a drawer another's refund of the same sum from its own", async () => {
    const seen = await seenNow();
    const working = payments;
    payments = { ...working, refund: () => Promise.reject(new Error("The payment is too old to refund.")) };
    expect(await codeOf(await send({ reason: "Goodwill", amount: 500_000, key: DRAWER, seen }))).toBe("unavailable");
    payments = working;
    expect(await codeOf(await refund("Goodwill", { amount: 500_000, key: OTHER }))).toBe("sent");
    expect(await codeOf(await send({ reason: "Goodwill", amount: 500_000, key: DRAWER, seen }))).toBe("terms_changed");
  });

  // Pressed again while the first press still waits on Razorpay: the first's end is not the second's.
  it("holds the payment for a drawer's later press when its earlier one ends", async () => {
    const seen = { given_back: 200_000, sent: 200_000, failed: 0, asked: 0 };
    const ask = { paymentId: PAYMENT, key: DRAWER, amount: 500_000, receipt: `pp-${DRAWER}`, seen, held: 0 };
    const later = new Date(NOW.getTime() + 5_000);
    expect(await claimRefund(env.DB, ask, NOW)).toEqual({ askedBefore: false });
    // Still being asked, the first may yet be made.
    expect(await claimRefund(env.DB, ask, later)).toEqual({ askedBefore: true });
    await endRefundAsk(env.DB, { key: DRAWER, at: NOW, answer: "refused" }).run();
    const other = { ...ask, key: OTHER, receipt: `pp-${OTHER}`, seen: { ...seen, asked: 2 } };
    expect(await claimRefund(env.DB, other, later)).toBeNull();
    await endRefundAsk(env.DB, { key: DRAWER, at: later, answer: "refused" }).run();
    expect(await claimRefund(env.DB, other, later)).toEqual({ askedBefore: false });
  });

  it("holds the payment while another ask is out, and lets one cut off go after two minutes", async () => {
    const cutOff = (askedAt: Date) =>
      env.DB.prepare(
        `INSERT INTO refund_asks (drawer_key, payment_id, amount, receipt, asked_at, nth)
         VALUES (?1, ?2, 100, 'pp-x', ?3, 1)
         ON CONFLICT DO UPDATE SET asked_at = excluded.asked_at`,
      )
        .bind(OTHER, PAYMENT, askedAt.toISOString())
        .run();
    await cutOff(new Date(NOW.getTime() - 60_000));
    expect(await codeOf(await refund())).toBe("refund_not_due");
    await cutOff(new Date(NOW.getTime() - 121_000));
    expect(await codeOf(await refund())).toBe("sent");
  });

  it("asks nothing for a drawer that does not say what it saw", async () => {
    expect(await codeOf(await send({ reason: "Goodwill" }))).toBe("terms_changed");
    expect(await codeOf(await send({ reason: "Goodwill", amount: 500_000, key: DRAWER }))).toBe("terms_changed");
    expect(payments.made.refunds).toEqual([]);
  });

  // The client's page and the Ledger open the same drawer, so each gives it the same sums to send back.
  it("is given, by both lists, where the payment's refunds stand", async () => {
    expect(await codeOf(await refund("Goodwill", { amount: 500_000, key: DRAWER }))).toBe("sent");
    const ops = appFor("local", fakeDependencies({ payments }), {}, "ops");
    const [record, ledger] = await Promise.all(
      [`/api/clients/${PERSON}`, "/api/payments/ledger"].map(async (path) =>
        (await request(ops, path)).json<{ payments: { id: string; refunds?: object }[] }>(),
      ),
    );
    const stand = { given_back: 700_000, sent: 700_000, failed: 0, asked: 1 };
    for (const list of [record, ledger]) {
      expect(list?.payments.find((each) => each.id === PAYMENT)?.refunds).toEqual(stand);
    }
  });

  it("takes a reason", async () => {
    expect((await refund("")).status).toBe(400);
  });
});

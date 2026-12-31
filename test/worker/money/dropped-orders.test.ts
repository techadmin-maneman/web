// A payment made on a Checkout order that a discount code had let go (src/domain/money/dropped-orders.ts;
// docs/decisions/0100-a-refund-is-made-once.md): given back whole, once, by the event or the cron, and never for what a
// payment's notes say. NOW is Monday 21 September 2026, 12 noon in India. Every name, number and code here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { enterOnHold } from "../../../src/domain/money/discount-code-holds.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { PaymentUnanswered, ProviderError } from "../../../src/providers/provider-error.ts";
import { createStubPayments, type StubPayments } from "../../../src/providers/payments/stub.ts";
import { cancelRefundsJob } from "../../../src/scheduled/refund-jobs.ts";
import { fakeQueue, LOCAL_CONFIG } from "../basics.ts";
import { cookies, fittedClient, heldService, make, PERSON } from "../booking/discount-code-entries-fixtures.ts";
import { technician } from "../clients.ts";
import { captureLogs, deliverRazorpay, fakeDependencies, markDatabase, NOW } from "../helpers.ts";

const OLD_ORDER = "order_before_the_code";
const PAID = 200_000;

let payments: StubPayments;
let holdId: string;

const after = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

/** Razorpay's event of a payment, and what it told ops. */
async function paid(event: string, orderId: string, id = "pay_old"): Promise<string[]> {
  const deps = fakeDependencies({ payments });
  const entity = {
    ...{ id, amount: PAID, currency: "INR", status: "captured", order_id: orderId, method: "upi" },
    notes: { hold_id: holdId, person_id: PERSON },
    created_at: Math.floor(NOW.getTime() / 1000),
  };
  const answer = await deliverRazorpay({ entity: "event", event, payload: { payment: { entity } } }, { deps });
  expect(answer.status).toBe(200);
  return deps.alerts;
}

/** One run of the cron's cancel_refunds job, `minutes` after NOW, and what it told ops. */
async function job(minutes: number): Promise<string[]> {
  const deps = fakeDependencies({ payments, now: () => after(minutes) });
  await cancelRefundsJob({
    env: { ...env, MESSAGE_QUEUE: fakeQueue() },
    deps,
    config: LOCAL_CONFIG,
    log: createLogger(),
    budget: createCallBudget(40),
    inputs: () => Promise.reject(new Error("the job reads no figure ops set")),
  });
  return deps.alerts;
}

/** A drawer's refund of the payment, asked `minutes` after NOW and not yet answered: it holds the payment two minutes. */
const drawerAsks = (minutes: number) =>
  env.DB.prepare(
    `INSERT INTO refund_asks (drawer_key, payment_id, amount, receipt, asked_at, nth)
     SELECT 'drawer', id, 10000, 'part-1', ?1, 1 FROM payments WHERE razorpay_payment_id = 'pay_old'
     ON CONFLICT (drawer_key) DO UPDATE SET asked_at = excluded.asked_at`,
  )
    .bind(after(minutes).toISOString())
    .run();

const waitingAlerts = async () =>
  (await env.DB.prepare("SELECT resolved_at FROM alerts WHERE key = ?1").bind(`refund_waiting:do-${OLD_ORDER}`).all())
    .results;

const settledAt = () => env.DB.prepare("SELECT settled_at FROM dropped_orders").first<string | null>("settled_at");

beforeEach(async () => {
  await markDatabase();
  captureLogs();
  cookies.clear();
  payments = createStubPayments();
  await technician();
  await fittedClient(PERSON, "+919810000001");
  await make();
  holdId = (await heldService(PERSON)).id;
  await env.DB.prepare("UPDATE slot_holds SET razorpay_order_id = ?2 WHERE id = ?1").bind(holdId, OLD_ORDER).run();
  const entry = { holdId, personId: PERSON, text: "TENPC" };
  expect(await enterOnHold(env.DB, payments, entry, NOW)).toMatchObject({ kind: "applied" });
});

describe("a payment on an order a discount code let go", () => {
  it("goes back once, however often Razorpay tells of it, and leaves the hold as it was", async () => {
    const hold = () =>
      env.DB.prepare("SELECT state, confirmed_at, razorpay_order_id, amount FROM slot_holds WHERE id = ?1")
        .bind(holdId)
        .first();
    const before = await hold();
    const consents = () => env.DB.prepare("SELECT COUNT(*) AS held FROM consents").first("held");
    const given = await consents();

    const told = [
      ...(await paid("payment.captured", OLD_ORDER)),
      ...(await paid("payment.captured", OLD_ORDER)),
      ...(await paid("order.paid", OLD_ORDER)),
      ...(await job(30)),
    ];

    expect(payments.made.refunds).toEqual([{ paymentId: "pay_old", amount: PAID }]);
    expect(told).toEqual([]);
    expect(await hold()).toEqual(before);
    expect(await consents()).toBe(given);
  });

  it("moves no money for what a payment's notes say: ops are told", async () => {
    const told = await paid("payment.captured", "order_of_something_else");
    expect(payments.made.refunds).toEqual([]);
    expect(told).toEqual([expect.stringContaining("Refund payment pay_old")]);
    expect(await job(90)).toEqual([]);
    expect(payments.made.refunds).toEqual([]);
  });

  it.each([
    ["refused", () => new ProviderError(400, "BAD_REQUEST_ERROR", "not now"), "Refund payment pay_old by hand"],
    [
      "not answered",
      () => new PaymentUnanswered("refund", new Error("no answer")),
      "Look at payment pay_old in Razorpay first",
    ],
  ])("tells ops once where Razorpay's answer is %s, and is not asked for again", async (_, error, words) => {
    payments = { ...payments, refund: () => Promise.reject(error()) };
    expect(await paid("payment.captured", OLD_ORDER)).toEqual([expect.stringContaining(words)]);
    const asked: string[] = [];
    payments = { ...payments, refund: (id) => Promise.resolve({ id: `rfnd_${String(asked.push(id))}` }) };
    expect(await paid("order.paid", OLD_ORDER)).toEqual([]);
    expect(await job(30)).toEqual([]);
    expect(asked).toEqual([]);
  });

  it("waits for another refund of it: Finance are told once after an hour, and the cron sends it", async () => {
    payments = { ...payments, refund: () => Promise.reject(new Error("the Worker stopped")) };
    await env.DB.prepare(
      `CREATE TRIGGER no_claim BEFORE INSERT ON refund_asks WHEN NEW.drawer_key LIKE 'do-%'
       BEGIN SELECT RAISE(ABORT, 'the Worker stopped'); END`,
    ).run();
    expect(await paid("payment.captured", OLD_ORDER)).toEqual([]);
    await env.DB.prepare("DROP TRIGGER no_claim").run();
    payments = createStubPayments();

    await drawerAsks(30);
    expect(await job(30)).toEqual([]);
    await drawerAsks(61);
    expect(await job(61)).toEqual([expect.stringContaining("Do not refund payment pay_old by hand")]);
    await drawerAsks(76);
    expect(await job(76)).toEqual([]);
    expect(await waitingAlerts()).toEqual([{ resolved_at: null }]);
    expect(await settledAt()).toBeNull();

    await env.DB.prepare("UPDATE refund_asks SET ended_at = asked_at, answer = 'refused'").run();
    expect(await job(91)).toEqual([]);
    expect(payments.made.refunds).toEqual([{ paymentId: "pay_old", amount: PAID }]);
    expect(await waitingAlerts()).toEqual([{ resolved_at: after(91).toISOString() }]);
  });
});

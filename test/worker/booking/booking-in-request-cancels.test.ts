// Booking, moving and cancelling: each is written in the request that makes it. NOW is Monday 21 September 2026, 12 noon
// in India. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { creditBalance, grantCredits } from "../../../src/domain/money/credits.ts";
import { oweLeftAdvances } from "../../../src/domain/money/advance-links.ts";
import { settleOwedRefunds } from "../../../src/domain/money/cancel-refunds.ts";
import { settleRefundsOwed } from "../../../src/domain/money/refunds-owed.ts";
import { recordRefund } from "../../../src/domain/money/payments.ts";
import {
  changeableVisit,
  changeTerms,
  opsCancelTerms,
  termsInForce,
} from "../../../src/domain/visits/visit-changes.ts";
import { cancelVisit, type OpsCancel } from "../../../src/domain/visits/visit-cancel.ts";
import { readOpsInputs } from "../../../src/domain/platform/ops-settings.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { type PaymentsProvider } from "../../../src/providers/payments/index.ts";
import { createStubPayments } from "../../../src/providers/payments/stub.ts";
import { PaymentUnanswered } from "../../../src/providers/provider-error.ts";
import { CRON_JOBS } from "../../../src/scheduled/cron.ts";
import { runCronJobs } from "../../../src/scheduled/cron-runner.ts";
import {
  captureLogs,
  failingAfterTheFirstBatch,
  fakeDependencies,
  fakeQueue,
  LOCAL_CONFIG,
  markDatabase,
  NOW,
  type TestDependencies,
} from "../basics.ts";
import { technician } from "../clients.ts";
import {
  PERSON,
  VISIT,
  PAYMENT,
  THURSDAY_NOON,
  at,
  cookies,
  messageQueue,
  useMessageQueue,
  call,
  fittedClient,
  booked,
  visitOf,
  messagesOf,
  changes,
} from "./booking-in-request-fixtures.ts";
import { aCreditSpent, aHold, anAdvance } from "../fixtures/index.ts";
import { deliverRazorpay } from "../helpers.ts";
import { resolveAlertStatement } from "../../../src/domain/platform/alerts.ts";

beforeEach(async () => {
  await markDatabase();
  captureLogs();
  cookies.clear();
  useMessageQueue(fakeQueue());
  await technician();
  await env.DB.prepare(
    "INSERT INTO serviceable_pincodes (pincode, area, city, served, launched_at) VALUES ('122018', 'South City II', 'Gurgaon', 1, '2026-09-01T18:30:00.000Z')",
  ).run();
});

describe("a visit cancelled by the client", () => {
  it("is cancelled and refunded in the request, its change, status and message written together", async () => {
    await fittedClient();
    await booked(THURSDAY_NOON);
    const payments = createStubPayments();
    const deps = fakeDependencies({ payments });

    const done = await call(
      PERSON,
      `/api/appointments/${VISIT}/cancel`,
      {
        method: "POST",
        body: { confirm: true, notice: "free" },
      },
      deps,
    );

    expect(done.status).toBe(200);
    expect(await done.json()).toMatchObject({ cancelled: true, refund: 200000, kept: 0, refund_pending: false });
    expect((await visitOf(VISIT))?.status).toBe("cancelled");
    expect(payments.made.refunds).toEqual([{ paymentId: "pay_visit", amount: 200000 }]);
    expect((await changes()).results).toEqual([
      {
        appointment_id: VISIT,
        kind: "cancelled",
        notice: "free",
        refund_amount: 200000,
        kept_amount: 0,
        payment_id: PAYMENT,
      },
    ]);
    expect((await messagesOf(PERSON)).results).toEqual([{ kind: "cancel_confirmation", subject_id: VISIT }]);
    expect(messageQueue.sent).toHaveLength(1);

    const again = await call(
      PERSON,
      `/api/appointments/${VISIT}/cancel`,
      {
        method: "POST",
        body: { confirm: true, notice: "free" },
      },
      deps,
    );
    expect(again.status).toBe(409);
    expect(payments.made.refunds).toHaveLength(1);
  });

  it("writes nothing and refunds nothing for a visit the technician checked in to after the terms were read", async () => {
    await fittedClient();
    await booked(THURSDAY_NOON);
    const visit = await changeableVisit(env.DB, PERSON, { id: VISIT }, NOW);
    if (visit === null) throw new Error("the visit should be changeable");
    const terms = await changeTerms({
      db: env.DB,
      visit,
      now: NOW,
      inForce: termsInForce(await readOpsInputs(env.DB, NOW), "service"),
    });
    await env.DB.prepare(
      `INSERT INTO job_events (id, appointment_id, event_id, technician_id, kind, body, occurred_at, received_at,
         updated_at)
       VALUES (?1, ?2, 'event-checkin-01', 't1', 'check_in', '{}', ?3, ?3, ?3)`,
    )
      .bind(crypto.randomUUID(), VISIT, NOW.toISOString())
      .run();
    const payments = createStubPayments();
    const deps = fakeDependencies({ payments });

    const outcome = await cancelVisit({ db: env.DB, deps, terms, now: NOW, options: { log: createLogger() } });

    expect(outcome).toEqual({ kind: "not_changeable" });
    expect((await visitOf(VISIT))?.status).toBe("scheduled");
    expect((await changes()).results).toEqual([]);
    expect((await messagesOf(PERSON)).results).toEqual([]);
    expect(payments.made.refunds).toEqual([]);
  });
});

describe("a visit the client and ops cancel at the same moment", () => {
  const options = { log: createLogger() };
  const byOps: OpsCancel = {
    staff: "ops@localhost",
    reason: "Client phoned to cancel",
    terms: "free",
    audit: {
      surface: "ops",
      actor: { kind: "staff", id: "ops@localhost" },
      action: "visit.cancel",
      subject: { kind: "appointment", id: VISIT },
      requestId: null,
    },
  };

  /** Both read the terms before either cancels, as two requests at the same moment do; then both cancel. */
  async function cancelledByBoth(deps: TestDependencies) {
    const visit = await changeableVisit(env.DB, PERSON, { id: VISIT }, NOW);
    if (visit === null) throw new Error("the visit should be changeable");
    const terms = await changeTerms({
      db: env.DB,
      visit,
      now: NOW,
      inForce: termsInForce(await readOpsInputs(env.DB, NOW), "service"),
    });
    const outcomes = await Promise.all([
      cancelVisit({ db: env.DB, deps, terms, now: NOW, options }),
      cancelVisit({
        db: env.DB,
        deps,
        terms: opsCancelTerms({ terms, onClientTerms: false }),
        now: NOW,
        options: { ...options, ops: byOps },
      }),
    ]);
    return outcomes.map((outcome) => outcome.kind).sort();
  }

  const restores = async () =>
    (await env.DB.prepare("SELECT COUNT(*) AS n FROM credit_ledger WHERE kind = 'restore'").first<{ n: number }>())?.n;

  beforeEach(async () => {
    await fittedClient();
    await booked(THURSDAY_NOON);
  });

  it("is cancelled once, refunded once and the client told once", async () => {
    const payments = createStubPayments();

    expect(await cancelledByBoth(fakeDependencies({ payments }))).toEqual(["cancelled", "not_changeable"]);

    expect((await visitOf(VISIT))?.status).toBe("cancelled");
    expect(payments.made.refunds).toEqual([{ paymentId: "pay_visit", amount: 200000 }]);
    expect((await changes()).results).toHaveLength(1);
    expect((await messagesOf(PERSON)).results).toHaveLength(1);
  });

  it("gives its credit back once", async () => {
    await env.DB.prepare("DELETE FROM payments").run();
    await grantCredits(env.DB, { personId: PERSON, visits: 1, source: "referral", sourceId: "attr-1", now: NOW }).run();
    await aCreditSpent(PERSON, VISIT);

    expect(await cancelledByBoth(fakeDependencies())).toEqual(["cancelled", "not_changeable"]);

    expect(await restores()).toBe(1);
    expect((await creditBalance(env.DB, PERSON, NOW)).visits).toBe(1);
  });
});

describe("a visit cancelled, when something fails after it is cancelled", () => {
  const cancelFree = (deps: TestDependencies, database: D1Database = env.DB) =>
    call(
      PERSON,
      `/api/appointments/${VISIT}/cancel`,
      { method: "POST", body: { confirm: true, notice: "free" } },
      deps,
      database,
    );

  const settled = () =>
    env.DB.prepare("SELECT refund_settled_at FROM visit_changes WHERE appointment_id = ?1")
      .bind(VISIT)
      .first<{ refund_settled_at: string | null }>();

  /** The cron's cancel_refunds pass, `minutes` after NOW: how many cancels' and advances' refunds it settled. */
  const refundPass = async (deps: TestDependencies, minutes: number) => {
    const asking = { ...deps, budget: createCallBudget(40), log: createLogger() };
    const cancels = await settleOwedRefunds(env.DB, asking, at(minutes * 60));
    await oweLeftAdvances(env.DB, at(minutes * 60));
    return cancels + (await settleRefundsOwed(env.DB, asking, at(minutes * 60)));
  };

  const told = async () =>
    (await env.DB.prepare("SELECT state, queued_at FROM outbound_messages WHERE kind = 'cancel_confirmation'").all())
      .results;

  const queueThatRefuses = () => ({ ...fakeQueue(), send: () => Promise.reject(new Error("Queue send failed")) });

  beforeEach(async () => {
    await fittedClient();
    await booked(THURSDAY_NOON);
  });

  it("stays cancelled with its refund pending when D1 is lost once it is cancelled, and the job refunds once", async () => {
    const payments = createStubPayments();
    const deps = fakeDependencies({ payments });

    const done = await cancelFree(deps, failingAfterTheFirstBatch(env.DB));

    expect(done.status).toBe(202);
    expect(await done.json()).toMatchObject({ cancelled: true, refund_pending: true, refund: 200000 });
    expect((await visitOf(VISIT))?.status).toBe("cancelled");
    expect((await messagesOf(PERSON)).results).toEqual([{ kind: "cancel_confirmation", subject_id: VISIT }]);
    // The payment could not be claimed, so Razorpay was not asked.
    expect(payments.made.refunds).toEqual([]);
    expect(await settled()).toEqual({ refund_settled_at: null });
    // The message says the money went back, so it waits until it has.
    expect(await told()).toEqual([{ state: "waiting", queued_at: NOW.toISOString() }]);

    expect(await refundPass(deps, 5)).toBe(1);
    expect(await told()).toEqual([{ state: "queued", queued_at: at(5 * 60).toISOString() }]);
    expect(payments.made.refunds).toEqual([{ paymentId: "pay_visit", amount: 200000 }]);
    expect(deps.alerts).toEqual([]);
    expect(await settled()).toEqual({ refund_settled_at: at(5 * 60).toISOString() });
    expect(await refundPass(deps, 16)).toBe(0);
  });

  it("leaves the job the fit's advance when D1 is lost once it is cancelled, and the job refunds it once", async () => {
    await anAdvance({ person_id: PERSON, fit_id: VISIT, razorpay_payment_id: "pay_advance" });
    const payments = createStubPayments();
    const deps = fakeDependencies({ payments });

    expect((await cancelFree(deps, failingAfterTheFirstBatch(env.DB))).status).toBe(202);
    expect(payments.made.refunds).toEqual([]);

    expect(await refundPass(deps, 11)).toBe(2);
    expect(payments.made.refunds).toEqual([
      { paymentId: "pay_visit", amount: 200000 },
      { paymentId: "pay_advance", amount: 600_000 },
    ]);
    expect(deps.alerts).toEqual([]);
    expect(await refundPass(deps, 16)).toBe(0);
  });

  it("an advance a hold moving the fit is being paid net of waits through the fit's cancel, and is given back once the hold lets go", async () => {
    const { advance } = await anAdvance({ person_id: PERSON, fit_id: VISIT, razorpay_payment_id: "pay_advance" });
    // The client moved the fit late, priced net of its advance, and is at Checkout with the order.
    const hold = await aHold({
      person_id: PERSON,
      technician_id: "t1",
      type: "first_fit",
      date: "2026-09-25",
      amount: 2_400_000,
      amount_ex_gst: 2_400_000,
      moves_appointment_id: VISIT,
      move_kind: "replace",
      advance_link_id: advance.id ?? null,
      razorpay_order_id: "order_moving",
    });
    const payments = createStubPayments();
    const deps = fakeDependencies({ payments });
    const advanceRefunds = () => payments.made.refunds.filter((made) => made.paymentId === "pay_advance");

    expect((await cancelFree(deps)).status).toBe(200);
    expect((await visitOf(VISIT))?.status).toBe("cancelled");
    expect(advanceRefunds()).toEqual([]);
    expect(await refundPass(deps, 11)).toBe(0);
    expect(advanceRefunds()).toEqual([]);

    await env.DB.prepare("UPDATE slot_holds SET state = 'released', updated_at = ?2 WHERE id = ?1")
      .bind(hold.id, at(12 * 60).toISOString())
      .run();
    expect(await refundPass(deps, 16)).toBe(1);
    expect(advanceRefunds()).toEqual([{ paymentId: "pay_advance", amount: 600_000 }]);
    expect(await refundPass(deps, 21)).toBe(0);
    expect(advanceRefunds()).toHaveLength(1);
    expect(deps.alerts).toEqual([]);
  });

  it("an advance whose refund Razorpay refused is Finance's, and not asked again once they resolve its alert", async () => {
    const { payment } = await anAdvance({ person_id: PERSON, fit_id: VISIT, razorpay_payment_id: "pay_advance" });
    const stub = createStubPayments();
    let advanceAsks = 0;
    let refusing = true;
    const payments: PaymentsProvider = {
      ...stub,
      refund: (paymentId, refund) => {
        if (paymentId !== "pay_advance") return stub.refund(paymentId, refund);
        advanceAsks += 1;
        if (refusing) return Promise.reject(new Error("Razorpay 400 BAD_REQUEST_ERROR: the refund could not be made"));
        return stub.refund(paymentId, refund);
      },
    };
    const deps = fakeDependencies({ payments });
    const key = `payment_refund:${payment.id ?? ""}`;
    const openAlert = () =>
      env.DB.prepare("SELECT key FROM alerts WHERE key = ?1 AND resolved_at IS NULL").bind(key).first<string>("key");

    expect((await cancelFree(deps)).status).toBe(200);
    expect(advanceAsks).toBe(1);
    expect(await openAlert()).toBe(key);

    expect(await refundPass(deps, 11)).toBe(0);
    expect(await refundPass(deps, 16)).toBe(0);
    expect(advanceAsks).toBe(1);

    // They may have sent it by hand, so one asked now could be a second.
    refusing = false;
    await resolveAlertStatement(env.DB, key, at(17 * 60)).run();
    expect(await refundPass(deps, 21)).toBe(0);
    expect(advanceAsks).toBe(1);
  });

  describe("an advance whose refund ops sent before the cancel failed", () => {
    /** The advance, its first refund failed, and the receipts Razorpay is asked for it under since. */
    async function failedOnce() {
      const { payment } = await anAdvance({ person_id: PERSON, fit_id: VISIT, razorpay_payment_id: "pay_advance" });
      const id = payment.id ?? "";
      await env.DB.prepare(
        `INSERT INTO refunds (id, payment_id, razorpay_refund_id, amount, status, created_at, updated_at)
         VALUES ('refund-1', ?1, 'rfnd_first', 600000, 'failed', ?2, ?2)`,
      )
        .bind(id, at(-60 * 60).toISOString())
        .run();
      const stub = createStubPayments();
      const receipts: (string | undefined)[] = [];
      const payments: PaymentsProvider = {
        ...stub,
        refund: (paymentId, refund) => {
          if (paymentId === "pay_advance") receipts.push(refund.receipt);
          return stub.refund(paymentId, refund);
        },
      };
      const advanceRefunds = () => stub.made.refunds.filter((made) => made.paymentId === "pay_advance");
      return { id, deps: fakeDependencies({ payments }), receipts, advanceRefunds };
    }

    // Razorpay takes a receipt once, a refund it took and failed later included.
    it("goes back under a new receipt, and one that fails after the cancel is left to Finance", async () => {
      const { id, deps, receipts, advanceRefunds } = await failedOnce();
      expect((await cancelFree(deps)).status).toBe(200);
      expect(receipts).toEqual([`p1-${id}`]);
      expect(advanceRefunds()).toEqual([{ paymentId: "pay_advance", amount: 600_000 }]);

      await env.DB.prepare("UPDATE refunds SET status = 'failed' WHERE payment_id = ?1").bind(id).run();
      expect(await refundPass(deps, 11)).toBe(0);
      expect(await refundPass(deps, 16)).toBe(0);
      expect(receipts).toHaveLength(1);
    });

    it("is left to Finance too where it was still on its way at the cancel, and failed after", async () => {
      const { id, deps, receipts } = await failedOnce();
      await env.DB.prepare("UPDATE refunds SET status = 'created' WHERE id = 'refund-1'").run();
      expect((await cancelFree(deps)).status).toBe(200);
      expect(receipts).toEqual([]);

      const failed = { id: "rfnd_first", payment_id: "pay_advance", amount: 600_000, status: "failed" };
      const seconds = (date: Date) => Math.floor(date.getTime() / 1000);
      const heard = { ...failed, created_at: seconds(at(-60 * 60)) };
      expect(await recordRefund(env.DB, heard, at(5 * 60), seconds(at(5 * 60)))).toBe(true);
      expect(await env.DB.prepare("SELECT status FROM refunds WHERE payment_id = ?1").bind(id).first("status")).toBe(
        "failed",
      );
      expect(await refundPass(deps, 16)).toBe(0);
      expect(receipts).toEqual([]);
    });

    it("is left to Finance too where it failed before the cancel and we heard of it after", async () => {
      const { deps, receipts } = await failedOnce();
      await env.DB.prepare("UPDATE refunds SET status = 'created' WHERE id = 'refund-1'").run();
      expect((await cancelFree(deps)).status).toBe(200);

      const seconds = (date: Date) => Math.floor(date.getTime() / 1000);
      const failed = { id: "rfnd_first", payment_id: "pay_advance", amount: 600_000, status: "failed" };
      const heard = { ...failed, entity: "refund", created_at: seconds(at(-60 * 60)) };
      const event = { entity: "event", event: "refund.failed", contains: ["refund"], created_at: seconds(at(-60)) };
      const told = await deliverRazorpay(
        { ...event, payload: { refund: { entity: heard } } },
        { deps: { ...deps, now: () => at(60) } },
      );
      expect(told.status).toBe(200);
      expect(await env.DB.prepare("SELECT key FROM alerts WHERE resolved_at IS NULL").first("key")).toBe(
        "refund_failed:rfnd_first",
      );
      await refundPass(deps, 16);
      expect(receipts).toEqual([]);
    });

    it("is sent once by the job where the cancel did not, however many of its runs meet", async () => {
      const { id, deps, receipts, advanceRefunds } = await failedOnce();
      expect((await cancelFree(deps, failingAfterTheFirstBatch(env.DB))).status).toBe(202);
      expect(receipts).toEqual([]);

      await Promise.all([refundPass(deps, 11), refundPass(deps, 11)]);
      expect(new Set(receipts)).toEqual(new Set([`p1-${id}`]));
      expect(advanceRefunds()).toHaveLength(1);
      expect(deps.alerts).toEqual([]);
      expect(await refundPass(deps, 16)).toBe(0);
    });
  });

  // Ops asked for the whole advance before the cancel and Razorpay never said, so its refusal now may mean it was made.
  it("an advance refused after ops' own ask had no answer is told as one to check, and is ops' while that is open", async () => {
    const { payment } = await anAdvance({ person_id: PERSON, fit_id: VISIT, razorpay_payment_id: "pay_advance" });
    const id = payment.id ?? "";
    await env.DB.prepare(
      `INSERT INTO refund_asks (drawer_key, payment_id, amount, receipt, asked_at, nth)
       VALUES ('drawer-1', ?1, 600000, 'p-' || ?1, ?2, 1)`,
    )
      .bind(id, at(-3 * 60).toISOString())
      .run();
    const stub = createStubPayments();
    const deps = fakeDependencies({
      payments: {
        ...stub,
        refund: (paymentId, refund) =>
          paymentId === "pay_advance"
            ? Promise.reject(new Error("Razorpay 400 BAD_REQUEST_ERROR: fully refunded already"))
            : stub.refund(paymentId, refund),
      },
    });
    expect((await cancelFree(deps)).status).toBe(200);
    const open = await env.DB.prepare("SELECT key, unanswered FROM alerts WHERE resolved_at IS NULL").all();
    expect(open.results).toEqual([{ key: `payment_refund:${id}:p-${id}`, unanswered: 1 }]);
    expect(await refundPass(deps, 11)).toBe(0);
  });

  it("leaves the job a refund Razorpay did not answer when ops could not be told", async () => {
    const silent = () => Promise.reject(new PaymentUnanswered("refund", new Error("The operation timed out.")));
    const failing = fakeDependencies({
      payments: { ...createStubPayments(), refund: silent },
      alertOnce: () => Promise.reject(new Error("D1_ERROR: Network connection lost.")),
    });

    const done = await cancelFree(failing);
    expect(done.status).toBe(202);
    expect((await visitOf(VISIT))?.status).toBe("cancelled");

    const payments = createStubPayments();
    const deps = fakeDependencies({ payments });
    expect(await refundPass(deps, 11)).toBe(1);
    expect(payments.made.refunds).toEqual([{ paymentId: "pay_visit", amount: 200000 }]);
    expect(deps.alerts).toEqual([]);
  });

  it("answers cancelled and refunded when the queue refuses the message, which waits for the sweeper", async () => {
    useMessageQueue(queueThatRefuses());
    const payments = createStubPayments();

    const done = await cancelFree(fakeDependencies({ payments }));

    expect(done.status).toBe(200);
    expect(await done.json()).toMatchObject({ cancelled: true, refund_pending: false });
    expect(payments.made.refunds).toHaveLength(1);
    expect((await messagesOf(PERSON)).results).toEqual([{ kind: "cancel_confirmation", subject_id: VISIT }]);
    expect(await settled()).toEqual({ refund_settled_at: NOW.toISOString() });
  });

  it("gives a credit back with the cancel itself, whatever fails after", async () => {
    await env.DB.prepare("DELETE FROM payments").run();
    await grantCredits(env.DB, { personId: PERSON, visits: 1, source: "referral", sourceId: "attr-1", now: NOW }).run();
    await aCreditSpent(PERSON, VISIT);
    useMessageQueue(queueThatRefuses());

    const done = await cancelFree(fakeDependencies(), failingAfterTheFirstBatch(env.DB));

    expect(done.status).toBe(200);
    expect(await done.json()).toMatchObject({ cancelled: true, credit: "restored", refund_pending: false });
    expect((await creditBalance(env.DB, PERSON, NOW)).visits).toBe(1);
  });
});

describe("the cron's cancel_refunds job", () => {
  /** A cancel whose Worker stopped once the visit was cancelled, before its refund was settled. */
  const stoppedAfterCancelling = (visitStatus = "cancelled") =>
    env.DB.batch([
      env.DB.prepare("UPDATE appointments SET status = ?2 WHERE id = ?1").bind(VISIT, visitStatus),
      env.DB.prepare(
        `INSERT INTO visit_changes (id, appointment_id, person_id, kind, notice, was_start, refund_amount, kept_amount,
           payment_id, created_at)
         VALUES (?1, ?2, ?3, 'cancelled', 'free', ?4, 200000, 0, ?5, ?6)`,
      ).bind(crypto.randomUUID(), VISIT, PERSON, THURSDAY_NOON, PAYMENT, NOW.toISOString()),
    ]);

  const owedStill = () =>
    env.DB.prepare("SELECT COUNT(*) AS n FROM visit_changes WHERE refund_settled_at IS NULL").first<number>("n");

  const job = CRON_JOBS.filter((each) => each.name === "cancel_refunds");
  const run = (deps: TestDependencies) =>
    runCronJobs(job, { env: { ...env, MESSAGE_QUEUE: messageQueue }, deps, config: LOCAL_CONFIG, log: createLogger() });

  beforeEach(async () => {
    await fittedClient();
    await booked(THURSDAY_NOON);
  });

  it("refunds once a cancel whose Worker stopped before its refund", async () => {
    await stoppedAfterCancelling();
    const payments = createStubPayments();
    const deps = fakeDependencies({ payments, now: () => at(11 * 60) });

    expect(await run(deps)).toEqual([{ job: "cancel_refunds", ok: true }]);
    expect(await run(deps)).toEqual([{ job: "cancel_refunds", ok: true }]);

    expect(payments.made.refunds).toEqual([{ paymentId: "pay_visit", amount: 200000 }]);
    expect(deps.alerts).toEqual([]);
  });

  it("waits for a refund a drawer is sending of the same payment, then sends its own once that one is answered", async () => {
    await stoppedAfterCancelling();
    const drawers = (answer: "refused" | null) =>
      env.DB.prepare(
        `INSERT INTO refund_asks (drawer_key, payment_id, amount, receipt, asked_at, ended_at, answer, nth)
         VALUES ('drawer', ?1, 50000, 'pp-drawer', ?2, IIF(?3 IS NULL, NULL, ?2), ?3, 1)
         ON CONFLICT (drawer_key) DO UPDATE SET ended_at = excluded.ended_at, answer = excluded.answer`,
      )
        .bind(PAYMENT, at(11 * 60 - 5).toISOString(), answer)
        .run();
    const payments = createStubPayments();
    const deps = fakeDependencies({ payments, now: () => at(11 * 60) });

    await drawers(null);
    await run(deps);
    expect(payments.made.refunds).toEqual([]);
    expect(await owedStill()).toBe(1);

    await drawers("refused");
    await run(deps);
    expect(payments.made.refunds).toEqual([{ paymentId: "pay_visit", amount: 200000 }]);
    expect(await owedStill()).toBe(0);
    expect(deps.alerts).toEqual([]);
  });

  it("tells ops to look in Razorpay before refunding by hand, since the refund it refuses may have been made", async () => {
    await stoppedAfterCancelling();
    // The request asked for it and stopped before the answer.
    await env.DB.prepare(
      `INSERT INTO refund_asks (drawer_key, payment_id, amount, receipt, asked_at, nth)
       VALUES ('c-' || ?1, ?2, 200000, 'c-' || ?1, ?3, 1)`,
    )
      .bind(VISIT, PAYMENT, NOW.toISOString())
      .run();
    let asked = 0;
    const refusing: PaymentsProvider = {
      ...createStubPayments(),
      refund: () => {
        asked += 1;
        return Promise.reject(new Error("Razorpay 400 BAD_REQUEST_ERROR: the payment has been fully refunded"));
      },
    };
    const deps = fakeDependencies({ payments: refusing, now: () => at(11 * 60) });

    await run(deps);
    await run(deps);

    expect(asked).toBe(2);
    expect(deps.alerts).toEqual([
      "Look at payment pay_visit in Razorpay first: Razorpay did not say whether it made the refund of Rs. 2,000 " +
        `for visit ${VISIT}, cancelled by the client. Refund it by hand only if no refund of Rs. 2,000 is there. ` +
        `http://ops.localhost:4323/clients/${PERSON}/payments`,
    ]);
  });

  it("names ops in the alert for a cancel ops made in the console", async () => {
    await stoppedAfterCancelling();
    await env.DB.prepare("UPDATE visit_changes SET cancelled_by = 'ops@localhost', ops_terms = 'free'").run();
    const refusing: PaymentsProvider = {
      ...createStubPayments(),
      refund: () => Promise.reject(new Error("Razorpay 400 BAD_REQUEST_ERROR: the payment has been fully refunded")),
    };
    const deps = fakeDependencies({ payments: refusing, now: () => at(11 * 60) });

    await run(deps);

    expect(deps.alerts).toHaveLength(1);
    expect(deps.alerts[0]).toContain(`the refund of Rs. 2,000 for visit ${VISIT}, cancelled by ops.`);
  });

  it("leaves alone a claim whose visit was never cancelled, and one the Worker before it refunded", async () => {
    await stoppedAfterCancelling("scheduled");
    const payments = createStubPayments();
    const deps = fakeDependencies({ payments, now: () => at(11 * 60) });
    await run(deps);
    expect(payments.made.refunds).toEqual([]);

    await env.DB.batch([
      env.DB.prepare("UPDATE appointments SET status = 'cancelled' WHERE id = ?1").bind(VISIT),
      env.DB.prepare("UPDATE visit_changes SET razorpay_refund_id = 'rfnd_before' WHERE appointment_id = ?1").bind(
        VISIT,
      ),
    ]);
    await run(deps);
    expect(payments.made.refunds).toEqual([]);
  });
});

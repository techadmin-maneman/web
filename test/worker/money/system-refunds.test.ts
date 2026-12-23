// Refunds the system owes, sent under the payment's one claim (src/domain/money/system-refunds.ts,
// src/domain/money/refunds-owed.ts, src/scheduled/refund-jobs.ts; docs/decisions/0100-a-refund-is-made-once.md): each
// kind waits for another refund of its payment, and goes with the next run of the job once that one is answered. A
// cancel's waits in test/worker/booking/booking-in-request-cancels.test.ts. NOW is Monday 21 September 2026, 12 noon in
// India. Every name, number and amount is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { oweLinksPaid, owePartOfVisit } from "../../../src/domain/money/add-on-refunds.ts";
import { refundAdvancesOfFit } from "../../../src/domain/money/advance-links.ts";
import { recordRefund } from "../../../src/domain/money/payments.ts";
import { refundsSoFarOf } from "../../../src/domain/money/refund-asks.ts";
import { settleOwedOf } from "../../../src/domain/money/refunds-owed.ts";
import { giveBackInFull } from "../../../src/domain/money/visit-given-back.ts";
import { settleNoShowRefund } from "../../../src/domain/no-shows/after-a-ruling.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { PaymentUnanswered } from "../../../src/providers/provider-error.ts";
import { createStubPayments, type StubPayments } from "../../../src/providers/payments/stub.ts";
import { cancelRefundsJob } from "../../../src/scheduled/refund-jobs.ts";
import { captureLogs, fakeDependencies, fakeQueue, LOCAL_CONFIG, markDatabase, NOW } from "../basics.ts";
import { addOnsSet, DYE } from "../booking/add-on-fixtures.ts";
import { aPayment, aPaymentLink, aPerson, anAdvance, aVisit } from "../fixtures/index.ts";

const VISIT = "visit-1";

let payments: StubPayments;
let person: string;

const after = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const depsAt = (at: Date) => ({ ...fakeDependencies({ payments, now: () => at }), log: createLogger() });

/**
 * One run of the cron's cancel_refunds job, `minutes` after NOW; what it told ops. Called itself, as the cron's lease
 * would hold one of two runs back and the claim must do without it.
 */
async function job(minutes: number): Promise<string[]> {
  const deps = depsAt(after(minutes));
  const { log } = deps;
  await cancelRefundsJob({
    env: { ...env, MESSAGE_QUEUE: fakeQueue() },
    deps,
    config: LOCAL_CONFIG,
    log,
    budget: createCallBudget(40),
    inputs: () => Promise.reject(new Error("the job reads no figure ops set")),
  });
  return deps.alerts;
}

/** A drawer's refund of the payment, asked now and not yet answered. */
const drawerAsks = (paymentId: string) =>
  env.DB.prepare(
    `INSERT INTO refund_asks (drawer_key, payment_id, amount, receipt, asked_at, nth)
     VALUES ('drawer', ?1, 10000, 'part-1', ?2, 1)`,
  )
    .bind(paymentId, NOW.toISOString())
    .run();

const drawerRefused = () =>
  env.DB.prepare("UPDATE refund_asks SET ended_at = asked_at, answer = 'refused' WHERE drawer_key = 'drawer'").run();

/** The add-on on the visit, agreed to and since taken off. */
const addOnTakenOff = (from: "booking" | "visit") =>
  env.DB.prepare(
    `INSERT INTO appointment_add_ons (appointment_id, add_on, added_at, added_from, minutes, amount, amount_ex_gst,
       gst_percent, agreed_at, removed_at) VALUES (?1, ?2, ?3, ?4, 30, ?5, ?5, 5, ?3, ?3)`,
  )
    .bind(VISIT, DYE.code, NOW.toISOString(), from, DYE.price.amount)
    .run();

interface Owing {
  readonly payment: { readonly id?: string; readonly razorpay_payment_id?: string };
  readonly amount: number;
  /** The request that owes the refund, asking for it as it is written. */
  readonly request: () => Promise<unknown>;
}

/** Each kind the system owes, set up and not yet asked for. */
const KINDS: Readonly<Record<string, () => Promise<Owing>>> = {
  "a no-show ruling's": async () => {
    await aVisit({ id: VISIT, person_id: person, status: "terminated" });
    const payment = await aPayment({ person_id: person, appointment_id: VISIT, amount: 300_000 });
    const owed = { id: "ruling-1", appointmentId: VISIT, personId: person, amount: 250_000, why: "waived" } as const;
    return {
      ...{ payment, amount: owed.amount },
      request: async () => {
        await env.DB.prepare(
          "INSERT INTO no_show_refunds (id, appointment_id, why, amount, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
        )
          .bind(owed.id, VISIT, owed.why, owed.amount, NOW.toISOString())
          .run();
        await settleNoShowRefund(env.DB, depsAt(NOW), { ...owed, askedAt: null }, NOW);
      },
    };
  },
  "an add-on's, booked with its visit": async () => {
    await aVisit({ id: VISIT, person_id: person });
    await addOnTakenOff("booking");
    const payment = await aPayment({ person_id: person, appointment_id: VISIT, amount: 300_000 });
    const { amount } = DYE.price;
    const part = { receipt: "ao-1", appointmentId: VISIT, code: DYE.code, amount };
    return {
      ...{ payment, amount },
      request: async () => {
        await owePartOfVisit(env.DB, part, NOW.toISOString()).run();
        await settleOwedOf(env.DB, depsAt(NOW), VISIT, NOW);
      },
    };
  },
  "an add-on's, paid by its own link": async () => {
    await aVisit({ id: VISIT, person_id: person });
    await addOnTakenOff("visit");
    const { amount } = DYE.price;
    const payment = await aPayment({ person_id: person, appointment_id: VISIT, amount });
    await aPaymentLink({
      ...{ add_on_appointment_id: VISIT, add_on: DYE.code, amount, paid_at: NOW.toISOString() },
      razorpay_payment_id: payment.razorpay_payment_id ?? "",
    });
    return {
      ...{ payment, amount },
      request: async () => {
        await oweLinksPaid(env.DB, { appointmentId: VISIT, code: DYE.code }, NOW.toISOString()).run();
        await settleOwedOf(env.DB, depsAt(NOW), VISIT, NOW);
      },
    };
  },
  "a cancelled fit's advance": async () => {
    await aVisit({ id: VISIT, person_id: person, type: "first_fit", status: "cancelled" });
    const { payment } = await anAdvance({ person_id: person, fit_id: VISIT });
    return {
      ...{ payment, amount: payment.amount ?? 0 },
      request: () => refundAdvancesOfFit(env.DB, depsAt(NOW), VISIT, NOW),
    };
  },
  "a visit's, closed with its work not done": async () => {
    await aVisit({ id: VISIT, person_id: person });
    const payment = await aPayment({ person_id: person, appointment_id: VISIT, amount: 300_000 });
    const paid = { appointmentId: VISIT, razorpayPaymentId: payment.razorpay_payment_id ?? "" };
    return { payment, amount: 300_000, request: () => giveBackInFull(env.DB, depsAt(NOW), paid, NOW) };
  },
};

const set = async (kind: string): Promise<Owing> => {
  const owing = await KINDS[kind]?.();
  if (owing === undefined) throw new Error(`no such kind: ${kind}`);
  return owing;
};

const CLOSE = "a visit's, closed with its work not done";

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  payments = createStubPayments();
  person = (await aPerson()).id ?? "";
  await addOnsSet(NOW);
});

describe("a refund the system owes", () => {
  it.each(Object.keys(KINDS))("%s waits for a drawer's, and goes with the job's next run, once", async (kind) => {
    const { payment, amount, request } = await set(kind);
    await drawerAsks(payment.id ?? "");
    await request();
    await job(1);
    expect(payments.made.refunds).toEqual([]);

    await drawerRefused();
    // Another run comes while Razorpay is asked, and one after both.
    const refund = payments.refund.bind(payments);
    let asked = 0;
    payments.refund = async (...call) => {
      asked += 1;
      if (asked === 1) await job(2);
      return refund(...call);
    };
    await job(2);
    await job(17);
    expect(asked).toBe(1);
    expect(payments.made.refunds).toEqual([{ paymentId: payment.razorpay_payment_id, amount }]);
  });

  it("cut off as it was asked, is not asked again once Razorpay's webhook says it was made", async () => {
    const { payment, amount, request } = await set(CLOSE);
    await drawerAsks(payment.id ?? "");
    await request();
    await drawerRefused();
    // Its Worker stopped with Razorpay asked, and nothing after it was written.
    const receipt = `nf-${VISIT}`;
    await env.DB.prepare(
      `INSERT INTO refund_asks (drawer_key, payment_id, amount, receipt, asked_at, nth)
       SELECT id, payment_id, amount, ?1, ?2, 2 FROM refunds_owed`,
    )
      .bind(receipt, NOW.toISOString())
      .run();
    const refund = { id: "rfnd_1", payment_id: payment.razorpay_payment_id ?? "", amount, receipt, status: "failed" };
    await recordRefund(env.DB, { ...refund, created_at: NOW.getTime() / 1000 }, NOW);

    await job(3);
    expect(payments.made.refunds).toEqual([]);
    expect(await env.DB.prepare("SELECT settled_at FROM refunds_owed").first("settled_at")).toBe(
      after(3).toISOString(),
    );
    // It failed, so the client is not told that it is on its way.
    expect((await env.DB.prepare("SELECT kind FROM outbound_messages").all()).results).toEqual([]);
  });
});

describe("a refund made, its debt not yet settled", () => {
  /** The debt known by `key` was asked for, its Worker stopped, and Razorpay's webhook says the refund was made. */
  async function madeAndCutOff(payment: Owing["payment"], key: string, amount: number): Promise<void> {
    await env.DB.prepare(
      `INSERT INTO refund_asks (drawer_key, payment_id, amount, receipt, asked_at, nth) VALUES (?1, ?2, ?3, ?1, ?4, 2)`,
    )
      .bind(key, payment.id ?? "", amount, NOW.toISOString())
      .run();
    const refund = { id: "rfnd_1", payment_id: payment.razorpay_payment_id ?? "", amount, receipt: key };
    await recordRefund(env.DB, { ...refund, status: "created", created_at: NOW.getTime() / 1000 }, NOW);
  }

  const givenBack = async (payment: Owing["payment"]) =>
    (await refundsSoFarOf(env.DB, person)).get(payment.id ?? "")?.given_back;

  it("tells a closed visit's client, though other money of the payment is still to go", async () => {
    const { payment, amount, request } = await set(CLOSE);
    await drawerAsks(payment.id ?? "");
    await request();
    await env.DB.prepare("UPDATE payments SET amount = amount + 50000").run();
    await madeAndCutOff(payment, `nf-${VISIT}`, amount);
    await env.DB.prepare("UPDATE refund_asks SET drawer_key = (SELECT id FROM refunds_owed) WHERE receipt = ?1")
      .bind(`nf-${VISIT}`)
      .run();
    await job(3);
    expect((await env.DB.prepare("SELECT kind FROM outbound_messages").all()).results).toEqual([
      { kind: "fit_refunded" },
    ]);
  });

  /** The close's debt, waiting on a drawer's ask that Razorpay then refused. */
  async function closeWaiting(): Promise<Owing> {
    const owing = await set(CLOSE);
    await drawerAsks(owing.payment.id ?? "");
    await owing.request();
    await drawerRefused();
    return owing;
  }

  const debtKey = async () => (await env.DB.prepare("SELECT id FROM refunds_owed").first<string>("id")) ?? "";
  const messages = async () => (await env.DB.prepare("SELECT kind FROM outbound_messages").all()).results;
  const refundOf = (payment: Owing["payment"], id: string, amount: number, status: string, at: Date) => {
    const refund = { id, payment_id: payment.razorpay_payment_id ?? "", amount, status };
    return recordRefund(env.DB, { ...refund, created_at: at.getTime() / 1000 }, at);
  };

  it("says nothing to a closed visit's client where less than it owed was asked for, and that failed", async () => {
    const { payment, amount } = await closeWaiting();
    await refundOf(payment, "rfnd_part", 50_000, "processed", NOW);
    await madeAndCutOff(payment, await debtKey(), amount - 50_000);
    await refundOf(payment, "rfnd_1", amount - 50_000, "failed", after(1));
    await job(3);
    expect(await messages()).toEqual([]);
  });

  it("tells a closed visit's client, though one of the same sum failed before it was asked for", async () => {
    const { payment, amount } = await closeWaiting();
    await env.DB.prepare("UPDATE payments SET amount = amount + 50000").run();
    await refundOf(payment, "rfnd_before", amount, "failed", after(-10));
    await madeAndCutOff(payment, await debtKey(), amount);
    await job(3);
    expect(await messages()).toEqual([{ kind: "fit_refunded" }]);
  });

  it.each(Object.keys(KINDS))("counts %s once", async (kind) => {
    const { payment, amount, request } = await set(kind);
    await drawerAsks(payment.id ?? "");
    await request();
    expect(await givenBack(payment)).toBe(amount);

    const key = await env.DB.prepare("SELECT id FROM refunds_owed").first<string>("id");
    await madeAndCutOff(payment, key ?? `nw-${VISIT}`, amount);
    expect(await givenBack(payment)).toBe(amount);
  });

  it("counts a cancel's once", async () => {
    await aVisit({ id: VISIT, person_id: person, status: "cancelled" });
    const payment = await aPayment({ person_id: person, appointment_id: VISIT, amount: 300_000 });
    await env.DB.prepare(
      `INSERT INTO visit_changes (id, appointment_id, person_id, kind, notice, was_start, created_at, payment_id,
         refund_amount) VALUES ('change-1', ?1, ?2, 'cancelled', 'free', ?3, ?3, ?4, 300000)`,
    )
      .bind(VISIT, person, NOW.toISOString(), payment.id ?? "")
      .run();
    expect(await givenBack(payment)).toBe(300_000);

    await madeAndCutOff(payment, `c-${VISIT}`, 300_000);
    expect(await givenBack(payment)).toBe(300_000);
  });

  it("leaves the rest of the payment to the next add-on taken off, though its Worker stopped before settling", async () => {
    await aVisit({ id: VISIT, person_id: person });
    await addOnTakenOff("booking");
    const { amount } = DYE.price;
    await aPayment({ person_id: person, appointment_id: VISIT, amount: amount * 2 });
    const part = { appointmentId: VISIT, code: DYE.code, amount };
    await owePartOfVisit(env.DB, { ...part, receipt: "ao-1" }, NOW.toISOString()).run();
    await env.DB.prepare(
      `CREATE TRIGGER settling_stops BEFORE UPDATE OF settled_at ON refunds_owed
       BEGIN SELECT RAISE(ABORT, 'the Worker stopped'); END`,
    ).run();
    try {
      await settleOwedOf(env.DB, depsAt(NOW), VISIT, NOW);
    } finally {
      await env.DB.prepare("DROP TRIGGER settling_stops").run();
    }
    expect(payments.made.refunds).toHaveLength(1);

    await owePartOfVisit(env.DB, { ...part, receipt: "ao-2" }, NOW.toISOString()).run();
    await job(3);
    expect(payments.made.refunds.map((refund) => refund.amount)).toEqual([amount, amount]);
  });
});

describe("a refund that has waited an hour", () => {
  const waiting = () =>
    env.DB.prepare("SELECT resolved_at FROM alerts WHERE key LIKE 'refund_waiting:%'").all<{
      resolved_at: string | null;
    }>();

  /** A close's refund that its request could not send, with a drawer's asked again as often as it lets go. */
  async function stillWaiting(): Promise<Owing> {
    const owing = await set(CLOSE);
    await drawerAsks(owing.payment.id ?? "");
    await owing.request();
    await env.DB.prepare("UPDATE refund_asks SET asked_at = ?1").bind(after(60).toISOString()).run();
    return owing;
  }

  it("is told to Finance once, and the alert closes as it is sent", async () => {
    await stillWaiting();
    expect(await job(59)).toEqual([]);
    expect(await job(60)).toEqual([expect.stringContaining("waited over an hour")]);
    expect(await job(61)).toEqual([]);
    expect((await waiting()).results).toEqual([{ resolved_at: null }]);

    await drawerRefused();
    expect(await job(75)).toEqual([]);
    expect(payments.made.refunds).toHaveLength(1);
    expect((await waiting()).results).toEqual([{ resolved_at: after(75).toISOString() }]);
  });

  it("reads whole without the visit's ID, which it names last", async () => {
    await stillWaiting();
    expect(await job(60)).toEqual([
      expect.stringMatching(/ for a visit has waited over an hour, .* still open tomorrow\. Visit visit-1\./),
    ]);
  });

  it("closes a ruling's as its visit's payment is found refunded whole", async () => {
    const { payment, request } = await set("a no-show ruling's");
    await drawerAsks(payment.id ?? "");
    await request();
    await env.DB.prepare("UPDATE refund_asks SET asked_at = ?1").bind(after(60).toISOString()).run();
    await job(60);
    expect((await waiting()).results).toEqual([{ resolved_at: null }]);

    await env.DB.prepare("UPDATE payments SET status = 'refunded', refunded_amount = amount").run();
    await job(75);
    expect((await waiting()).results).toEqual([{ resolved_at: after(75).toISOString() }]);
  });

  /** The client's message, kept until a refund is settled. */
  const messageWaits = (kind: string, subject: { kind: string; id: string } = { kind: "appointment", id: VISIT }) =>
    env.DB.prepare(
      `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
       VALUES (?1, ?2, ?3, ?1, ?4, ?5, 'waiting', ?2)`,
    )
      .bind(kind, NOW.toISOString(), person, subject.kind, subject.id)
      .run();
  const message = (kind: string) =>
    env.DB.prepare("SELECT state, queued_at FROM outbound_messages WHERE id = ?1").bind(kind).first();

  /** A cancelled fit's refund and its advance's, both still waiting for a drawer's of each payment. */
  async function cancelWaiting(): Promise<void> {
    await aVisit({ id: VISIT, person_id: person, type: "first_fit", status: "cancelled" });
    const own = await aPayment({ person_id: person, appointment_id: VISIT, amount: 300_000 });
    const { payment: advance } = await anAdvance({ person_id: person, fit_id: VISIT });
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO visit_changes (id, appointment_id, person_id, kind, notice, was_start, created_at, payment_id,
           refund_amount) VALUES ('change-1', ?1, ?2, 'cancelled', 'free', ?3, ?3, ?4, 300000)`,
      ).bind(VISIT, person, NOW.toISOString(), own.id ?? ""),
      env.DB.prepare(
        `INSERT INTO refund_asks (drawer_key, payment_id, amount, receipt, asked_at, nth)
         SELECT 'drawer-' || id, id, 10000, 'part-' || id, ?1, 1 FROM payments WHERE id IN (?2, ?3)`,
      ).bind(after(60).toISOString(), own.id ?? "", advance.id ?? ""),
    ]);
    await refundAdvancesOfFit(env.DB, depsAt(NOW), VISIT, NOW);
  }

  const UNTOLD = "the client has not been told the visit is cancelled";

  it("says first that the client has not heard of ops' cancel, on the cancel's own alert alone", async () => {
    await cancelWaiting();
    await messageWaits("visit_cancelled");
    const told = await job(60);
    expect(told).toHaveLength(2);
    expect(told.filter((words) => words.includes(UNTOLD))).toEqual([
      expect.stringMatching(/^Do not refund [^.]*Rs\. 3,000 for a cancelled visit [^.]*not been told[^.]*\. /),
    ]);
    expect(told.filter((words) => words.includes("The client has not"))).toEqual([]);
    expect(await message("visit_cancelled")).toEqual({ state: "waiting", queued_at: NOW.toISOString() });

    // The release before settles a debt and knows nothing of the message.
    await env.DB.batch([
      env.DB.prepare("UPDATE visit_changes SET refund_settled_at = ?1").bind(after(60).toISOString()),
      env.DB.prepare("UPDATE refunds_owed SET settled_at = ?1").bind(after(60).toISOString()),
    ]);
    await job(75);
    expect(await message("visit_cancelled")).toEqual({ state: "queued", queued_at: after(75).toISOString() });
  });

  it("says nothing of the client where they cancelled it themselves", async () => {
    await cancelWaiting();
    await messageWaits("cancel_confirmation");
    const told = await job(60);
    expect(told).toHaveLength(2);
    expect(told.filter((words) => words.includes("not been told"))).toEqual([]);
  });

  it("says a ruling's client has not been told the decision", async () => {
    const { payment, request } = await set("a no-show ruling's");
    await drawerAsks(payment.id ?? "");
    await request();
    await env.DB.prepare("UPDATE refund_asks SET asked_at = ?1").bind(after(60).toISOString()).run();
    await messageWaits("no_show_decided");
    expect(await job(60)).toEqual([expect.stringContaining("The client has not been told the decision.")]);
  });

  it("leaves a try-on's message waiting, which no refund holds", async () => {
    await messageWaits("tryon_result", { kind: "tryon", id: "tryon-1" });
    await job(60);
    expect(await message("tryon_result")).toEqual({ state: "waiting", queued_at: NOW.toISOString() });
  });

  it("closes one told of as another run settled its debt", async () => {
    await stillWaiting();
    await job(60);
    await env.DB.prepare("UPDATE refunds_owed SET settled_at = ?1").bind(after(60).toISOString()).run();
    await job(75);
    expect((await waiting()).results).toEqual([{ resolved_at: after(75).toISOString() }]);
  });

  it("closes that alert too as Razorpay gives no answer, which Finance are told instead", async () => {
    await stillWaiting();
    await job(60);
    await drawerRefused();
    payments.refund = () => Promise.reject(new PaymentUnanswered("refund", new Error("The operation timed out.")));
    expect(await job(75)).toEqual([expect.stringContaining("Razorpay did not say")]);
    expect((await waiting()).results).toEqual([{ resolved_at: after(75).toISOString() }]);
  });
});

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { ALERT_WORDS } from "../../../src/config/alert-words.ts";
import { refundReceipt } from "../../../src/domain/money/refunds.ts";
import { outstandingTasks } from "../../../src/domain/ops/tasks.ts";
import { TASK_SLA_HOURS } from "../../../src/policy/tasks.ts";
import { saltedHash } from "../../../src/lib/hash.ts";
import { aVisit } from "../fixtures/index.ts";
import { A_REFERENCE, LOCAL_SETTINGS, NOW, captureLogs, deliverRazorpay, markDatabase } from "../helpers.ts";

function paymentEvent(event: string, overrides: Record<string, unknown> = {}) {
  return {
    entity: "event",
    event,
    contains: ["payment"],
    payload: {
      payment: {
        entity: {
          id: "pay_1",
          entity: "payment",
          amount: 3540000,
          currency: "INR",
          status: event === "payment.failed" ? "failed" : event === "payment.authorized" ? "authorized" : "captured",
          order_id: "order_1",
          method: "upi",
          vpa: "Rohit.M@okaxis",
          contact: "+919810000001",
          notes: [],
          created_at: 1790067435,
          ...overrides,
        },
      },
    },
    created_at: 1790067436,
  };
}

function refundEvent(event: string, amount: number, id = "rfnd_1", payment?: Record<string, unknown>) {
  return {
    entity: "event",
    event,
    contains: payment === undefined ? ["refund"] : ["refund", "payment"],
    payload: {
      ...(payment === undefined ? {} : { payment: { entity: payment } }),
      refund: {
        entity: {
          id,
          entity: "refund",
          amount,
          payment_id: "pay_1",
          status: event === "refund.processed" ? "processed" : event === "refund.failed" ? "failed" : "pending",
          speed_processed: "normal",
          created_at: 1790067500,
        },
      },
    },
  };
}

const deliver = (
  event: object | string,
  eventId: string | null,
  options: { secret?: string | null; settings?: object } = {},
) => deliverRazorpay(event, { eventId, ...options });

const payment = () => env.DB.prepare("SELECT * FROM payments WHERE razorpay_payment_id = 'pay_1'").first();

async function person(mobile: string) {
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO people (id, created_at, mobile_e164, name) VALUES (?1, ?2, ?3, 'Rohit Malhotra')")
    .bind(id, NOW.toISOString(), mobile)
    .run();
  return id;
}

beforeEach(async () => {
  await markDatabase();
});

describe("Razorpay's webhook: trust", () => {
  it("does not exist without a webhook secret", async () => {
    const response = await deliver(paymentEvent("payment.captured"), "evt_1", { settings: { razorpay: null } });
    expect(response.status).toBe(404);
  });

  it("refuses an event signed with another secret, and records nothing", async () => {
    const response = await deliver(paymentEvent("payment.captured"), "evt_1", { secret: "someone-else" });
    expect(response.status).toBe(401);
    expect(await payment()).toBeNull();
  });

  it("refuses an event that carries no signature, and records nothing", async () => {
    const response = await deliver(paymentEvent("payment.captured"), "evt_1", { secret: null });
    expect(response.status).toBe(401);
    expect(await payment()).toBeNull();
  });

  // Razorpay's events are a few KB; a body past a megabyte is not read, signed or not.
  it("refuses a body over a megabyte unread, though signed, and records nothing", async () => {
    const event = { ...paymentEvent("payment.captured"), padding: "x".repeat(1024 * 1024) };
    const response = await deliver(event, "evt_1");
    expect(response.status).toBe(401);
    expect(await payment()).toBeNull();
  });
});

describe("Razorpay's webhook: what it cannot use", () => {
  const seenEvents = () => env.DB.prepare("SELECT COUNT(*) AS n FROM razorpay_events").first<{ n: number }>();

  it("takes a signed body that is not JSON, and does nothing with it", async () => {
    expect((await deliver("not json", "evt_1")).status).toBe(200);
    expect(await seenEvents()).toEqual({ n: 0 });
  });

  it("keeps an event it does not act on as seen, and does nothing else", async () => {
    const event = { entity: "event", event: "subscription.charged", payload: {} };

    expect((await deliver(event, "evt_1")).status).toBe(200);
    expect(await seenEvents()).toEqual({ n: 1 });
    expect(await payment()).toBeNull();
  });

  it("answers unavailable, and lets the event go, when its queue will not take it, so Razorpay's next try is taken", async () => {
    captureLogs();
    const refusing = { send: () => Promise.reject(new Error("queue down")) } as unknown as Queue;
    const refused = await deliverRazorpay(paymentEvent("payment.captured"), {
      eventId: "evt_1",
      bindings: { RAZORPAY_QUEUE: refusing },
    });
    expect(refused.status).toBe(503);
    expect(await seenEvents()).toEqual({ n: 0 });

    await person("+919810000001");
    expect((await deliver(paymentEvent("payment.captured"), "evt_1")).status).toBe(200);
    expect(await payment()).toMatchObject({ reference: A_REFERENCE });
  });

  it("queues one of two deliveries of an event that arrive together", async () => {
    await person("+919810000001");
    const both = await Promise.all([1, 2].map(() => deliver(paymentEvent("payment.captured"), "evt_1")));
    expect(both.map((delivered) => delivered.status)).toEqual([200, 200]);
    expect(await seenEvents()).toEqual({ n: 1 });
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM payments").first()).toEqual({ n: 1 });
  });

  // Razorpay always names its event; a delivery that does not is known by its body, so a resend is still applied once.
  it("knows a delivery with no event ID by its body, and applies the same body once", async () => {
    await person("+919810000001");

    expect((await deliver(paymentEvent("payment.captured"), null)).status).toBe(200);
    expect((await deliver(paymentEvent("payment.captured"), null)).status).toBe(200);
    expect(await seenEvents()).toEqual({ n: 1 });
    expect(await payment()).toMatchObject({ reference: A_REFERENCE });
  });
});

describe("Razorpay's webhook: payments", () => {
  it("records a captured payment with its reference, linked to the person who paid, with the UPI handle hashed", async () => {
    const payer = await person("+919810000001");
    expect((await deliver(paymentEvent("payment.captured"), "evt_1")).status).toBe(200);
    const row = await payment();
    expect(row).toMatchObject({
      person_id: payer,
      razorpay_order_id: "order_1",
      amount: 3540000,
      currency: "INR",
      method: "upi",
      status: "captured",
      reference: A_REFERENCE,
      refunded_amount: 0,
    });
    expect(row?.vpa_hash).toBe(await saltedHash(LOCAL_SETTINGS.ipHashSalt, "rohit.m@okaxis"));
    expect(JSON.stringify(row)).not.toContain("okaxis");
  });

  it("gives each captured payment a reference of its own, which tells no one how many came before", async () => {
    await deliver(paymentEvent("payment.captured"), "evt_1");
    await deliver(paymentEvent("payment.captured", { id: "pay_2" }), "evt_2");
    const { results } = await env.DB.prepare("SELECT reference FROM payments ORDER BY razorpay_payment_id").all<{
      reference: string;
    }>();
    expect(results).toEqual([{ reference: A_REFERENCE }, { reference: A_REFERENCE }]);
    expect(results[0]?.reference).not.toBe(results[1]?.reference);
  });

  it("never moves a payment back: an authorization arriving after the capture changes nothing", async () => {
    await deliver(paymentEvent("payment.captured"), "evt_1");
    await deliver(paymentEvent("payment.authorized"), "evt_2");
    expect((await payment())?.status).toBe("captured");
  });

  it("lets a late authorization overtake a failure", async () => {
    await deliver(paymentEvent("payment.failed"), "evt_1");
    await deliver(paymentEvent("payment.authorized"), "evt_2");
    expect((await payment())?.status).toBe("authorized");
  });

  it("applies an event once, however often it is delivered", async () => {
    await deliver(paymentEvent("payment.captured"), "evt_1");
    await deliver(paymentEvent("payment.captured", { id: "pay_2" }), "evt_1");
    const { results } = await env.DB.prepare("SELECT razorpay_payment_id FROM payments").all();
    expect(results).toEqual([{ razorpay_payment_id: "pay_1" }]);
  });

  it("links no one when the number paid with is no one's", async () => {
    await deliver(paymentEvent("payment.captured"), "evt_1");
    expect((await payment())?.person_id).toBeNull();
  });
});

describe("Razorpay's webhook: refunds", () => {
  it("marks a payment partly, then fully, refunded as its refunds are processed", async () => {
    await deliver(paymentEvent("payment.captured"), "evt_1");
    await deliver(refundEvent("refund.created", 1000000), "evt_2");
    expect((await payment())?.status).toBe("captured");

    await deliver(refundEvent("refund.processed", 1000000), "evt_3");
    expect(await payment()).toMatchObject({ status: "partially_refunded", refunded_amount: 1000000 });

    await deliver(refundEvent("refund.processed", 2540000, "rfnd_2"), "evt_4");
    expect(await payment()).toMatchObject({ status: "refunded", refunded_amount: 3540000 });
    const refunds = await env.DB.prepare("SELECT status, speed FROM refunds ORDER BY amount").all();
    expect(refunds.results).toEqual([
      { status: "processed", speed: "normal" },
      { status: "processed", speed: "normal" },
    ]);
  });

  it("tries again later a refund of a payment not yet arrived that the event does not carry", async () => {
    const early = await deliver(refundEvent("refund.processed", 1000000), "evt_1");
    expect([early.status, early.retried]).toEqual([200, true]);
    await deliver(paymentEvent("payment.captured"), "evt_2");
    expect(await early.again()).toBe(false);
    expect((await payment())?.status).toBe("partially_refunded");
    // Razorpay sending it again finds it taken.
    expect((await deliver(refundEvent("refund.processed", 1000000), "evt_1")).retried).toBe(false);
  });

  it("records nothing from a payment that is not Razorpay's shape, and tries it again later", async () => {
    captureLogs();
    const response = await deliver(paymentEvent("payment.captured", { amount: undefined }), "evt_1");

    expect([response.status, response.retried]).toEqual([200, true]);
    expect(await payment()).toBeNull();
  });
});

// Each such refund was answered 409 for a day, and on a quiet day Razorpay could disable the whole webhook.
describe("Razorpay's webhook: a refund of a payment whose own events never reached us", () => {
  /** The payment as a refund's event carries it. */
  const refundedPayment = (overrides: Record<string, unknown> = {}) =>
    paymentEvent("payment.captured", { status: "refunded", captured: true, ...overrides }).payload.payment.entity;
  const seenEvents = () => env.DB.prepare("SELECT COUNT(*) AS n FROM razorpay_events").first<{ n: number }>();
  const alertsKept = async () => (await env.DB.prepare("SELECT key, link, count FROM alerts").all()).results;

  it("records the payment from the refund's event, then the refund, and tells ops once", async () => {
    const payer = await person("+919810000001");
    const created = await deliver(refundEvent("refund.created", 3540000, "rfnd_1", refundedPayment()), "evt_1");
    expect(created.status).toBe(200);
    expect(await payment()).toMatchObject({ person_id: payer, status: "captured", reference: A_REFERENCE });

    const processed = await deliver(refundEvent("refund.processed", 3540000, "rfnd_1", refundedPayment()), "evt_2");
    expect(processed.status).toBe(200);
    expect(await payment()).toMatchObject({ status: "refunded", refunded_amount: 3540000 });
    expect((await seenEvents())?.n).toBe(2);
    expect(await alertsKept()).toEqual([
      { key: "razorpay_refund_unheard:pay_1", link: `/clients/${payer}/payments`, count: 1 },
    ]);
  });

  it("gives no reference to a refunded payment that was never captured", async () => {
    const refund = refundEvent("refund.processed", 3540000, "rfnd_1", refundedPayment({ captured: false }));
    expect((await deliver(refund, "evt_1")).status).toBe(200);
    expect(await payment()).toMatchObject({ status: "refunded", reference: null, captured_at: null });
  });

  it("records nothing when the payment the event carries is another, and tries it again later", async () => {
    const refund = refundEvent("refund.processed", 3540000, "rfnd_1", refundedPayment({ id: "pay_other" }));
    expect((await deliver(refund, "evt_1")).retried).toBe(true);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM payments").first()).toEqual({ n: 0 });
    expect((await seenEvents())?.n).toBe(1);
    expect(await alertsKept()).toEqual([]);
  });
});

// A refund Razorpay failed was kept silently, and a late event moved it back to "created"; a second
// payment on one order was neither refunded nor told.
describe("Razorpay's webhook: a refund that fails, and an order paid twice", () => {
  const alertsKept = async () => (await env.DB.prepare("SELECT key, link FROM alerts ORDER BY key").all()).results;
  const refundStatus = (id: string) =>
    env.DB.prepare("SELECT status FROM refunds WHERE razorpay_refund_id = ?1").bind(id).first<string>("status");
  const toRefund = async () =>
    (await outstandingTasks(env.DB, NOW, TASK_SLA_HOURS)).tasks
      .filter((task) => task.group === "payment_to_refund")
      .map((task) => task.detail);

  it("keeps a failed refund failed whatever comes after, tells ops once, and lists the payment until a refund is made", async () => {
    const payer = await person("+919810000001");
    await deliver(paymentEvent("payment.captured"), "evt_1");
    await deliver(refundEvent("refund.created", 3540000), "evt_2");
    await deliver(refundEvent("refund.failed", 3540000), "evt_3");
    await deliver(refundEvent("refund.created", 3540000), "evt_4");

    expect(await refundStatus("rfnd_1")).toBe("failed");
    expect(await alertsKept()).toEqual([{ key: "refund_failed:rfnd_1", link: `/clients/${payer}/payments` }]);
    expect(await toRefund()).toEqual(["refund_failed 3540000 pay_1"]);

    await deliver(refundEvent("refund.processed", 3540000, "rfnd_2"), "evt_5");
    expect(await payment()).toMatchObject({ status: "refunded", refunded_amount: 3540000 });
    expect(await toRefund()).toEqual([]);
  });

  // A request made again after its refund failed is answered by Razorpay as made, so the failure itself is what tells.
  it.each([
    refundReceipt({ kind: "hold", holdId: "1" }),
    refundReceipt({ kind: "cancel", appointmentId: "1" }),
    refundReceipt({ kind: "no_show", why: "waived", appointmentId: "1" }),
    refundReceipt({ kind: "no_show", why: "charged", appointmentId: "1" }),
    refundReceipt({ kind: "no_show", why: "refunded on dispute", appointmentId: "1" }),
    refundReceipt({ kind: "payment", paymentId: "1" }),
    refundReceipt({ kind: "payment_part", key: "1" }),
    refundReceipt({ kind: "custom_order", orderId: "1" }),
    refundReceipt({ kind: "not_fitted", appointmentId: "1" }),
    refundReceipt({ kind: "add_on", key: "1" }),
  ])("tells ops of a refund that failed, and lists it, whatever it was for: %s", async (receipt) => {
    await person("+919810000001");
    await deliver(paymentEvent("payment.captured"), "evt_1");
    for (const event of ["refund.created", "refund.failed"]) {
      const { payload, ...rest } = refundEvent(event, 3540000);
      const refund = { entity: { ...payload.refund.entity, receipt } };
      await deliver({ ...rest, payload: { ...payload, refund } }, `evt_${event}`);
    }
    expect(await alertsKept()).toMatchObject([{ key: "refund_failed:rfnd_1" }]);
    expect(await toRefund()).toEqual(["refund_failed 3540000 pay_1"]);
  });

  it("keeps a part that failed to refund while another part, asked for before it failed, is on its way", async () => {
    await person("+919810000001");
    await deliver(paymentEvent("payment.captured"), "evt_1");
    await deliver(refundEvent("refund.created", 500000), "evt_2");
    await deliver(refundEvent("refund.created", 200000, "rfnd_2"), "evt_3");
    const at = (id: string, created: string) =>
      env.DB.prepare("UPDATE refunds SET created_at = ?2 WHERE razorpay_refund_id = ?1").bind(id, created).run();
    await at("rfnd_1", "2026-08-01T04:30:00.000Z");
    await at("rfnd_2", "2026-08-01T04:35:00.000Z");
    await deliver(refundEvent("refund.failed", 500000), "evt_4");
    expect(await toRefund()).toEqual(["refund_failed 500000 pay_1"]);
  });

  describe("made again in Razorpay before its failure is heard of", () => {
    /** Unix seconds, some minutes before the event is taken. */
    const before = (minutes: number) => NOW.getTime() / 1000 - minutes * 60;
    /** A refund made at one time, in an event Razorpay dates at another. */
    function refundAt(event: string, id: string, times: { made: number; said: number }, amount = 500000) {
      const { payload, ...rest } = refundEvent(event, amount, id);
      const entity = { ...payload.refund.entity, created_at: times.made };
      return { ...rest, payload: { ...payload, refund: { entity } }, created_at: times.said };
    }

    const said = async () =>
      (await env.DB.prepare("SELECT message FROM alerts ORDER BY key").all<{ message: string }>()).results.map(
        (alert) => alert.message,
      );
    const failed = (refund: string, amount: number) =>
      ALERT_WORDS.refund_failed({ refund, payment: "pay_1", amount, hasClient: true });

    beforeEach(async () => {
      await person("+919810000001");
      await deliver(paymentEvent("payment.captured"), "evt_1");
    });

    it("is not asked for twice, as the event says when the first failed", async () => {
      await deliver(refundAt("refund.created", "rfnd_2", { made: before(170), said: before(170) }), "evt_2");
      await deliver(refundAt("refund.failed", "rfnd_1", { made: before(200), said: before(180) }), "evt_3");
      expect(await toRefund()).toEqual([]);
      expect(await alertsKept()).toEqual([]);
    });

    it("still tells of another part that failed, once the first is made again before it is heard of", async () => {
      await deliver(refundAt("refund.failed", "rfnd_1", { made: before(200), said: before(180) }), "evt_2");
      await deliver(refundAt("refund.created", "rfnd_2", { made: before(170), said: before(170) }), "evt_3");
      await deliver(refundAt("refund.failed", "rfnd_3", { made: before(199), said: before(179) }, 300000), "evt_4");
      expect(await toRefund()).toEqual(["refund_failed 300000 pay_1"]);
      expect(await alertsKept()).toMatchObject([{ key: "refund_failed:rfnd_1" }, { key: "refund_failed:rfnd_3" }]);
    });

    it("still tells of another part that failed before the first did, heard of once the first is made again", async () => {
      await deliver(refundAt("refund.failed", "rfnd_1", { made: before(200), said: before(180) }), "evt_2");
      await deliver(refundAt("refund.created", "rfnd_2", { made: before(170), said: before(170) }), "evt_3");
      await deliver(refundAt("refund.failed", "rfnd_3", { made: before(199), said: before(181) }, 300000), "evt_4");
      expect(await toRefund()).toEqual(["refund_failed 300000 pay_1"]);
      expect(await alertsKept()).toMatchObject([{ key: "refund_failed:rfnd_1" }, { key: "refund_failed:rfnd_3" }]);
    });

    it("counts a refund once when the one that made it again fails too", async () => {
      await deliver(refundAt("refund.failed", "rfnd_1", { made: before(200), said: before(180) }), "evt_2");
      await deliver(refundAt("refund.failed", "rfnd_2", { made: before(170), said: before(160) }), "evt_3");
      expect(await toRefund()).toEqual(["refund_failed 500000 pay_1"]);
      await deliver(refundAt("refund.failed", "rfnd_3", { made: before(150), said: before(140) }, 300000), "evt_4");
      expect(await toRefund()).toEqual(["refund_failed 500000 pay_1"]);
      await deliver(refundAt("refund.processed", "rfnd_4", { made: before(130), said: before(120) }), "evt_5");
      expect(await toRefund()).toEqual([]);
    });

    it("asks for what a smaller refund since leaves to send in the task, and in the alert says only what failed", async () => {
      await deliver(refundAt("refund.created", "rfnd_2", { made: before(170), said: before(170) }, 300000), "evt_2");
      await deliver(refundAt("refund.failed", "rfnd_1", { made: before(200), said: before(180) }), "evt_3");
      expect(await toRefund()).toEqual(["refund_failed 200000 pay_1"]);
      expect(await said()).toEqual([failed("rfnd_1", 500000)]);
    });

    it("names in each alert only its own refund where two parts failed, and asks in the task for both", async () => {
      await deliver(refundAt("refund.failed", "rfnd_1", { made: before(200), said: before(180) }, 80000), "evt_2");
      await deliver(refundAt("refund.failed", "rfnd_2", { made: before(199), said: before(170) }, 50000), "evt_3");
      expect(await toRefund()).toEqual(["refund_failed 130000 pay_1"]);
      expect(await said()).toEqual([failed("rfnd_1", 80000), failed("rfnd_2", 50000)]);
    });

    it("tells ops of a cancel's refund that fails before the cancel's own record of it is kept", async () => {
      const payer = await person("+919810000002");
      await aVisit({ id: "visit-1", person_id: payer, status: "cancelled" });
      await env.DB.prepare(
        `INSERT INTO visit_changes (id, appointment_id, person_id, kind, notice, was_start, refund_amount, kept_amount,
           payment_id, created_at)
         SELECT 'change-1', 'visit-1', ?1, 'cancelled', 'free', ?2, p.amount, 0, p.id, ?2 FROM payments p`,
      )
        .bind(payer, NOW.toISOString())
        .run();
      await deliver(refundAt("refund.failed", "rfnd_1", { made: before(5), said: before(3) }, 3540000), "evt_2");
      expect(await alertsKept()).toMatchObject([{ key: "refund_failed:rfnd_1" }]);
      await env.DB.prepare("UPDATE visit_changes SET razorpay_refund_id = 'rfnd_1'").run();
      expect(await toRefund()).toEqual(["refund_failed 3540000 pay_1"]);
    });

    it("never asks for more than is left of the payment", async () => {
      await deliver(refundAt("refund.created", "rfnd_2", { made: before(170), said: before(170) }, 3000000), "evt_2");
      const whole = { made: before(200), said: before(200) };
      await deliver(refundAt("refund.failed", "rfnd_1", whole, 3540000), "evt_3");
      expect(await toRefund()).toEqual(["refund_failed 540000 pay_1"]);
    });

    it("is still owed where the event's time is only when the refund was made, which says nothing of its failure", async () => {
      await deliver(refundAt("refund.created", "rfnd_2", { made: before(170), said: before(170) }), "evt_2");
      await deliver(refundAt("refund.failed", "rfnd_1", { made: before(200), said: before(200) }), "evt_3");
      expect(await toRefund()).toEqual(["refund_failed 500000 pay_1"]);
    });
  });

  it("sends ops to Razorpay, not to a task, where the payment has no client, as no task lists it", async () => {
    await deliver(paymentEvent("payment.captured"), "evt_1");
    await deliver(refundEvent("refund.failed", 500000), "evt_2");
    expect(await toRefund()).toEqual([]);
    expect((await env.DB.prepare("SELECT message, link FROM alerts").all()).results).toEqual([
      {
        message: ALERT_WORDS.refund_failed({ refund: "rfnd_1", payment: "pay_1", amount: 500000, hasClient: false }),
        link: null,
      },
    ]);
  });

  it("keeps when a refund failed, whatever is heard of it after", async () => {
    await deliver(paymentEvent("payment.captured"), "evt_1");
    await deliver(refundEvent("refund.failed", 500000), "evt_2");
    const failedAt = "2026-08-01T06:30:00.000Z";
    const lastHeard = () => env.DB.prepare("SELECT updated_at FROM refunds").first<string>("updated_at");
    await env.DB.prepare("UPDATE refunds SET updated_at = ?1").bind(failedAt).run();
    await deliver(refundEvent("refund.created", 500000), "evt_3");
    await deliver(refundEvent("refund.failed", 500000), "evt_4");
    expect(await lastHeard()).toBe(failedAt);
    await deliver(refundEvent("refund.processed", 500000), "evt_5");
    expect(await lastHeard()).not.toBe(failedAt);
  });

  it("keeps a processed refund processed when a failure for it arrives late", async () => {
    await deliver(paymentEvent("payment.captured"), "evt_1");
    await deliver(refundEvent("refund.processed", 3540000), "evt_2");
    await deliver(refundEvent("refund.failed", 3540000), "evt_3");

    expect(await refundStatus("rfnd_1")).toBe("processed");
    expect(await alertsKept()).toEqual([]);
  });

  it("tells ops once of a second payment captured on the same order", async () => {
    const payer = await person("+919810000001");
    await deliver(paymentEvent("payment.captured"), "evt_1");
    await deliver(paymentEvent("payment.captured", { id: "pay_2" }), "evt_2");
    await deliver(paymentEvent("order.paid", { id: "pay_2" }), "evt_3");

    expect(await alertsKept()).toEqual([{ key: "second_capture:pay_2", link: `/clients/${payer}/payments` }]);
  });
});

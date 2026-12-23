// An add-on the technician takes off their visit under way (src/domain/money/add-on-taken-off.ts,
// src/routes/tech/jobs.add-ons.ts, docs/decisions/0431-add-ons.md): not yet agreed, it simply goes; its link not yet
// paid closes, at Razorpay too; paid by its link, or booked and paid with the visit, its money goes back in full, once.
// A visit closed as one that couldn't be serviced takes its add-ons with it (src/domain/money/visit-given-back.ts).
// Run with two add-ons, dye and Scalp care. NOW is Monday 21 September 2026, 12 noon in India. Every name, number and
// price here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { acceptOwnPatch } from "../../../src/domain/clients/own-patch.ts";
import { takeOffAddOn } from "../../../src/domain/money/add-on-taken-off.ts";
import { readPersonData } from "../../../src/domain/privacy/data-export.ts";
import { createLogger } from "../../../src/log.ts";
import { PaymentUnanswered, ProviderError } from "../../../src/providers/provider-error.ts";
import { createStubPayments, type StubPayments } from "../../../src/providers/payments/stub.ts";
import { aHold, aPayment } from "../fixtures/index.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { IMRAN, JOB, PERSON, working, type Working } from "../job-fixtures.ts";
import { openClientSession } from "../referrals/referral-grants-fixtures.ts";
import { addOnLinkPaid, addOnsSet, DYE, SCALP } from "./add-on-fixtures.ts";

let job: Working;
let payments: StubPayments;

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  payments = createStubPayments();
});

/** Imran's service visit under way, the two add-ons on sale, and those named added by him. */
async function theVisit(...added: string[]) {
  job = await working("service", { payments });
  await env.DB.prepare("UPDATE appointments SET tier = 'standard' WHERE id = ?1").bind(JOB).run();
  await addOnsSet(NOW);
  await job.workTo("checklist");
  for (const code of added) {
    expect((await job.post(`/api/tech/jobs/${JOB}/add-ons`, { code }, `event-add-${code}`)).status).toBe(201);
  }
}

/** The client agrees to the add-on in their app, at the price it was added at. */
async function theyAgree(code: string, price: number) {
  const app = appFor("local", fakeDependencies({ payments }), {}, "client");
  const headers = { Cookie: `mm_app=${await openClientSession(PERSON)}`, Origin: "https://maneman.test" };
  const path = `/api/me/add-ons/${JOB}/${code}/agree?price=${String(price)}`;
  expect((await request(app, path, { method: "POST", headers })).status).toBe(204);
}

/** The add-on's link paid by the client, as Razorpay's webhook would mark it; the payment it made. */
async function linkPaid(code: string, amount: number) {
  const paid = await aPayment({ appointment_id: JOB, person_id: PERSON, amount });
  await env.DB.prepare(
    "UPDATE payment_links SET paid_at = ?3, razorpay_payment_id = ?4 WHERE add_on_appointment_id = ?1 AND add_on = ?2",
  )
    .bind(JOB, code, NOW.toISOString(), paid.razorpay_payment_id)
    .run();
  return paid;
}

/** The add-on booked with the visit, at its price; amount 0 where a credit paid for it. */
async function booked(code: string, amount: number) {
  await env.DB.prepare(
    `INSERT INTO appointment_add_ons (appointment_id, add_on, added_at, added_from, minutes, amount, amount_ex_gst,
       gst_percent, agreed_at) VALUES (?1, ?2, ?3, 'booking', 30, ?4, ?4, 5, ?3)`,
  )
    .bind(JOB, code, NOW.toISOString(), amount)
    .run();
}

const takeOff = (code: string, visit = JOB) => job.remove(`/api/tech/jobs/${visit}/add-ons/${code}`);
const technicianSees = async () =>
  await (
    await job.get(`/api/tech/jobs/${JOB}/add-ons`)
  ).json<{ offered: { code: string }[]; added: { code: string }[] }>();
const removedAt = (code: string) =>
  env.DB.prepare("SELECT removed_at FROM appointment_add_ons WHERE appointment_id = ?1 AND add_on = ?2")
    .bind(JOB, code)
    .first<string | null>("removed_at");
const linkOf = (code: string) =>
  env.DB.prepare(
    "SELECT razorpay_link_id, cancelled_at FROM payment_links WHERE add_on_appointment_id = ?1 AND add_on = ?2",
  )
    .bind(JOB, code)
    .first<{ razorpay_link_id: string; cancelled_at: string | null }>();

describe("an add-on taken off", () => {
  it("not yet agreed goes from the visit, is not offered again, and leaves the other standing", async () => {
    await theVisit(DYE.code, SCALP.code);
    expect((await takeOff(DYE.code)).status).toBe(204);
    expect(await removedAt(DYE.code)).toBe(NOW.toISOString());
    const sees = await technicianSees();
    expect(sees.added.map((each) => each.code)).toEqual([SCALP.code]);
    expect(sees.offered).toEqual([]);
    expect(payments.made.cancelledLinks).toEqual([]);
    expect(payments.made.refunds).toEqual([]);
  });

  it("agreed with its link unpaid closes the link, here and at Razorpay", async () => {
    await theVisit(DYE.code, SCALP.code);
    await theyAgree(DYE.code, DYE.price.amount);
    await theyAgree(SCALP.code, SCALP.price.amount);
    expect((await takeOff(DYE.code)).status).toBe(204);
    const dye = await linkOf(DYE.code);
    expect(dye?.cancelled_at).toBe(NOW.toISOString());
    expect(payments.made.cancelledLinks).toEqual([dye?.razorpay_link_id]);
    expect((await linkOf(SCALP.code))?.cancelled_at).toBeNull();
    expect(payments.made.refunds).toEqual([]);
  });

  it("stays in the client's data export, with its price, when they agreed and when it came off", async () => {
    await theVisit(DYE.code, SCALP.code);
    await theyAgree(DYE.code, DYE.price.amount);
    expect((await takeOff(DYE.code)).status).toBe(204);
    const held = (await readPersonData(env.DB, env.BACKUPS, PERSON)) as { visit_add_ons: unknown[] };
    expect(held.visit_add_ons).toHaveLength(2);
    expect(held.visit_add_ons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: DYE.name, amount: DYE.price.amount, removed_at: NOW.toISOString() }),
        expect.objectContaining({ name: SCALP.name, amount: SCALP.price.amount, agreed_at: null, removed_at: null }),
      ]),
    );
    expect(held.visit_add_ons).toContainEqual(expect.objectContaining({ agreed_at: NOW.toISOString() }));
  });

  it("paid by its link is refunded in full, once however often it is tapped, the visit's own payment untouched", async () => {
    await theVisit(DYE.code);
    await aPayment({ appointment_id: JOB, person_id: PERSON, amount: 300_000 });
    await theyAgree(DYE.code, DYE.price.amount);
    const paid = await linkPaid(DYE.code, DYE.price.amount);
    expect((await takeOff(DYE.code)).status).toBe(204);
    expect((await takeOff(DYE.code)).status).toBe(204);
    expect(payments.made.refunds).toEqual([{ paymentId: paid.razorpay_payment_id, amount: DYE.price.amount }]);
    expect(payments.made.cancelledLinks).toEqual([]);
  });

  // Razorpay takes a receipt once, a refund it took and failed later included.
  it("goes back under a new receipt where ops' refund of it failed before, once, and is Finance's if that fails", async () => {
    await theVisit(DYE.code);
    await theyAgree(DYE.code, DYE.price.amount);
    const { id = "", razorpay_payment_id: paymentId = "" } = await linkPaid(DYE.code, DYE.price.amount);
    const refund = { paymentId, amount: DYE.price.amount };
    await payments.refund(paymentId, { amount: refund.amount, notes: {}, receipt: `p-${id}` });
    await env.DB.prepare(
      `INSERT INTO refunds (id, payment_id, razorpay_refund_id, amount, status, created_at, updated_at)
       VALUES ('refund-1', ?1, 'rfnd_first', ?2, 'failed', ?3, ?3)`,
    )
      .bind(id, refund.amount, new Date(NOW.getTime() - 60 * 60_000).toISOString())
      .run();

    expect((await Promise.all([takeOff(DYE.code), takeOff(DYE.code)])).map(({ status }) => status)).toEqual([204, 204]);
    expect(payments.made.refunds).toEqual([refund, refund]);

    await env.DB.prepare("UPDATE refunds SET status = 'failed', updated_at = ?1 WHERE id <> 'refund-1'")
      .bind(NOW.toISOString())
      .run();
    expect((await takeOff(DYE.code)).status).toBe(204);
    expect(payments.made.refunds).toHaveLength(2);
  });

  it("taken off by a tap that stopped before its money went back gives it back when tapped again", async () => {
    await theVisit(DYE.code, SCALP.code);
    await theyAgree(DYE.code, DYE.price.amount);
    await theyAgree(SCALP.code, SCALP.price.amount);
    const paid = await linkPaid(DYE.code, DYE.price.amount);
    // The first taps' writes landed, and nothing was asked of Razorpay after them.
    await env.DB.batch([
      env.DB.prepare("UPDATE appointment_add_ons SET removed_at = ?2 WHERE appointment_id = ?1").bind(
        JOB,
        NOW.toISOString(),
      ),
      env.DB.prepare("UPDATE payment_links SET cancelled_at = ?2 WHERE add_on = ?1").bind(
        SCALP.code,
        NOW.toISOString(),
      ),
    ]);
    expect((await takeOff(DYE.code)).status).toBe(204);
    expect((await takeOff(SCALP.code)).status).toBe(204);
    expect(payments.made.refunds).toEqual([{ paymentId: paid.razorpay_payment_id, amount: DYE.price.amount }]);
    expect(payments.made.cancelledLinks).toEqual([(await linkOf(SCALP.code))?.razorpay_link_id]);
    // Tapped once more, nothing goes twice.
    expect((await takeOff(SCALP.code)).status).toBe(204);
    expect(payments.made.cancelledLinks).toHaveLength(1);
  });

  it("paid by its link after it is read and before it is written is refunded in full all the same", async () => {
    const logs = captureLogs();
    await theVisit(DYE.code);
    await theyAgree(DYE.code, DYE.price.amount);
    let paidId = "";
    const paidFirst = new Proxy(env.DB, {
      get(db, key) {
        if (key !== "batch") return Reflect.get(db, key, db) as unknown;
        return async (statements: D1PreparedStatement[]) => {
          paidId = (await linkPaid(DYE.code, DYE.price.amount)).razorpay_payment_id ?? "";
          return db.batch(statements);
        };
      },
    });
    const asked = { technicianId: IMRAN, jobId: JOB, now: NOW, code: DYE.code };
    expect(await takeOffAddOn(paidFirst, { ...fakeDependencies({ payments }), log: createLogger() }, asked)).toBe(true);
    expect(payments.made.refunds).toEqual([{ paymentId: paidId, amount: DYE.price.amount }]);
    expect(payments.made.cancelledLinks).toEqual([]);
    const refunded = logs.lines().filter((line) => line.event === "add_on_refunded");
    expect(refunded).toMatchObject([{ appointment_id: JOB }]);
  });

  it("booked and paid with the visit gives back its own part of that payment, once", async () => {
    await theVisit();
    await booked(SCALP.code, SCALP.price.amount);
    const visit = await aPayment({ appointment_id: JOB, person_id: PERSON, amount: 300_000 + SCALP.price.amount });
    expect((await takeOff(SCALP.code)).status).toBe(204);
    expect((await takeOff(SCALP.code)).status).toBe(204);
    expect(payments.made.refunds).toEqual([{ paymentId: visit.razorpay_payment_id, amount: SCALP.price.amount }]);
  });

  it("booked under a code in percent gives back what was paid for it, its share of the code off", async () => {
    await theVisit();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO appointment_add_ons (appointment_id, add_on, added_at, added_from, minutes, amount, amount_ex_gst,
           gst_percent, agreed_at) VALUES (?1, ?2, ?3, 'booking', 30, ?4, ?5, 5, ?3)`,
      ).bind(JOB, DYE.code, NOW.toISOString(), DYE.price.amount, DYE.price.amount_ex_gst),
      env.DB.prepare(
        `INSERT INTO discount_codes (id, code, kind, value, covers_first_fit, covers_service, covers_replacement,
           once_per_client, created_by, created_at)
         VALUES ('TENOFF', 'TENOFF', 'percent', 10, 1, 1, 1, 0, 'ops@example.test', ?1)`,
      ).bind(NOW.toISOString()),
      env.DB.prepare(
        `INSERT INTO discount_code_uses (id, code_id, person_id, appointment_id, given_by, given_by_id, created_at)
         VALUES ('u1', 'TENOFF', ?1, ?2, 'technician', ?3, ?4)`,
      ).bind(PERSON, JOB, IMRAN, NOW.toISOString()),
    ]);
    const visit = await aPayment({ appointment_id: JOB, person_id: PERSON, amount: 270_000 + 72_000 });
    expect((await takeOff(DYE.code)).status).toBe(204);
    // 10% off Rs. 761.90 before GST is Rs. 76; Rs. 685.90 with 5% GST comes to Rs. 720.
    expect(payments.made.refunds).toEqual([{ paymentId: visit.razorpay_payment_id, amount: 72_000 }]);
  });

  /** Dye and Scalp care booked with the visit under 10% off, Rs. 250 before GST at most. */
  async function bookedUnderCap() {
    await theVisit();
    const addOn = env.DB.prepare(
      `INSERT INTO appointment_add_ons (appointment_id, add_on, added_at, added_from, minutes, amount, amount_ex_gst,
         gst_percent, agreed_at) VALUES (?1, ?2, ?3, 'booking', 30, ?4, ?5, 5, ?3)`,
    );
    const at = NOW.toISOString();
    await env.DB.batch([
      ...[DYE, SCALP].map(({ code, price }) => addOn.bind(JOB, code, at, price.amount, price.amount_ex_gst)),
      env.DB.prepare(
        `INSERT INTO discount_codes (id, code, kind, value, cap, covers_first_fit, covers_service, covers_replacement,
           once_per_client, created_by, created_at)
         VALUES ('CAPPED', 'CAPPED', 'percent', 10, 25000, 1, 1, 1, 0, 'ops@example.test', ?1)`,
      ).bind(at),
      env.DB.prepare(
        `INSERT INTO discount_code_uses (id, code_id, person_id, appointment_id, given_by, given_by_id, created_at)
         VALUES ('u1', 'CAPPED', ?1, ?2, 'technician', ?3, ?4)`,
      ).bind(PERSON, JOB, IMRAN, at),
    ]);
  }

  it("booked under a capped code in percent gives back what the visit's price falls by without it, each in turn", async () => {
    await bookedUnderCap();
    // Rs. 2,100 with both comes to Rs. 3,400, less the code's most, Rs. 250 before GST: Rs. 3,137, the half rupee theirs.
    const visit = await aPayment({ appointment_id: JOB, person_id: PERSON, amount: 313_700 });
    expect((await takeOff(DYE.code)).status).toBe(204);
    expect((await takeOff(SCALP.code)).status).toBe(204);
    // Without dye it is Rs. 2,340, and with neither Rs. 1,890, what the visit alone costs under the code.
    expect(payments.made.refunds).toEqual([
      { paymentId: visit.razorpay_payment_id, amount: 79_700 },
      { paymentId: visit.razorpay_payment_id, amount: 45_000 },
    ]);
  });

  it("booked with another under a capped code and taken off at the same moment, gives back what both came to and no more", async () => {
    await bookedUnderCap();
    await aPayment({ appointment_id: JOB, person_id: PERSON, amount: 313_700 });
    const both = () => Promise.all([takeOff(DYE.code), takeOff(SCALP.code)]);
    expect((await both()).map((answer) => answer.status)).toEqual([204, 204]);
    const given = () => payments.made.refunds.reduce((sum, refund) => sum + refund.amount, 0);
    // With neither, the visit is Rs. 1,890 of the Rs. 3,137.
    expect(given()).toBe(124_700);
    await both();
    expect(given()).toBe(124_700);
  });

  it("booked with another under a capped code on a visit not yet paid, lowers what is asked for by what both came to", async () => {
    await bookedUnderCap();
    await aHold({
      ...{ person_id: PERSON, technician_id: IMRAN, state: "booked", appointment_id: JOB, pay_at_visit: 1 },
      ...{ amount: 313_700, amount_ex_gst: 298_762, gst_percent: 5 },
    });
    await Promise.all([takeOff(DYE.code), takeOff(SCALP.code)]);
    const asked = await env.DB.prepare("SELECT amount FROM slot_holds WHERE appointment_id = ?1").bind(JOB).first();
    expect(asked).toEqual({ amount: 189_000 });
  });

  it("booked with a consultation and fit gives back what the fit's payment took for it, at the hair system chosen", async () => {
    job = await working("first_fit", { payments });
    await addOnsSet(NOW);
    await job.workTo("checklist");
    await env.DB.batch([
      env.DB.prepare("UPDATE appointments SET tier = 'standard', one_visit = 'booked' WHERE id = ?1").bind(JOB),
      env.DB.prepare(
        `INSERT OR IGNORE INTO services (kind, tier, name, minutes, sort, updated_by, updated_at)
         VALUES ('first_fit', 'natural', 'Mane Man Natural', 120, 1, 'ops@example.test', ?1)`,
      ).bind(NOW.toISOString()),
      env.DB.prepare(
        `INSERT INTO price_book (item, tier, amount_ex_gst, gst_percent, valid_from)
         VALUES ('add_on:dye:first_fit', 'natural', 100000, 5, '2026-01-01')`,
      ),
      env.DB.prepare(
        `INSERT INTO fit_approvals (appointment_id, tier, state, asks, asked_at, paid_at, updated_at)
         VALUES (?1, 'natural', 'paid', 1, ?2, ?2, ?2)`,
      ).bind(JOB, NOW.toISOString()),
    ]);
    await booked(DYE.code, DYE.price.amount);
    const fit = await aPayment({ appointment_id: JOB, person_id: PERSON, amount: 4_000_000 + 105_000 });
    expect((await takeOff(DYE.code)).status).toBe(204);
    expect(payments.made.refunds).toEqual([{ paymentId: fit.razorpay_payment_id, amount: 105_000 }]);
  });

  it("booked with a visit paid at the visit and not yet paid takes its price off what is asked for there", async () => {
    await theVisit();
    const whole = 300_000 + SCALP.price.amount;
    await aHold({
      ...{ person_id: PERSON, technician_id: IMRAN, state: "booked", appointment_id: JOB, pay_at_visit: 1 },
      ...{ amount: whole, amount_ex_gst: 285_714 + SCALP.price.amount_ex_gst, gst_percent: 5 },
    });
    await booked(SCALP.code, SCALP.price.amount);
    expect((await takeOff(SCALP.code)).status).toBe(204);
    const hold = await env.DB.prepare("SELECT amount, amount_ex_gst FROM slot_holds WHERE appointment_id = ?1")
      .bind(JOB)
      .first<{ amount: number; amount_ex_gst: number }>();
    expect(hold).toEqual({ amount: 300_000, amount_ex_gst: 285_714 + SCALP.price.amount_ex_gst - 47_619 });
    expect(payments.made.refunds).toEqual([]);
  });

  it("booked with a visit paid at the visit takes its price off once where two take-offs land in one moment", async () => {
    await theVisit();
    const whole = 300_000 + SCALP.price.amount;
    await aHold({
      ...{ person_id: PERSON, technician_id: IMRAN, state: "booked", appointment_id: JOB, pay_at_visit: 1 },
      ...{ amount: whole, amount_ex_gst: 285_714 + SCALP.price.amount_ex_gst, gst_percent: 5 },
    });
    await booked(SCALP.code, SCALP.price.amount);
    const asked = { technicianId: IMRAN, jobId: JOB, now: NOW, code: SCALP.code };
    const deps = { ...fakeDependencies({ payments }), log: createLogger() };
    let first = true;
    // The other take-off, read at the same moment, is written between this one's read and its write.
    const otherBetween = new Proxy(env.DB, {
      get(db, key) {
        if (key !== "batch") return Reflect.get(db, key, db) as unknown;
        return async (statements: D1PreparedStatement[]) => {
          if (first) await takeOffAddOn(env.DB, deps, asked);
          first = false;
          return db.batch(statements);
        };
      },
    });
    expect(await takeOffAddOn(otherBetween, deps, asked)).toBe(true);
    const hold = await env.DB.prepare("SELECT amount FROM slot_holds WHERE appointment_id = ?1")
      .bind(JOB)
      .first<number>("amount");
    expect(hold).toBe(300_000);
  });

  it("booked with a visit paid at the visit, brought to nothing, leaves nothing to collect there", async () => {
    // A code of a fixed amount bigger than the visit: Rs. 100 left to pay, of which the add-on's part was more.
    await theVisit();
    await aHold({
      ...{ person_id: PERSON, technician_id: IMRAN, state: "booked", appointment_id: JOB, pay_at_visit: 1 },
      ...{ amount: 10_000, amount_ex_gst: 9_524, gst_percent: 5 },
    });
    await booked(SCALP.code, SCALP.price.amount);
    expect((await takeOff(SCALP.code)).status).toBe(204);
    const hold = await env.DB.prepare("SELECT amount, pay_at_visit FROM slot_holds WHERE appointment_id = ?1")
      .bind(JOB)
      .first<{ amount: number; pay_at_visit: number }>();
    expect(hold).toEqual({ amount: 0, pay_at_visit: 0 });
    expect(payments.made.refunds).toEqual([]);
  });

  it("booked on a credit gives nothing back", async () => {
    await theVisit();
    await aHold({ person_id: PERSON, technician_id: IMRAN, state: "booked", appointment_id: JOB, use_credit: 1 });
    await booked(DYE.code, 0);
    await aPayment({ appointment_id: JOB, person_id: PERSON, amount: 300_000 });
    expect((await takeOff(DYE.code)).status).toBe(204);
    expect(payments.made.refunds).toEqual([]);
  });

  it("is left to ops, told once, where Razorpay refuses the refund", async () => {
    await theVisit(DYE.code);
    await theyAgree(DYE.code, DYE.price.amount);
    await linkPaid(DYE.code, DYE.price.amount);
    vi.spyOn(payments, "refund").mockRejectedValue(new ProviderError(400, "BAD_REQUEST_ERROR", "refused"));
    expect((await takeOff(DYE.code)).status).toBe(204);
    expect(await removedAt(DYE.code)).toBe(NOW.toISOString());
    expect(job.deps.alerts).toHaveLength(1);
    expect(job.deps.alerts[0]).toContain("dye at visit");
  });

  const openAlerts = async () =>
    (await env.DB.prepare("SELECT key, unanswered, count FROM alerts WHERE resolved_at IS NULL").all()).results;

  // Razorpay may refuse a payment already refunded before it reads the receipt.
  it("stays one to check where a tap made again is refused after one with no answer", async () => {
    await theVisit(DYE.code);
    await theyAgree(DYE.code, DYE.price.amount);
    const { id = "" } = await linkPaid(DYE.code, DYE.price.amount);
    const refund = vi.spyOn(payments, "refund");
    refund.mockRejectedValue(new PaymentUnanswered("refund", new Error("The operation timed out.")));
    expect((await takeOff(DYE.code)).status).toBe(204);
    refund.mockRejectedValue(new ProviderError(400, "BAD_REQUEST_ERROR", "fully refunded already"));
    expect((await takeOff(DYE.code)).status).toBe(204);
    const key = `add_on_refund:p-${id}`;
    expect(await openAlerts()).toEqual([{ key, unanswered: 1, count: 2 }]);

    // Ops looked and closed it, so a refusal since is one, however often it is said.
    await env.DB.prepare("UPDATE alerts SET resolved_at = ?1").bind(NOW.toISOString()).run();
    expect((await takeOff(DYE.code)).status).toBe(204);
    expect((await takeOff(DYE.code)).status).toBe(204);
    expect(await openAlerts()).toEqual([{ key, unanswered: 0, count: 2 }]);
  });

  it("is one to check where ops' own refund of it had no answer and this one is refused", async () => {
    await theVisit(DYE.code);
    await theyAgree(DYE.code, DYE.price.amount);
    const { id = "" } = await linkPaid(DYE.code, DYE.price.amount);
    await env.DB.prepare(
      `INSERT INTO refund_asks (drawer_key, payment_id, amount, receipt, asked_at, ended_at, unanswered)
       VALUES ('drawer-1', ?1, ?2, 'p-' || ?1, ?3, ?3, 1)`,
    )
      .bind(id, DYE.price.amount, NOW.toISOString())
      .run();
    vi.spyOn(payments, "refund").mockRejectedValue(new ProviderError(400, "BAD_REQUEST_ERROR", "refunded already"));
    expect((await takeOff(DYE.code)).status).toBe(204);
    expect(await openAlerts()).toEqual([{ key: `add_on_refund:p-${id}`, unanswered: 1, count: 1 }]);
  });
});

describe("an add-on's link paid after it was taken off", () => {
  it("is refunded in full, as Razorpay's word of the payment lands", async () => {
    await theVisit(DYE.code);
    await theyAgree(DYE.code, DYE.price.amount);
    // Taken off while Razorpay would not close its link.
    await env.DB.prepare("UPDATE appointment_add_ons SET removed_at = ?2 WHERE appointment_id = ?1")
      .bind(JOB, NOW.toISOString())
      .run();
    expect((await addOnLinkPaid(payments, { visit: JOB, code: DYE.code, payment: "pay_dye_late" })).status).toBe(200);
    expect(payments.made.refunds).toEqual([{ paymentId: "pay_dye_late", amount: DYE.price.amount }]);
  });
});

describe("a service of their own patch that can't be serviced", () => {
  it("leaves ops an alert on the client's payments where Razorpay won't close an add-on's unpaid link", async () => {
    job = await working("service", { payments });
    await env.DB.prepare("UPDATE appointments SET tier = 'own_patch' WHERE id = ?1").bind(JOB).run();
    await addOnsSet(NOW);
    await acceptOwnPatch(env.DB, { personId: PERSON, wording: "2026-12-20", now: NOW });
    await job.workTo("checklist");
    expect((await job.post(`/api/tech/jobs/${JOB}/add-ons`, { code: SCALP.code }, "event-add-scalp")).status).toBe(201);
    await theyAgree(SCALP.code, SCALP.price.amount);
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO photo_sets (id, appointment_id, phase, created_at) VALUES ('ps1', ?1, 'after', ?2)",
      ).bind(JOB, NOW.toISOString()),
      env.DB.prepare(
        `INSERT INTO photos (id, photo_set_id, angle, r2_key, content_type, bytes, taken_at, created_at)
         VALUES ('ph1', 'ps1', 'hair', 'photos/ph1.jpg', 'image/jpeg', 10, ?1, ?1)`,
      ).bind(NOW.toISOString()),
    ]);
    payments.cancelPaymentLink = () => Promise.reject(new ProviderError(503, "http_503", "Razorpay is down"));
    const close = { outcome: "partial", reason: "cannot_service", cannot_service: true };
    expect((await job.post(`/api/tech/jobs/${JOB}/outcome`, close, "event-outcome-01")).status).toBe(202);

    const alert = await env.DB.prepare("SELECT link FROM alerts WHERE key LIKE 'unserviced_link:%'").first<string>(
      "link",
    );
    expect(alert).toContain(PERSON);
  });

  it("gives back each add-on's link apart from the visit's own payment, closes one unpaid, and drops both, once", async () => {
    job = await working("service", { payments });
    await env.DB.prepare("UPDATE appointments SET tier = 'own_patch' WHERE id = ?1").bind(JOB).run();
    await addOnsSet(NOW);
    await acceptOwnPatch(env.DB, { personId: PERSON, wording: "2026-12-20", now: NOW });
    await job.workTo("checklist");
    for (const code of [DYE.code, SCALP.code]) {
      expect((await job.post(`/api/tech/jobs/${JOB}/add-ons`, { code }, `event-add-${code}`)).status).toBe(201);
      await theyAgree(code, (code === DYE.code ? DYE : SCALP).price.amount);
    }
    const dye = await linkPaid(DYE.code, DYE.price.amount);
    // The visit's own payment came after dye's, so only telling the two apart picks the right one.
    const visit = { razorpay_payment_id: "pay_own_1", kind: "visit", created_at: "2026-09-21T07:00:00.000Z" } as const;
    await aPayment({ ...visit, appointment_id: JOB, person_id: PERSON, amount: 120_000 });
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO photo_sets (id, appointment_id, phase, created_at) VALUES ('ps1', ?1, 'after', ?2)",
      ).bind(JOB, NOW.toISOString()),
      env.DB.prepare(
        `INSERT INTO photos (id, photo_set_id, angle, r2_key, content_type, bytes, taken_at, created_at)
         VALUES ('ph1', 'ps1', 'hair', 'photos/ph1.jpg', 'image/jpeg', 10, ?1, ?1)`,
      ).bind(NOW.toISOString()),
    ]);
    const close = { outcome: "partial", reason: "cannot_service", cannot_service: true };
    expect((await job.post(`/api/tech/jobs/${JOB}/outcome`, close, "event-outcome-01")).status).toBe(202);
    expect((await job.post(`/api/tech/jobs/${JOB}/outcome`, close, "event-outcome-01")).status).toBe(202);

    expect(payments.made.refunds).toEqual([
      { paymentId: dye.razorpay_payment_id, amount: DYE.price.amount },
      { paymentId: "pay_own_1", amount: 120_000 },
    ]);
    const scalp = await linkOf(SCALP.code);
    expect(scalp?.cancelled_at).toBe(NOW.toISOString());
    expect(payments.made.cancelledLinks).toEqual([scalp?.razorpay_link_id]);
    expect([await removedAt(DYE.code), await removedAt(SCALP.code)]).toEqual([NOW.toISOString(), NOW.toISOString()]);
  });
});

describe("taking an add-on off is refused", () => {
  it("for one not on the visit, another visit, a closed visit, and a malformed code", async () => {
    await theVisit(DYE.code);
    expect((await takeOff(SCALP.code)).status).toBe(404);
    expect((await takeOff(DYE.code, "33333333-3333-4333-8333-333333333333")).status).toBe(404);
    expect((await takeOff("Dye!")).status).toBe(400);
    await env.DB.prepare("UPDATE appointments SET status = 'completed' WHERE id = ?1").bind(JOB).run();
    expect((await takeOff(DYE.code)).status).toBe(404);
    expect(await removedAt(DYE.code)).toBeNull();
  });

  it("where the visit closes after it is read and before it is written, leaving the add-on and its money", async () => {
    await theVisit(DYE.code);
    await theyAgree(DYE.code, DYE.price.amount);
    await linkPaid(DYE.code, DYE.price.amount);
    const closesFirst = new Proxy(env.DB, {
      get(db, key) {
        if (key !== "batch") return Reflect.get(db, key, db) as unknown;
        return async (statements: D1PreparedStatement[]) => {
          await db.prepare("UPDATE appointments SET status = 'completed' WHERE id = ?1").bind(JOB).run();
          return db.batch(statements);
        };
      },
    });
    const asked = { technicianId: IMRAN, jobId: JOB, now: NOW, code: DYE.code };
    expect(await takeOffAddOn(closesFirst, { ...fakeDependencies({ payments }), log: createLogger() }, asked)).toBe(
      false,
    );
    expect(await removedAt(DYE.code)).toBeNull();
    expect(payments.made.refunds).toEqual([]);
  });
});

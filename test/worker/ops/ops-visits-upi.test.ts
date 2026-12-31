// A paid visit ops book while online payment is off: booked at once, paid by UPI at the visit, and recorded by ops
// once the money reaches the account (docs/decisions/0209-paid-at-the-visit-by-upi.md).

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { clientInboxOf } from "../../../src/domain/clients/app-alerts.ts";
import { composeVisitMessage } from "../../../src/domain/messages/visit-message-text.ts";
import { askRefund } from "../../../src/domain/money/refunds.ts";
import { composeUpiReceived, recordUpiPayment } from "../../../src/domain/money/upi-payments.ts";
import { recordCustomOrderPayment } from "../../../src/domain/money/custom-order-payments.ts";
import { outstandingTasks } from "../../../src/domain/ops/tasks.ts";
import { indiaDate } from "../../../src/lib/india-time.ts";
import { TASK_SLA_HOURS } from "../../../src/policy/tasks.ts";
import { createLogger } from "../../../src/log.ts";
import { createPaymentsProvider } from "../../../src/providers/payments/index.ts";
import { createStubPayments } from "../../../src/providers/payments/stub.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import {
  aCustomOrder,
  aGenericFirstFit,
  aPayment,
  aPaymentLink,
  aPerson,
  aVisit,
  aPackage,
} from "../fixtures/index.ts";
import { AT, nextSerial, writeRow } from "../fixtures/rows.ts";
import { IMRAN, NATURAL, ROHIT, bindings, rohit, technician } from "./ops-visits-fixtures.ts";

/** The console where no payment can be taken online: PAYMENTS_PROVIDER is none. */
const offline = () =>
  appFor(
    "local",
    { ...fakeDependencies(), payments: createPaymentsProvider("none", null, { fetch, log: createLogger() }) },
    {},
    "ops",
  );

const post = (path: string, body: object) =>
  request(
    offline(),
    path,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://maneman.test" },
      body: JSON.stringify(body),
    },
    bindings(),
  );

const bookFit = () =>
  post("/api/visits", { client: ROHIT, kind: "first_fit", tier: NATURAL.tier, date: "2026-09-25", window: "morning" });

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await aGenericFirstFit();
  await technician(IMRAN, "Imran Qureshi", "IQ");
  await aPackage({ code: NATURAL.tier, name: NATURAL.name, firstFit: NATURAL.amount, validFrom: "2026-09-01" });
  await rohit("consulted");
});

describe("a paid visit booked while online payment is off", () => {
  it("is booked at once, to be paid by UPI at the visit, with nothing kept for a late change or a no-show", async () => {
    const answer = await bookFit();
    expect(await answer.json()).toMatchObject({ outcome: "booked", link: null });
    expect(answer.status).toBe(201);
    const hold = await env.DB.prepare(
      "SELECT pay_at_visit, pay_by_link, late_change_charge, no_show_charge, appointment_id FROM slot_holds",
    ).first<{ appointment_id: string }>();
    expect(hold).toMatchObject({
      pay_at_visit: 1,
      pay_by_link: 0,
      late_change_charge: "nothing",
      no_show_charge: "nothing",
    });

    const told = await composeVisitMessage(env.DB, "payment_receipt", hold?.appointment_id ?? "", ROHIT);
    expect(told).toMatchObject({ template: "visit_booked_at_visit_v1" });
    expect("params" in told ? told.params[5] : null).toBe(`Rs. ${(NATURAL.amount / 100).toLocaleString("en-IN")}`);
  });

  it("takes a custom piece to fit off the board as the fit is booked, by who booked it, and no one else's", async () => {
    const heldFor = async (person: string) => {
      const { id: order = "" } = await aCustomOrder({ person_id: person });
      const serial = nextSerial();
      const unit = {
        code: `MM-TST-${String(serial).padStart(7, "0")}-K`,
        serial,
        consumable_code: "custom_order_piece",
      };
      const held = { state: "held", place: "central", custom_order_id: order, labelled_at: AT, moved_at: AT };
      await writeRow("stock_units", { id: crypto.randomUUID(), ...unit, ...held }, {});
      return order;
    };
    const theirs = await heldFor(ROHIT);
    const other = await heldFor((await aPerson({ name: "Kabir Sood" })).id ?? "");
    const toFit = async () =>
      (await outstandingTasks(env.DB, NOW, TASK_SLA_HOURS)).tasks
        .filter((task) => task.group === "custom_piece_to_fit")
        .map((task) => task.id)
        .sort();
    expect(await toFit()).toEqual([theirs, other].sort());

    expect((await bookFit()).status).toBe(201);

    expect(await toFit()).toEqual([other]);
    const exits = await env.DB.prepare(
      "SELECT task_group, subject_id, person_id, how, closed_by FROM task_exits",
    ).all();
    expect(exits.results.filter((exit) => exit.task_group === "custom_piece_to_fit")).toEqual([
      {
        ...{ task_group: "custom_piece_to_fit", subject_id: theirs, person_id: ROHIT },
        ...{ how: "visit_booked", closed_by: "ops@localhost" },
      },
    ]);
    expect(exits.results.filter((exit) => exit.person_id !== ROHIT)).toEqual([]);
  });

  it("is recorded paid by its UTR, once, with a reference and the client's receipt", async () => {
    await bookFit();
    const visit = (await env.DB.prepare("SELECT appointment_id FROM slot_holds").first<string>("appointment_id")) ?? "";

    const paid = await post(`/api/visits/${visit}/upi-payment`, { utr: "412345678901" });
    expect(paid.status).toBe(200);
    const { payment_id: paymentId } = await paid.json<{ payment_id: string }>();
    const payment = await env.DB.prepare(
      "SELECT razorpay_payment_id, method, status, amount, reference IS NOT NULL AS referenced FROM payments WHERE id = ?1",
    )
      .bind(paymentId)
      .first();
    expect(payment).toEqual({
      razorpay_payment_id: "upi:412345678901",
      method: "upi",
      status: "captured",
      amount: NATURAL.amount,
      referenced: 1,
    });
    expect(await composeUpiReceived(env.DB, paymentId, ROHIT)).toMatchObject({ template: "upi_received_v1" });
    const receipts = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM outbound_messages WHERE kind = 'upi_received' AND subject_id = ?1",
    )
      .bind(paymentId)
      .first();
    expect(receipts).toEqual({ n: 1 });
    // Its alert in the client's app names the visit paid for (docs/decisions/0255-client-alerts-and-push.md).
    expect(await clientInboxOf(env.DB, ROHIT, NOW)).toContainEqual(
      expect.objectContaining({ kind: "upi_received", visit_id: visit }),
    );

    const again = await post(`/api/visits/${visit}/upi-payment`, { utr: "412345678902" });
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ error: { code: "already_paid" } });
  });

  it("takes the UPI to record off the board once recorded, by whoever recorded it", async () => {
    await bookFit();
    const visit = (await env.DB.prepare("SELECT appointment_id FROM slot_holds").first<string>("appointment_id")) ?? "";
    await env.DB.prepare("UPDATE appointments SET status = 'completed' WHERE id = ?1").bind(visit).run();

    expect((await post(`/api/visits/${visit}/upi-payment`, { utr: "412345678921" })).status).toBe(200);
    const exits = await env.DB.prepare(
      "SELECT task_group, subject_id, person_id, how, closed_by FROM task_exits",
    ).all();
    expect(exits.results).toEqual([
      {
        task_group: "upi_due",
        subject_id: visit,
        person_id: ROHIT,
        how: "payment_recorded",
        closed_by: "ops@localhost",
      },
    ]);
  });

  it("is refunded by UPI from the bank, not through Razorpay: the console's refund is refused with that said", async () => {
    await bookFit();
    const visit = (await env.DB.prepare("SELECT appointment_id FROM slot_holds").first<string>("appointment_id")) ?? "";
    const paid = await post(`/api/visits/${visit}/upi-payment`, { utr: "412345678901" });
    const { payment_id: paymentId } = await paid.json<{ payment_id: string }>();

    const refund = await post(`/api/payments/${paymentId}/refund`, { reason: "Asked for it back" });
    expect(refund.status).toBe(409);
    expect(await refund.json()).toMatchObject({ error: { code: "paid_by_upi" } });
  });

  it("refuses a UTR already recorded, by UPI or for a custom order, and a visit not paid at the visit", async () => {
    await bookFit();
    const visit = (await env.DB.prepare("SELECT appointment_id FROM slot_holds").first<string>("appointment_id")) ?? "";
    await aPayment({ person_id: ROHIT, razorpay_payment_id: "upi:412345678901", amount: 100 });
    const used = await post(`/api/visits/${visit}/upi-payment`, { utr: "412345678901" });
    expect(await used.json()).toMatchObject({ error: { code: "reference_used" } });
    // A custom order's payment recorded by hand under the same reference is the same money too.
    await aPayment({ person_id: ROHIT, razorpay_payment_id: "manual:412345678904", amount: 100 });
    const usedByHand = await post(`/api/visits/${visit}/upi-payment`, { utr: "412345678904" });
    expect(await usedByHand.json()).toMatchObject({ error: { code: "reference_used" } });

    await env.DB.prepare("UPDATE slot_holds SET pay_at_visit = 0").run();
    const notDue = await post(`/api/visits/${visit}/upi-payment`, { utr: "412345678903" });
    expect(await notDue.json()).toMatchObject({ error: { code: "not_due" } });
  });

  it("is paid for once where two people record it at the same moment, each under a reference of its own", async () => {
    await bookFit();
    const visit = (await env.DB.prepare("SELECT appointment_id FROM slot_holds").first<string>("appointment_id")) ?? "";
    const record = (db: D1Database, utr: string) =>
      recordUpiPayment(
        db,
        { visitId: visit, utr },
        { actor: { kind: "staff", id: "ops@localhost" }, requestId: utr, now: NOW },
      );
    // The other's lands once this one has looked and before it writes.
    const overtaken = {
      prepare: (sql: string) => env.DB.prepare(sql),
      batch: async (writes: D1PreparedStatement[]) => {
        expect(await record(env.DB, "412345678941")).toMatchObject({ kind: "recorded" });
        return env.DB.batch(writes);
      },
    } as unknown as D1Database;
    expect(await record(overtaken, "412345678942")).toEqual({ kind: "already_paid" });
    const count = (sql: string) => env.DB.prepare(`SELECT COUNT(*) AS n FROM ${sql}`).first<number>("n");
    expect(await count("payments WHERE razorpay_payment_id LIKE 'upi:%'")).toBe(1);
    expect(await count("outbound_messages WHERE kind = 'upi_received'")).toBe(1);
    expect(await count("audit_log WHERE action = 'payment.upi_record'")).toBe(1);
  });

  it.each([
    ["the visit's", false],
    ["the custom order's", true],
  ])("stores a UTR once where a custom order's payment by hand comes at the same moment, %s first", async (_, flip) => {
    await bookFit();
    const visit = (await env.DB.prepare("SELECT appointment_id FROM slot_holds").first<string>("appointment_id")) ?? "";
    const { id: order = "" } = await aCustomOrder({ person_id: ROHIT, state: "awaiting_payment" });
    const written = { actor: { kind: "staff", id: "ops@localhost" }, requestId: "same-utr", now: NOW } as const;
    const atVisit = () => recordUpiPayment(env.DB, { visitId: visit, utr: "412345678931" }, written);
    const byHand = () =>
      recordCustomOrderPayment(
        env.DB,
        { orderId: order, amount: 3_000_000, method: "upi", reference: "412345678931", paidOn: indiaDate(NOW) },
        written,
      );
    const answers = await Promise.all(flip ? [byHand(), atVisit()] : [atVisit(), byHand()]);
    expect(answers.map((each) => each.kind).sort()).toEqual(["recorded", "reference_used"]);
    const stored = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM payments WHERE razorpay_payment_id LIKE '%:412345678931'",
    ).first<number>("n");
    expect(stored).toBe(1);
  });
});

describe("a one visit fitted whose link was never paid", () => {
  it("is settled by a UPI payment under its UTR, which pays the link so nobody asks for it again", async () => {
    const { id: fitted = "" } = await aVisit({
      person_id: ROHIT,
      type: "first_fit",
      status: "completed",
      one_visit: "fitted",
    });
    await aPaymentLink({ appointment_id: fitted, refused_at: NOW.toISOString(), short_url: null, sent_at: null });

    const paid = await post(`/api/visits/${fitted}/upi-payment`, { utr: "412345678911" });
    expect(paid.status).toBe(200);
    const payment = await env.DB.prepare("SELECT amount, razorpay_payment_id FROM payments WHERE appointment_id = ?1")
      .bind(fitted)
      .first();
    expect(payment).toEqual({ amount: 3_200_000, razorpay_payment_id: "upi:412345678911" });
    const link = await env.DB.prepare("SELECT paid_at FROM payment_links WHERE appointment_id = ?1")
      .bind(fitted)
      .first();
    expect(link).toEqual({ paid_at: NOW.toISOString() });
  });

  it("takes the payment owed off the board as recorded, by who recorded it, and no one else's", async () => {
    const fittedFor = async (person: string) => {
      const fit = { type: "first_fit", status: "completed", one_visit: "fitted" };
      const { id = "" } = await aVisit({ person_id: person, ...fit });
      const unsent = { refused_at: NOW.toISOString(), short_url: null, sent_at: null };
      return { visit: id, link: (await aPaymentLink({ appointment_id: id, ...unsent })).id ?? "" };
    };
    const theirs = await fittedFor(ROHIT);
    const other = await fittedFor((await aPerson({ name: "Kabir Sood" })).id ?? "");
    const owed = async () =>
      (await outstandingTasks(env.DB, NOW, TASK_SLA_HOURS)).tasks
        .filter((task) => task.group === "payment_owed")
        .map((task) => task.id)
        .sort();
    expect(await owed()).toEqual([theirs.link, other.link].sort());

    expect((await post(`/api/visits/${theirs.visit}/upi-payment`, { utr: "412345678912" })).status).toBe(200);

    expect(await owed()).toEqual([other.link]);
    const exits = await env.DB.prepare(
      "SELECT task_group, subject_id, person_id, how, closed_by FROM task_exits",
    ).all();
    expect(exits.results.filter((exit) => exit.task_group === "payment_owed")).toEqual([
      {
        ...{ task_group: "payment_owed", subject_id: theirs.link, person_id: ROHIT },
        ...{ how: "payment_recorded", closed_by: "ops@localhost" },
      },
    ]);
    expect(exits.results.filter((exit) => exit.person_id !== ROHIT)).toEqual([]);
  });
});

describe("a payment made by UPI outside Razorpay", () => {
  it("is never refunded through Razorpay: the refund is refused, for ops to make by UPI", async () => {
    const payments = createStubPayments();
    const outcome = await askRefund(
      payments,
      "upi:412345678901",
      { amount: 220_000, receipt: "r-1", notes: {} },
      { record: { db: env.DB, now: NOW } },
    );
    expect(outcome.kind).toBe("refused");
    expect(payments.made.refunds).toEqual([]);
  });
});

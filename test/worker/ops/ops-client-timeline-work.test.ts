// The visits and the money on a person's Timeline (src/domain/timeline/visit-lines.ts): how each visit was booked, moved
// and ended, and by whom, and each payment and refund, a custom order's among them. NOW is Monday 21 September 2026, 12
// noon in India. Every name, number and word is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { recordAudit, type AuditAction } from "../../../src/domain/platform/audit.ts";
import type { App } from "../../../src/http/context.ts";
import type { TableName } from "../../../src/lib/rows.ts";
import { aHold, aNoShow, aPayment, aRefund, aTechnician, aVisit } from "../fixtures/index.ts";
import { writeRow, type RowOf } from "../fixtures/rows.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { MOBILE, person, PERSON } from "./ops-clients-fixtures.ts";

const NEHA = "neha@maneman.test";
const FARAH = "farah@maneman.test";
const CLIENT = { side: "client", name: null };
const staff = (name: string) => ({ side: "staff", name });
const IMRAN = { side: "technician", name: "Imran Qureshi" };

const BOOKED_AT = "2026-09-01T05:00:00.000Z";
const FIRST = "2026-09-07T05:00:00.000Z";
const SECOND = "2026-09-09T05:00:00.000Z";
const THIRD = "2026-09-10T05:00:00.000Z";

let ops: App;
let imran: string;

const write = <T extends TableName>(table: T, row: RowOf<T>) => writeRow(table, row, {});

const of = async (kind: string) =>
  (await (await request(ops, `/api/clients/${PERSON}/timeline`)).json<{ lines: { kind: string }[] }>()).lines.filter(
    (line) => line.kind === kind,
  );

/** What staff did, as the audit log keeps it. */
const did = (
  action: AuditAction,
  subject: { kind: string; id: string },
  detail: Record<string, string | number>,
  { by = FARAH, at = "2026-09-12T05:00:00.000Z" } = {},
) =>
  recordAudit(
    env.DB,
    { surface: "ops", actor: { kind: "staff", id: by }, action, subject, requestId: "r", detail },
    new Date(at),
  );

const visitOf = async (row: RowOf<"appointments"> = {}) => {
  const its = { person_id: PERSON, technician_id: imran, first_seen_at: BOOKED_AT, window_start: FIRST };
  return (await aVisit({ ...its, ...row })).id ?? "";
};

const change = (appointment_id: string, row: RowOf<"visit_changes">) =>
  write("visit_changes", {
    ...{ id: crypto.randomUUID(), appointment_id, person_id: PERSON, notice: "free", was_start: FIRST },
    ...row,
  });

const outcome = (appointment_id: string, row: RowOf<"visit_outcomes">) =>
  write("visit_outcomes", { id: crypto.randomUUID(), appointment_id, outcome: "done", updated_at: FIRST, ...row });

/** A custom order of theirs, from a supplier made with the first. */
async function order(row: RowOf<"custom_orders">) {
  const at = NOW.toISOString();
  if ((await env.DB.prepare("SELECT 1 FROM suppliers WHERE id = 'sup'").first()) === null)
    await write("suppliers", {
      ...{ id: "sup", name: "A supplier", country: "CN", currency: "USD", payment_terms_days: 30, warranty_days: 90 },
      ...{ created_at: at, updated_at: at },
    });
  await write("custom_orders", {
    ...{ person_id: PERSON, product: "essential", base_width_in: 8, base_length_in: 10, colour: "natural black" },
    ...{ grey_percent: 0, density_percent: 100, supplier_id: "sup", supplier_price: 100, amount: 3_540_000 },
    ...{ raised_by: NEHA, raised_at: BOOKED_AT, updated_at: at },
    ...row,
  });
}

beforeEach(async () => {
  captureLogs();
  ops = appFor("local", fakeDependencies(), {}, "ops");
  await markDatabase();
  await person(PERSON, "Rohit Malhotra", MOBILE);
  imran = (await aTechnician({ name: "Imran Qureshi" })).id ?? "";
});

describe("a visit on the Timeline", () => {
  it("names the member of staff who booked it", async () => {
    const visit = await visitOf();
    const hold = await aHold({ person_id: PERSON, technician_id: imran, state: "booked", appointment_id: visit });
    await did("visit.book", { kind: "person", id: PERSON }, { hold_id: hold.id ?? "" });
    expect(await of("visit")).toEqual([
      expect.objectContaining({ event: "booked", at: BOOKED_AT, start: FIRST, by: staff(FARAH) }),
    ]);
  });

  it("names nobody for one of ours with no entry of who, as a fit booked at the door, and the client for theirs", async () => {
    const book = async (booked_from: string, first_seen_at: string) => {
      const visit = await visitOf({ first_seen_at });
      await aHold({ person_id: PERSON, technician_id: imran, state: "booked", appointment_id: visit, booked_from });
    };
    await book("ops", "2026-09-02T05:00:00.000Z");
    await book("app", "2026-09-01T05:00:00.000Z");
    expect(await of("visit")).toEqual([
      expect.objectContaining({ event: "booked", by: { side: "nobody", name: null } }),
      expect.objectContaining({ event: "booked", by: CLIENT }),
    ]);
  });

  it("keeps when it was first for, through the client's move and then ours", async () => {
    const visit = await visitOf({ window_start: THIRD });
    await change(visit, { kind: "moved", now_start: SECOND, created_at: "2026-09-02T05:00:00.000Z" });
    const ours = {
      appointment_id: visit,
      reason: "client_asked",
      actor: NEHA,
      fsm_write_state: "written",
      updated_at: FIRST,
    } as const;
    await write("dispatch_moves", {
      ...{ ...ours, id: "to-third", was_start: SECOND, now_start: THIRD, created_at: "2026-09-03T05:00:00.000Z" },
    });
    // The technician alone, which moves nothing.
    await write("dispatch_moves", {
      ...{ ...ours, id: "technician", was_start: THIRD, now_start: THIRD, created_at: "2026-09-04T05:00:00.000Z" },
    });
    expect(await of("visit")).toEqual([
      expect.objectContaining({ event: "moved", was_start: SECOND, start: THIRD, by: staff(NEHA) }),
      expect.objectContaining({ event: "moved", was_start: FIRST, start: SECOND, by: CLIENT }),
      expect.objectContaining({ event: "booked", start: FIRST, by: CLIENT }),
    ]);
  });

  it("is cancelled by the client, by staff with why, and by the visit that took its place", async () => {
    const [theirs, ours, replaced] = [await visitOf(), await visitOf(), await visitOf()];
    await env.DB.prepare("UPDATE appointments SET status = 'cancelled'").run();
    await change(theirs, { kind: "cancelled", created_at: "2026-09-04T05:00:00.000Z" });
    await change(ours, {
      ...{ kind: "cancelled", created_at: "2026-09-03T05:00:00.000Z" },
      ...{ cancelled_by: NEHA, cancel_reason: "They are travelling" },
    });
    await change(replaced, { kind: "replaced", created_at: "2026-09-02T05:00:00.000Z" });
    const ended = (await of("visit")).slice(0, 3);
    const gone = { event: "cancelled", start: FIRST, was_start: null };
    expect(ended).toEqual([
      expect.objectContaining({ ...gone, visit_id: theirs, by: CLIENT, text: null }),
      expect.objectContaining({ ...gone, visit_id: ours, by: staff(NEHA), text: "They are travelling" }),
      expect.objectContaining({ ...gone, visit_id: replaced, by: CLIENT, text: null }),
    ]);
  });

  it("says how it ended: partly done, nobody home, not done, or closed by hand with why", async () => {
    const partly = await visitOf({ status: "completed" });
    await outcome(partly, { outcome: "partial", ended_at: "2026-09-07T09:00:00.000Z" });
    const nobodyHome = await visitOf({ status: "terminated" });
    await aNoShow({ id: nobodyHome, technicianId: imran });
    await outcome(nobodyHome, { outcome: "no_show", ended_at: "2026-09-07T08:00:00.000Z" });
    // It kept no time of its own, so it is dated by its start.
    const notDone = await visitOf({ status: "terminated" });
    const byHand = await visitOf({ status: "completed" });
    const closed = { closed_by: NEHA, close_reason: "The phone was flat" };
    await outcome(byHand, { ended_at: "2026-09-07T06:00:00.000Z", ...closed });
    expect((await of("visit")).slice(0, 4)).toEqual([
      expect.objectContaining({ visit_id: partly, event: "partial", by: IMRAN }),
      expect.objectContaining({ visit_id: nobodyHome, event: "not_home", by: IMRAN }),
      expect.objectContaining({ visit_id: byHand, event: "done", by: staff(NEHA), text: "The phone was flat" }),
      expect.objectContaining({ visit_id: notDone, event: "ended", at: FIRST, by: IMRAN }),
    ]);
  });
});

describe("money on the Timeline", () => {
  it("says what a payment was for: the visit, or a late fee", async () => {
    const visit = await visitOf();
    await aPayment({ person_id: PERSON, appointment_id: visit, captured_at: SECOND, reference: "MM-2026-0841" });
    await aPayment({ person_id: PERSON, kind: "late_fee", amount: 50_000, captured_at: FIRST });
    expect(await of("payment")).toEqual([
      expect.objectContaining({ late_fee: false, visit_type: "service", reference: "MM-2026-0841", order: null }),
      expect.objectContaining({ late_fee: true, visit_type: null, amount: 50_000, by: CLIENT }),
    ]);
  });

  it("names who gave money back, and why", async () => {
    const paid = (await aPayment({ person_id: PERSON, amount: 236_000, status: "partially_refunded" })).id ?? "";
    await aRefund({ payment_id: paid, amount: 50_000, created_at: "2026-09-12T05:00:00.000Z" });
    await did(
      "payment.refund",
      { kind: "client", id: PERSON },
      { payment: paid, amount: 50_000, reason: "The technician came late" },
    );
    expect((await of("payment")).find((line) => "event" in line && line.event === "refunded")).toMatchObject({
      ...{ amount: 50_000, by: staff(FARAH), text: "The technician came late", order: null, order_refunded: null },
    });
  });

  it("tells two refunds of one amount apart, each by who gave it and why", async () => {
    const paid = (await aPayment({ person_id: PERSON, status: "partially_refunded", captured_at: FIRST })).id ?? "";
    for (const [by, reason, at] of [
      [NEHA, "The technician came late", "2026-09-13T05:00:00.000Z"],
      [FARAH, "The tape ran out", "2026-09-14T05:00:00.000Z"],
    ] as const) {
      await aRefund({ payment_id: paid, amount: 50_000, created_at: at });
      await did(
        "payment.refund",
        { kind: "client", id: PERSON },
        { payment: paid, amount: 50_000, reason },
        { by, at },
      );
    }
    expect((await of("payment")).slice(0, 2)).toEqual([
      expect.objectContaining({ by: staff(FARAH), text: "The tape ran out" }),
      expect.objectContaining({ by: staff(NEHA), text: "The technician came late" }),
    ]);
  });

  it("names nobody for a refund of a visit called off, though staff gave the same amount back before", async () => {
    const paid = (await aPayment({ person_id: PERSON, status: "refunded", captured_at: FIRST })).id ?? "";
    const asked = { payment: paid, amount: 50_000, reason: "The technician came late" };
    await aRefund({ payment_id: paid, amount: 50_000, created_at: "2026-09-12T05:00:00.000Z" });
    await did("payment.refund", { kind: "client", id: PERSON }, asked);
    await aRefund({ payment_id: paid, amount: 50_000, created_at: "2026-09-13T05:00:00.000Z" });
    expect((await of("payment")).slice(0, 2)).toEqual([
      expect.objectContaining({ event: "refunded", by: { side: "nobody", name: null }, text: null }),
      expect.objectContaining({ event: "refunded", by: staff(FARAH), text: "The technician came late" }),
    ]);
  });

  it("names who asked for a refund Razorpay made without answering, though it was asked for again later", async () => {
    const paid = (await aPayment({ person_id: PERSON, status: "partially_refunded", captured_at: FIRST })).id ?? "";
    const why = { payment: paid, amount: 50_000, reason: "The technician came late" };
    await aRefund({ payment_id: paid, amount: 50_000, created_at: "2026-09-12T05:00:00.000Z" });
    await did("payment.refund_unanswered", { kind: "client", id: PERSON }, why);
    const later = { by: NEHA, at: "2026-09-12T05:40:00.000Z" };
    await did("payment.refund", { kind: "client", id: PERSON }, { ...why, reason: "Asked again" }, later);
    expect((await of("payment"))[0]).toMatchObject({
      ...{ event: "refunded", by: staff(FARAH), text: "The technician came late", order_refunded: null },
    });
  });

  it("names who asked for a custom order's refund Razorpay made without answering, before it is settled", async () => {
    await order({ id: "paid", number: 7, state: "paid", razorpay_payment_id: "pay_order", paid_at: FIRST });
    const of7 = { person_id: PERSON, amount: 3_540_000, razorpay_payment_id: "pay_order", captured_at: FIRST };
    const paid = (await aPayment({ ...of7, status: "refunded" })).id ?? "";
    await aRefund({ payment_id: paid, amount: 3_540_000, created_at: "2026-09-12T05:00:00.000Z" });
    const why = { custom_order: "paid", amount: 3_540_000, reason: "late" };
    await did("payment.refund_unanswered", { kind: "client", id: PERSON }, why);
    expect((await of("payment"))[0]).toMatchObject({
      ...{ event: "refunded", order: 7, order_refunded: "late", text: null, by: staff(FARAH) },
    });
  });

  it("gives a part of a custom order's payment back in the words typed on Payments", async () => {
    await order({ id: "paid", number: 7, state: "paid", razorpay_payment_id: "pay_order", paid_at: FIRST });
    const of7 = { person_id: PERSON, amount: 3_540_000, razorpay_payment_id: "pay_order", captured_at: FIRST };
    const paid = (await aPayment({ ...of7, status: "partially_refunded" })).id ?? "";
    await aRefund({ payment_id: paid, amount: 50_000, created_at: "2026-09-12T05:00:00.000Z" });
    const why = { payment: paid, amount: 50_000, reason: "It came a week late" };
    await did("payment.refund", { kind: "client", id: PERSON }, why);
    expect((await of("payment"))[0]).toMatchObject({
      ...{ event: "refunded", order: 7, order_refunded: null, text: "It came a week late", by: staff(FARAH) },
    });
  });

  it("shows a custom order's payment and its refund once each, by the order's number", async () => {
    await order({
      ...{ id: "paid", number: 7, state: "paid", razorpay_payment_id: "pay_order", paid_at: FIRST },
      ...{ refunded_at: SECOND, refund_reason: "late" },
    });
    const paid = await aPayment({
      ...{ person_id: PERSON, amount: 3_540_000, razorpay_payment_id: "pay_order", captured_at: FIRST },
      status: "refunded",
    });
    await aRefund({ payment_id: paid.id ?? "", amount: 3_540_000, created_at: SECOND });
    await did(
      "custom_order.refund",
      { kind: "client", id: PERSON },
      { custom_order: "paid", amount: 3_540_000, reason: "late" },
      { at: SECOND },
    );
    await order({ id: "cancelled", number: 8, state: "cancelled" });
    await did("custom_order.cancel", { kind: "custom_order", id: "cancelled" }, {});

    expect(await of("payment")).toEqual([
      expect.objectContaining({ event: "refunded", order: 7, order_refunded: "late", text: null, by: staff(FARAH) }),
      expect.objectContaining({ event: "paid", order: 7, order_refunded: null, amount: 3_540_000, by: CLIENT }),
    ]);
    expect((await of("order")).map((line) => ("event" in line && "number" in line ? [line.event, line.number] : [])))
      // Two placed at one moment stand in either order.
      .toEqual(
        expect.arrayContaining([
          ["cancelled", 8],
          ["placed", 7],
          ["placed", 8],
        ]),
      );
    expect(await of("order")).toHaveLength(3);
  });
});

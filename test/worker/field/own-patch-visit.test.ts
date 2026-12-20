// The service of a patch we did not supply, on the technician's phone (docs/decisions/0406-service-your-own-patch.md):
// its checklist waits until the client has accepted one line in their app, and a patch too worn to work on closes the
// visit with its photograph and gives back what was paid, once; one serviced closes only once the client's hair profile
// and their patch's details are taken (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md). NOW is Monday 21 September 2026, 12 noon in India.
// Every name, number and price here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { renderMessage } from "../../../src/config/message-templates.ts";
import { acceptOwnPatch, askOwnPatch } from "../../../src/domain/clients/own-patch.ts";
import { grantCredits } from "../../../src/domain/money/credits.ts";
import { composeFitRefunded } from "../../../src/domain/money/payment-links-paid.ts";
import { outstandingTasks } from "../../../src/domain/ops/tasks.ts";
import { TASK_SLA_HOURS } from "../../../src/policy/tasks.ts";
import { createStubPayments } from "../../../src/providers/payments/stub.ts";
import { aCreditSpent, aPayment, aVisit } from "../fixtures/index.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { JOB, PERSON, working } from "../job-fixtures.ts";

const path = (step: string) => `/api/tech/jobs/${JOB}/${step}`;
const CLOSE = { outcome: "partial", reason: "cannot_service", cannot_service: true };

beforeEach(async () => {
  captureLogs();
  await markDatabase();
});

/** The visit at its checklist, paid for, the line accepted or not yet. */
async function atTheChecklist(accepted: boolean) {
  const payments = createStubPayments();
  const job = await working("service", { payments });
  await env.DB.prepare("UPDATE appointments SET tier = 'own_patch' WHERE id = ?1").bind(JOB).run();
  await aPayment({
    razorpay_payment_id: "pay_own_1",
    person_id: PERSON,
    appointment_id: JOB,
    kind: "visit",
    amount: 120_000,
  });
  if (accepted) await acceptOwnPatch(env.DB, { personId: PERSON, wording: "2026-12-20", now: NOW });
  await job.workTo("checklist");
  return { job, payments };
}

/** The patch photographed, as the phone sends it up: the visit's after photograph of the hair patch. */
const photographed = () =>
  env.DB.batch([
    env.DB.prepare(
      "INSERT INTO photo_sets (id, appointment_id, phase, created_at) VALUES ('ps1', ?1, 'after', ?2)",
    ).bind(JOB, NOW.toISOString()),
    env.DB.prepare(
      `INSERT INTO photos (id, photo_set_id, angle, r2_key, content_type, bytes, taken_at, created_at)
       VALUES ('ph1', 'ps1', 'hair', 'photos/ph1.jpg', 'image/jpeg', 10, ?1, ?1)`,
    ).bind(NOW.toISOString()),
  ]);

describe("the line the client accepts first", () => {
  it("holds the checklist until they have, the technician asking in their app", async () => {
    const { job } = await atTheChecklist(false);
    const card = async () =>
      (await (await job.get(`/api/tech/jobs/${JOB}`)).json<{ own_patch: Record<string, unknown> | null }>()).own_patch;
    expect(await card()).toEqual({ accepted_at: null, asked_at: null, asks: 0, price: null });
    const held = await job.post(path("checklist"), { done: [] }, "event-checklist-00");
    expect(held.status).toBe(409);
    expect(await held.json()).toMatchObject({ error: { code: "own_patch_not_accepted" } });

    expect((await job.post(path("own-patch-request"), {}, "event-ask-01")).status).toBe(200);
    expect((await job.post(path("own-patch-request"), {}, "event-ask-01")).status).toBe(200);
    expect(await card()).toEqual({ accepted_at: null, asked_at: NOW.toISOString(), asks: 1, price: null });
    const alerts = env.DB.prepare("SELECT COUNT(*) AS n FROM client_app_alerts WHERE kind = 'own_patch_asked'");
    expect(await alerts.first("n")).toBe(1);

    await acceptOwnPatch(env.DB, { personId: PERSON, wording: "2026-12-20", now: NOW });
    const accepted = { accepted_at: NOW.toISOString(), asked_at: NOW.toISOString(), asks: 1, price: null };
    expect(await card()).toEqual(accepted);
    // An ask that was still on the phone as they accepted asks for nothing.
    expect((await job.post(path("own-patch-request"), {}, "event-ask-02")).status).toBe(200);
    expect(await card()).toEqual(accepted);
    expect(await alerts.first("n")).toBe(1);
    expect((await job.post(path("checklist"), { done: [] }, "event-checklist-01")).status).toBe(202);
  });

  it("is asked for at this visit though it was at one before", async () => {
    const { job } = await atTheChecklist(false);
    await aVisit({ id: "visit-before", person_id: PERSON, type: "service" });
    await askOwnPatch(env.DB, { personId: PERSON, appointmentId: "visit-before", eventId: "event-ask-00", now: NOW });
    const card = await (await job.get(`/api/tech/jobs/${JOB}`)).json<{ own_patch: unknown }>();
    expect(card.own_patch).toEqual({ accepted_at: null, asked_at: null, asks: 0, price: null });
  });

  it("is asked of no other visit's client", async () => {
    const job = await working("service");
    await job.workTo("checklist");
    expect((await job.post(path("own-patch-request"), {}, "event-ask-01")).status).toBe(400);
    expect((await job.post(path("checklist"), { done: [] }, "event-checklist-01")).status).toBe(202);
  });
});

const FIT = {
  ...{ norwood_stage: "IV", base_width_in: 8, base_length_in: 10, colour: "1B", grey_percent: 20 },
  ...{ density_percent: 120, product: null, attachment: "tape" },
};
const THEIRS = { brand: "Norvane", kind: "french_lace", fitted_month: "2026-07" };
const profiled = (patch?: object) => ({
  ...{ fit: FIT, history: null, based_on: null },
  ...(patch === undefined ? {} : { hair_patch: patch }),
});
const worn = () =>
  env.DB.prepare(
    `SELECT brand, kind, fitted_month, ends_month, last_service_date, recorded_from, appointment_id
     FROM current_patches WHERE person_id = ?1 AND replaced_at IS NULL`,
  )
    .bind(PERSON)
    .first();

describe("the hair profile and the patch's details", () => {
  it("are a step of the card, and hold the close until they are taken, done or partly", async () => {
    const { job } = await atTheChecklist(true);
    const card = async () => (await job.get(`/api/tech/jobs/${JOB}`)).json<{ steps: string[]; products: unknown[] }>();
    expect((await card()).steps).toEqual([
      ...["before_photos", "checklist", "consumables", "profile", "after_photos", "outcome"],
    ]);
    // Nothing of ours is chosen at it.
    expect((await card()).products).toEqual([]);
    await job.workTo("outcome");
    for (const [close, event] of [
      [{ outcome: "done" }, "event-outcome-00"],
      [{ outcome: "partial", reason: "client_unwell" }, "event-outcome-01"],
    ] as const) {
      const held = await job.post(path("outcome"), close, event);
      expect(held.status).toBe(400);
      expect(await held.json()).toMatchObject({ error: { fields: ["profile"] } });
    }
    const without = await job.post(path("profile"), profiled(), "event-profile-00");
    expect(without.status).toBe(400);
    expect(await without.json()).toMatchObject({ error: { fields: ["hair_patch"] } });
    expect((await job.post(path("profile"), profiled(THEIRS), "event-profile-01")).status).toBe(202);
    expect((await job.post(path("outcome"), { outcome: "done" }, "event-outcome-02")).status).toBe(202);
  });

  it("puts the patch on record, its end worked out, over what booking it left, and once however often it is sent", async () => {
    const { job } = await atTheChecklist(true);
    await env.DB.prepare(
      `INSERT INTO current_patches (id, person_id, kind, last_service_date, recorded_at, recorded_from)
       VALUES ('booked', ?1, 'not_known', '2026-08-20', '2026-09-10T06:00:00.000Z', 'booking')`,
    )
      .bind(PERSON)
      .run();
    for (let sent = 0; sent < 2; sent += 1) {
      expect((await job.post(path("profile"), profiled(THEIRS), "event-profile-01")).status).toBe(202);
    }
    expect(await worn()).toEqual({
      ...{ ...THEIRS, ends_month: "2027-01", last_service_date: "2026-08-20" },
      ...{ recorded_from: "service", appointment_id: JOB },
    });
    const records = env.DB.prepare("SELECT COUNT(*) AS n FROM current_patches WHERE person_id = ?1").bind(PERSON);
    expect(await records.first("n")).toBe(2);
    // Their service is booked, so nothing offers it to them.
    const welcomes = env.DB.prepare("SELECT COUNT(*) AS n FROM outbound_messages WHERE kind = 'own_patch_welcome'");
    expect(await welcomes.first("n")).toBe(0);
  });

  it("takes not known for each, and never that they wear none", async () => {
    const { job } = await atTheChecklist(true);
    const none = { brand: null, kind: "none", fitted_month: null };
    expect((await job.post(path("profile"), profiled(none), "event-profile-00")).status).toBe(400);
    expect(await worn()).toBeNull();
    const unknown = { ...none, kind: "not_known" };
    expect((await job.post(path("profile"), profiled(unknown), "event-profile-01")).status).toBe(202);
    expect(await worn()).toMatchObject({ ...unknown, ends_month: null });
  });

  it("asks no patch at another visit", async () => {
    const job = await working("consultation");
    await job.workTo("checklist");
    const refused = await job.post(path("profile"), profiled(THEIRS), "event-profile-00");
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ error: { fields: ["hair_patch"] } });
    expect((await job.post(path("profile"), profiled(), "event-profile-01")).status).toBe(202);
  });
});

describe("a patch that can't be serviced", () => {
  it("closes only with a photograph of it, gives back what was paid once, and leaves ops nothing to finish", async () => {
    const { job, payments } = await atTheChecklist(true);
    const without = await job.post(path("outcome"), CLOSE, "event-outcome-00");
    expect(without.status).toBe(400);
    expect(await without.json()).toMatchObject({ error: { fields: ["photo"] } });
    expect(payments.made.refunds).toEqual([]);

    await photographed();
    expect((await job.post(path("outcome"), CLOSE, "event-outcome-01")).status).toBe(202);
    expect((await job.post(path("outcome"), CLOSE, "event-outcome-01")).status).toBe(202);
    expect(payments.made.refunds).toEqual([{ paymentId: "pay_own_1", amount: 120_000 }]);
    const told = await env.DB.prepare("SELECT kind FROM outbound_messages WHERE kind = 'fit_refunded'").all();
    expect(told.results).toHaveLength(1);
    const composed = await composeFitRefunded(env.DB, JOB, PERSON);
    expect("template" in composed && renderMessage(composed.template, composed.params)).toContain(
      "We've refunded Rs. 1,200 for your service visit",
    );
    const { tasks } = await outstandingTasks(env.DB, NOW, TASK_SLA_HOURS);
    expect(tasks.filter(({ group }) => group === "partial_visit" || group === "payment_to_refund")).toEqual([]);

    // The console says why, not only that it was left partly done.
    const ops = appFor("local", fakeDependencies(), {}, "ops");
    const { visits } = await (await request(ops, `/api/clients/${PERSON}`)).json<{ visits: { past: unknown[] } }>();
    expect(visits.past).toMatchObject([{ id: JOB, outcome: "partial", cannot_service: true, not_fitted_reason: null }]);
  });

  it("gives back the visit's payment alone, not what they paid for moving it late", async () => {
    const { job, payments } = await atTheChecklist(true);
    await aPayment({
      razorpay_payment_id: "pay_late_1",
      person_id: PERSON,
      appointment_id: JOB,
      kind: "late_fee",
      amount: 50_000,
      created_at: "2026-09-01T06:00:00.000Z",
    });
    await photographed();
    expect((await job.post(path("outcome"), CLOSE, "event-outcome-01")).status).toBe(202);
    expect(payments.made.refunds).toEqual([{ paymentId: "pay_own_1", amount: 120_000 }]);
  });

  it("gives back what is left where ops had given part of it back before", async () => {
    const { job, payments } = await atTheChecklist(true);
    await env.DB.prepare("UPDATE payments SET status = 'partially_refunded', refunded_amount = 20000").run();
    await photographed();
    expect((await job.post(path("outcome"), CLOSE, "event-outcome-01")).status).toBe(202);
    expect(payments.made.refunds).toEqual([{ paymentId: "pay_own_1", amount: 100_000 }]);
  });

  it("gives back the credit it was booked on, once, where no money was paid", async () => {
    const { job, payments } = await atTheChecklist(true);
    await env.DB.prepare("DELETE FROM payments").run();
    await grantCredits(env.DB, { personId: PERSON, visits: 1, source: "ops", sourceId: "ops-1", now: NOW }).run();
    await aCreditSpent(PERSON, JOB);
    await photographed();
    expect((await job.post(path("outcome"), CLOSE, "event-outcome-01")).status).toBe(202);
    expect((await job.post(path("outcome"), CLOSE, "event-outcome-01")).status).toBe(202);
    expect(payments.made.refunds).toEqual([]);
    const back = env.DB.prepare("SELECT visits FROM credit_ledger WHERE kind = 'restore' AND source_id = ?1").bind(JOB);
    expect((await back.all()).results).toEqual([{ visits: 1 }]);
  });

  it("gives back what is left beside a part ops asked for that Razorpay has yet to make", async () => {
    const { job, payments } = await atTheChecklist(true);
    await env.DB.prepare(
      `INSERT INTO refunds (id, payment_id, razorpay_refund_id, amount, status, created_at, updated_at)
       SELECT 'r-ops', id, 'rfnd_ops', 20000, 'created', ?1, ?1 FROM payments`,
    )
      .bind(NOW.toISOString())
      .run();
    await photographed();
    expect((await job.post(path("outcome"), CLOSE, "event-outcome-01")).status).toBe(202);
    expect(payments.made.refunds).toEqual([{ paymentId: "pay_own_1", amount: 100_000 }]);
  });

  it("tells the client where the close is sent again because their word was never queued", async () => {
    const { job, payments } = await atTheChecklist(true);
    await photographed();
    expect((await job.post(path("outcome"), CLOSE, "event-outcome-01")).status).toBe(202);
    // Razorpay's word of the refund came first.
    await env.DB.batch([
      env.DB.prepare("DELETE FROM outbound_messages"),
      env.DB.prepare("UPDATE refunds SET status = 'processed'"),
      env.DB.prepare("UPDATE payments SET status = 'refunded', refunded_amount = amount"),
    ]);
    expect((await job.post(path("outcome"), CLOSE, "event-outcome-01")).status).toBe(202);
    expect(payments.made.refunds).toHaveLength(1);
    const told = env.DB.prepare("SELECT COUNT(*) AS n FROM outbound_messages WHERE kind = 'fit_refunded'");
    expect(await told.first("n")).toBe(1);
  });

  it("gives nothing back under the ID of a step that landed before, or of a close that was no such one", async () => {
    const { job, payments } = await atTheChecklist(true);
    await env.DB.prepare("DELETE FROM payments").run();
    await grantCredits(env.DB, { personId: PERSON, visits: 1, source: "ops", sourceId: "ops-1", now: NOW }).run();
    await aCreditSpent(PERSON, JOB);
    await aPayment({ razorpay_payment_id: "pay_own_2", person_id: PERSON, appointment_id: JOB, amount: 120_000 });
    await photographed();
    const restored = env.DB.prepare("SELECT COUNT(*) AS n FROM credit_ledger WHERE kind = 'restore'");
    // Answered as the start was, the visit still open.
    expect((await job.post(path("outcome"), CLOSE, "event-start-01")).status).toBe(202);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM visit_outcomes").first("n")).toBe(0);
    expect([payments.made.refunds, await restored.first("n")]).toEqual([[], 0]);

    // A visit ops closed partly done, its close answered as it was.
    await env.DB.prepare(
      `INSERT INTO visit_outcomes (id, appointment_id, outcome, partial_reason, updated_at)
       VALUES ('o1', ?1, 'partial', 'client_unwell', ?2)`,
    )
      .bind(JOB, NOW.toISOString())
      .run();
    expect((await job.post(path("outcome"), CLOSE, "event-start-01")).status).toBe(202);
    expect([payments.made.refunds, await restored.first("n")]).toEqual([[], 0]);
  });

  it("is no way to close a visit whose tasks are done, so nothing is given back for one serviced", async () => {
    const { job, payments } = await atTheChecklist(true);
    expect((await job.post(path("checklist"), { done: [] }, "event-checklist-01")).status).toBe(202);
    await photographed();
    const refused = await job.post(path("outcome"), CLOSE, "event-outcome-01");
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ error: { fields: ["cannot_service"] } });
    expect(payments.made.refunds).toEqual([]);
  });

  it("is no way to close another visit, nor a reason by itself", async () => {
    const { job } = await atTheChecklist(true);
    await photographed();
    // Not even where ops' own reasons hold one of that code.
    await env.DB.prepare(
      `INSERT INTO partial_reasons (code, label, position, set_by, set_at)
       VALUES ('cannot_service', 'Cannot service', 90, 'made up', ?1)`,
    )
      .bind(NOW.toISOString())
      .run();
    const alone = await job.post(path("outcome"), { outcome: "partial", reason: "cannot_service" }, "event-outcome-00");
    expect(alone.status).toBe(400);
    expect(await alone.json()).toMatchObject({ error: { fields: ["reason"] } });
    await env.DB.prepare("UPDATE appointments SET tier = 'standard' WHERE id = ?1").bind(JOB).run();
    const refused = await job.post(path("outcome"), CLOSE, "event-outcome-01");
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ error: { fields: ["cannot_service"] } });
  });
});

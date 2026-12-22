// Ops cancelling a visit from the console, and closing one by hand whose technician's phone was lost
// (src/routes/ops/visit-changes.ts). A cancel is free to the client unless ops apply the client's own late terms, with a
// reason. NOW is Monday 21 September 2026, 12 noon in India. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { ALERT_WORDS } from "../../../src/config/alert-words.ts";
import { composeVisitMessage } from "../../../src/domain/messages/visit-message-text.ts";
import { creditBalance, grantCredits } from "../../../src/domain/money/credits.ts";
import { outstandingTasks } from "../../../src/domain/ops/tasks.ts";
import { CLOSED_BY_HAND } from "../../../src/policy/sign-off.ts";
import { TASK_SLA_HOURS } from "../../../src/policy/tasks.ts";
import { type PaymentsProvider } from "../../../src/providers/payments/index.ts";
import { createStubPayments, type StubPayments } from "../../../src/providers/payments/stub.ts";
import {
  appFor,
  captureLogs,
  failingAfterTheFirstBatch,
  fakeDependencies,
  fakeQueue,
  markDatabase,
  NOW,
  request,
  savedAddress,
} from "../helpers.ts";
import { followedBy, racedBy } from "../booking/raced-db.ts";
import { aGenericFirstFit, aConsent, aCreditSpent, aPackage, anAdvance } from "../fixtures/index.ts";

const PERSON = "11111111-1111-4111-8111-111111111111";
const VISIT = "22222222-2222-4222-8222-222222222222";
const PAYMENT = "33333333-3333-4333-8333-333333333333";

/** Tuesday 22 September, morning: inside the 24 hours' notice from NOW. */
const TUESDAY_MORNING = "2026-09-22T03:30:00.000Z";
/** Monday 21 September, 9 am in India: this morning, before NOW. */
const THIS_MORNING = "2026-09-21T03:30:00.000Z";

const REASON = "Client phoned: their father is unwell";

let payments: StubPayments;
let messages: ReturnType<typeof fakeQueue>;

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await aGenericFirstFit();
  payments = createStubPayments();
  messages = fakeQueue();
  await env.DB.prepare(
    "INSERT INTO technicians (id, fsm_id, name, initials, active, updated_at) VALUES ('t1', 't1', 'Imran Qureshi', 'IQ', 1, ?1)",
  )
    .bind(NOW.toISOString())
    .run();
  await env.DB.prepare(
    `INSERT INTO people (id, created_at, mobile_e164, name)
     VALUES (?1, ?2, '+919810000001', 'Rohit Malhotra')`,
  )
    .bind(PERSON, NOW.toISOString())
    .run();
  await savedAddress(PERSON);
});

/** A piece step as the technician's phone sends it, less what the client chose. */
const PIECE = { piece_code: "MM-NAT-4417-A", base: "Lace", supplier_lot: "L-22" };

/** A visit with Imran: its own ID in fsm_id. */
async function visit(type: string, start: string, status = "scheduled") {
  const minutes = type === "first_fit" ? 180 : 90;
  const end = new Date(new Date(start).getTime() + minutes * 60_000).toISOString();
  await env.DB.prepare(
    `INSERT INTO appointments (id, fsm_id, person_id, type, status, window_start, window_end, technician_id, synced_at)
     VALUES (?1, ?1, ?2, ?3, ?4, ?5, ?6, 't1', ?7)`,
  )
    .bind(VISIT, PERSON, type, status, start, end, NOW.toISOString())
    .run();
}

/** What the client paid for the visit, by UPI. */
const paid = (amount: number) =>
  env.DB.prepare(
    `INSERT INTO payments (id, reference, person_id, appointment_id, razorpay_payment_id, amount, currency, method,
       status, captured_at, created_at, updated_at)
     VALUES (?1, 'MM-2026-0841', ?2, ?3, 'pay_visit', ?4, 'INR', 'upi', 'captured', ?5, ?5, ?5)`,
  )
    .bind(PAYMENT, PERSON, VISIT, amount, "2026-09-20T06:30:00.000Z")
    .run();

/** The visit paid with one of three visit credits from an invite. */
async function paidWithCredit() {
  await grantCredits(env.DB, { personId: PERSON, visits: 3, source: "referral", sourceId: "attr-1", now: NOW }).run();
  await aCreditSpent(PERSON, VISIT);
}

interface Vendors {
  readonly payments?: PaymentsProvider;
}

function opsApp(vendors: Vendors) {
  const deps = fakeDependencies({ payments: vendors.payments ?? payments });
  return { deps, app: appFor("local", deps, {}, "ops") };
}

const post = (vendors: Vendors, path: string, body: object, bindings: Partial<Env> = {}) =>
  posted(opsApp(vendors).app, path, body, bindings);

const posted = (app: ReturnType<typeof opsApp>["app"], path: string, body: object, bindings: Partial<Env>) =>
  request(
    app,
    path,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://maneman.test" },
      body: JSON.stringify(body),
    },
    { MESSAGE_QUEUE: messages, ...bindings },
  );

const cancel = (vendors: Vendors, body: object) => post(vendors, `/api/visits/${VISIT}/cancel`, body);
const close = (vendors: Vendors, body: object, bindings: Partial<Env> = {}) =>
  post(vendors, `/api/visits/${VISIT}/close`, body, bindings);

/** A close, with the alerts it raised. */
async function closedWith(body: object, bindings: Partial<Env>) {
  const { app, deps } = opsApp({});
  return { deps, answer: await posted(app, `/api/visits/${VISIT}/close`, body, bindings) };
}

const statusOf = async () =>
  (await env.DB.prepare("SELECT status FROM appointments WHERE id = ?1").bind(VISIT).first<{ status: string }>())
    ?.status;

const changes = async () =>
  (
    await env.DB.prepare(
      `SELECT kind, notice, refund_amount, kept_amount, payment_id, cancelled_by, cancel_reason, ops_terms
       FROM visit_changes`,
    ).all()
  ).results;

const auditOf = async (action: string) => {
  const row = await env.DB.prepare("SELECT actor, subject_kind, subject_id, detail FROM audit_log WHERE action = ?1")
    .bind(action)
    .first<{ actor: string; subject_kind: string; subject_id: string; detail: string }>();
  return row === null ? null : { ...row, detail: JSON.parse(row.detail) as unknown };
};

const queuedMessages = async () =>
  (await env.DB.prepare("SELECT kind, subject_id FROM outbound_messages").all()).results;

const restores = async () =>
  (await env.DB.prepare("SELECT COUNT(*) AS n FROM credit_ledger WHERE kind = 'restore'").first<{ n: number }>())?.n;

describe("POST /api/visits/:id/cancel: what it gives back", () => {
  it("shows what a cancel gives back free to the client, and on the client's own late terms, and changes nothing", async () => {
    await visit("service", TUESDAY_MORNING);
    await paid(200000);

    const answer = await cancel({}, { confirm: false });
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({
      visit_id: VISIT,
      type: "service",
      notice: "late",
      notice_hours: 24,
      paid: 200000,
      destination: "upi",
      free: { refund: 200000, kept: 0, credit: null },
      client_terms: { refund: 0, kept: 200000, credit: null },
      cancelled: false,
    });
    expect(await statusOf()).toBe("scheduled");
    expect(await changes()).toEqual([]);
    expect(payments.made.refunds).toEqual([]);
    // Written as asking, which Activity reads as a look, not a second cancel.
    expect(await auditOf("ops.call")).toMatchObject({ detail: { route: "/api/visits/:id/cancel", asks: true } });
  });

  it("shows a first fit's late fee kept on the client's terms, and the rest refunded", async () => {
    await visit("first_fit", TUESDAY_MORNING);
    await paid(3000000);

    // The price book's late fee for a first fit on the 22nd is Rs. 4,000.
    const shown = await (await cancel({}, { confirm: false })).json();
    expect(shown).toMatchObject({
      free: { refund: 3000000, kept: 0 },
      client_terms: { refund: 2600000, kept: 400000 },
    });
  });
});

describe("POST /api/visits/:id/cancel", () => {
  it("cancels free to the client by default: the whole payment refunded, the client told, and audited", async () => {
    await visit("service", TUESDAY_MORNING);
    await paid(200000);
    const answer = await cancel({}, { confirm: true, notice: "late", reason: REASON });
    expect(answer.status).toBe(200);
    expect(await answer.json()).toMatchObject({ cancelled: true, free: { refund: 200000, kept: 0 } });

    expect(await statusOf()).toBe("cancelled");
    expect(payments.made.refunds).toEqual([{ paymentId: "pay_visit", amount: 200000 }]);
    expect(await changes()).toEqual([
      {
        kind: "cancelled",
        notice: "late",
        refund_amount: 200000,
        kept_amount: 0,
        payment_id: PAYMENT,
        cancelled_by: "ops@localhost",
        cancel_reason: REASON,
        ops_terms: "free",
      },
    ]);
    expect(await queuedMessages()).toEqual([{ kind: "visit_cancelled", subject_id: VISIT }]);
    expect(messages.sent).toHaveLength(1);
    // The log names the cancel, never what ops wrote.
    expect(await auditOf("visit.cancel")).toEqual({
      actor: "ops@localhost",
      subject_kind: "appointment",
      subject_id: VISIT,
      detail: { terms: "free", refund: 200000, kept: 0 },
    });
  });

  it("keeps what the client's late terms keep, when ops apply them", async () => {
    await visit("service", TUESDAY_MORNING);
    await paid(200000);

    const answer = await cancel(
      {},
      { confirm: true, notice: "late", on_client_terms: true, reason: "Cancelled an hour before; no reason given" },
    );
    expect(answer.status).toBe(200);
    expect(await statusOf()).toBe("cancelled");
    expect(payments.made.refunds).toEqual([]);
    expect(await changes()).toMatchObject([{ refund_amount: 0, kept_amount: 200000, ops_terms: "client" }]);
    expect(await auditOf("visit.cancel")).toMatchObject({ detail: { terms: "client", refund: 0, kept: 200000 } });
  });

  it("gives a credit back free to the client", async () => {
    await visit("service", TUESDAY_MORNING);
    await paidWithCredit();

    const shown = await (await cancel({}, { confirm: false })).json();
    expect(shown).toMatchObject({ free: { credit: "restored" }, client_terms: { credit: "lost" } });
    await cancel({}, { confirm: true, notice: "late", reason: REASON });
    expect(await restores()).toBe(1);
    expect((await creditBalance(env.DB, PERSON, NOW)).visits).toBe(3);
  });

  it("spends the credit on the client's late terms", async () => {
    await visit("service", TUESDAY_MORNING);
    await paidWithCredit();

    await cancel({}, { confirm: true, notice: "late", on_client_terms: true, reason: REASON });
    expect(await statusOf()).toBe("cancelled");
    expect(await restores()).toBe(0);
    expect((await creditBalance(env.DB, PERSON, NOW)).visits).toBe(2);
  });

  it("cancels once: a second cancel is refused, and nothing is refunded twice", async () => {
    await visit("service", TUESDAY_MORNING);
    await paid(200000);

    await cancel({}, { confirm: true, notice: "late", reason: REASON });
    const again = await cancel({}, { confirm: true, notice: "late", reason: REASON });
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ error: { code: "not_changeable" } });
    expect(payments.made.refunds).toHaveLength(1);
  });

  it("never cancels a visit the technician has begun", async () => {
    await visit("service", TUESDAY_MORNING);
    await paid(200000);
    await env.DB.prepare(
      `INSERT INTO job_events (id, appointment_id, event_id, technician_id, kind, body, occurred_at, received_at,
         updated_at)
       VALUES ('event-1', ?1, 'event-checkin-01', 't1', 'check_in', '{}', ?2, ?2, ?2)`,
    )
      .bind(VISIT, NOW.toISOString())
      .run();

    const answer = await cancel({}, { confirm: true, notice: "late", reason: REASON });
    expect(answer.status).toBe(409);
    expect(await statusOf()).toBe("scheduled");
    expect(payments.made.refunds).toEqual([]);
  });
});

describe("POST /api/visits/:id/cancel: what it refuses", () => {
  it("refuses a cancel with no reason, and changes nothing", async () => {
    await visit("service", TUESDAY_MORNING);
    await paid(200000);

    for (const reason of [undefined, "   "]) {
      const answer = await cancel({}, { confirm: true, notice: "late", reason });
      expect(answer.status).toBe(400);
      expect(await answer.json()).toMatchObject({ error: { code: "invalid_request", fields: ["reason"] } });
    }
    expect(await statusOf()).toBe("scheduled");
  });

  it("refuses to cancel on a notice ops were not shown", async () => {
    await visit("service", TUESDAY_MORNING);
    await paid(200000);

    const answer = await cancel({}, { confirm: true, notice: "free", reason: REASON });
    expect(answer.status).toBe(409);
    expect(await answer.json()).toMatchObject({ error: { code: "terms_changed" } });
    expect(await statusOf()).toBe("scheduled");
  });

  it("tells a client we missed, with nothing to pay, when ops cancel a visit nobody arrived at", async () => {
    await visit("service", THIS_MORNING);
    await aConsent(PERSON);
    expect((await cancel({}, { confirm: true, notice: "late", reason: REASON })).status).toBe(200);
    expect(await composeVisitMessage(env.DB, "visit_cancelled", VISIT, PERSON)).toMatchObject({
      template: "visit_missed_by_us_v1",
    });
  });

  it("cancels a visit whose time passed with nobody arriving, and refuses one the technician arrived at", async () => {
    await visit("service", THIS_MORNING);
    expect((await cancel({}, { confirm: false })).status).toBe(200);

    await env.DB.prepare(
      `INSERT INTO job_events (id, appointment_id, event_id, technician_id, kind, body, occurred_at, received_at,
         updated_at)
       VALUES ('event-1', ?1, 'event-checkin-01', 't1', 'check_in', '{}', ?2, ?2, ?2)`,
    )
      .bind(VISIT, THIS_MORNING)
      .run();
    expect((await cancel({}, { confirm: false })).status).toBe(409);
  });

  it("tells ops the refund Razorpay refused is theirs to make by hand, once", async () => {
    await visit("service", TUESDAY_MORNING);
    await paid(200000);
    const refusing: PaymentsProvider = { ...payments, refund: () => Promise.reject(new Error("Razorpay 502")) };
    const { deps, app } = opsApp({ payments: refusing });

    const answer = await request(
      app,
      `/api/visits/${VISIT}/cancel`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "https://maneman.test" },
        body: JSON.stringify({ confirm: true, notice: "late", reason: REASON }),
      },
      { MESSAGE_QUEUE: messages },
    );
    expect(answer.status).toBe(200);
    expect(await statusOf()).toBe("cancelled");
    expect(deps.alerts).toEqual([
      "Refund payment pay_visit by hand in Razorpay, once: Razorpay refused the refund of Rs. 2,000 for visit " +
        `${VISIT}, cancelled by ops. http://ops.localhost:4323/clients/${PERSON}/payments`,
    ]);
  });
});

/** "09:20" on Monday 21 September, in India, as an instant. */
const today = (time: string) => new Date(`2026-09-21T${time}:00+05:30`).toISOString();

const visitsRow = () =>
  env.DB.prepare(
    `SELECT outcome, started_at, ended_at, duration_minutes, partial_reason, closed_by, close_reason
     FROM visit_outcomes WHERE appointment_id = ?1`,
  )
    .bind(VISIT)
    .first();

describe("POST /api/visits/:id/close", () => {
  it("closes a visit as done by hand: completed, its visit row with the times, who closed it and why, and audited", async () => {
    await visit("service", THIS_MORNING);
    const reason = "Imran's phone was stolen; the client confirmed the visit by phone";

    const answer = await close({}, { outcome: "done", started_at: today("09:20"), ended_at: today("10:50"), reason });
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ visit_id: VISIT, status: "completed", duration_minutes: 90 });
    expect(await statusOf()).toBe("completed");
    expect(await visitsRow()).toEqual({
      outcome: "done",
      started_at: today("09:20"),
      ended_at: today("10:50"),
      duration_minutes: 90,
      partial_reason: null,
      closed_by: "ops@localhost",
      close_reason: reason,
    });
    expect(await auditOf("visit.close")).toEqual({
      actor: "ops@localhost",
      subject_kind: "appointment",
      subject_id: VISIT,
      detail: { outcome: "done" },
    });
  });

  it("closes a visit as partly done, which leaves it terminated and waiting for a follow-up", async () => {
    await visit("service", THIS_MORNING, "in_progress");
    const reason = "Phone lost mid-visit; Imran says the client had to leave";

    const answer = await close(
      {},
      { outcome: "partial", started_at: today("09:20"), ended_at: today("10:00"), reason },
    );
    expect(answer.status).toBe(200);
    expect(await statusOf()).toBe("terminated");
    expect(await visitsRow()).toMatchObject({ outcome: "partial", duration_minutes: 40, close_reason: reason });
    const waiting = (await outstandingTasks(env.DB, NOW, TASK_SLA_HOURS)).tasks.filter(
      (task) => task.group === "partial_visit",
    );
    expect(waiting).toMatchObject([{ id: VISIT, detail: `service ${reason}` }]);
  });

  it("takes a visit left open off the board as done, by whoever closed it", async () => {
    const yesterday = (time: string) => new Date(`2026-09-20T${time}:00+05:30`).toISOString();
    await visit("service", yesterday("09:00"));

    const answer = await close(
      {},
      { outcome: "done", started_at: yesterday("09:20"), ended_at: yesterday("10:50"), reason: "Phone lost" },
    );
    expect(answer.status).toBe(200);

    const exits = await env.DB.prepare("SELECT task_group, subject_id, how, closed_by FROM task_exits").all();
    expect(exits.results).toEqual([
      { task_group: "visit_left_open", subject_id: VISIT, how: "visit_done", closed_by: "ops@localhost" },
    ]);
  });

  // docs/decisions/0432-an-advance-on-the-fit.md: a fit not done frees its advance; a fit done keeps it.
  it("frees the advance of a first fit closed as partly done", async () => {
    await visit("first_fit", THIS_MORNING, "in_progress");
    const { advance } = await anAdvance({ person_id: PERSON, fit_id: VISIT });
    const partly = { outcome: "partial", started_at: today("09:20"), ended_at: today("10:00"), reason: "Client left" };
    expect((await close({}, partly)).status).toBe(200);
    const fit = await env.DB.prepare("SELECT fit_id FROM advance_links WHERE id = ?1").bind(advance.id).first();
    expect(fit).toEqual({ fit_id: null });
  });

  it("closes a one visit as done on the product chosen at its piece step, and sends its payment link", async () => {
    await visit("first_fit", THIS_MORNING, "in_progress");
    const piece = { ...PIECE, product: "natural" };
    await env.DB.batch([
      env.DB.prepare("UPDATE appointments SET one_visit = 'booked' WHERE id = ?1").bind(VISIT),
      env.DB.prepare(
        `INSERT INTO job_events (id, appointment_id, event_id, technician_id, kind, body, occurred_at, received_at,
           updated_at)
         VALUES ('event-1', ?1, 'event-piece-01', 't1', 'piece', ?2, ?3, ?3, ?3)`,
      ).bind(VISIT, JSON.stringify(piece), THIS_MORNING),
    ]);
    await aPackage({ code: "natural", name: "Mane Man Natural", firstFit: 4500000, validFrom: "2026-09-01" });

    const answer = await close(
      {},
      { outcome: "done", started_at: today("09:20"), ended_at: today("11:50"), reason: "Phone lost after the fit" },
    );
    expect(answer.status).toBe(200);
    const fitted = await env.DB.prepare("SELECT tier, one_visit FROM appointments WHERE id = ?1").bind(VISIT).first();
    expect(fitted).toEqual({ tier: "natural", one_visit: "fitted" });
    expect(payments.made.links).toMatchObject([{ amount: 4_500_000, notes: { appointment_id: VISIT } }]);
  });

  describe("a one visit whose technician's phone never said what was fitted", () => {
    const TIMES = { outcome: "done", started_at: today("09:20"), ended_at: today("11:50"), reason: "Phone lost" };
    const stands = () =>
      env.DB.prepare(
        `SELECT a.type, a.tier, a.one_visit, v.going_ahead, v.picked_tier
         FROM appointments a LEFT JOIN visit_outcomes v ON v.appointment_id = a.id WHERE a.id = ?1`,
      )
        .bind(VISIT)
        .first();
    const asks = async () => {
      const answer = await request(opsApp({}).app, `/api/visits/${VISIT}/close-asks`, {}, {});
      return (await answer.json<{ fit: unknown }>()).fit;
    };
    const asked = (state: string, tier: string) =>
      env.DB.prepare(
        `INSERT INTO fit_approvals (appointment_id, tier, state, asks, asked_at, updated_at, razorpay_payment_id)
         VALUES (?1, ?2, ?3, 1, ?4, ?4, 'pay_visit')`,
      )
        .bind(VISIT, tier, state, THIS_MORNING)
        .run();

    /** The technician's phone comes back, and says they were fitted with Natural. */
    const pieceLands = () =>
      env.DB.prepare(
        `INSERT INTO job_events (id, appointment_id, event_id, technician_id, kind, body, occurred_at, received_at,
           updated_at)
         VALUES ('event-1', ?1, 'event-piece-01', 't1', 'piece', ?2, ?3, ?3, ?3)`,
      )
        .bind(VISIT, JSON.stringify({ ...PIECE, product: "natural" }), THIS_MORNING)
        .run();

    beforeEach(async () => {
      await visit("first_fit", THIS_MORNING, "in_progress");
      await env.DB.prepare("UPDATE appointments SET one_visit = 'booked' WHERE id = ?1").bind(VISIT).run();
      await aPackage({ code: "natural", name: "Mane Man Natural", firstFit: 4500000, validFrom: "2026-09-01" });
      await aPackage({ code: "classic", name: "Mane Man Classic", firstFit: 3000000, validFrom: "2026-09-01" });
    });

    it("is not closed as done without it, or with a hair patch not offered, and changes nothing", async () => {
      for (const choice of [undefined, { product: "gone" }, { product: "gone", fit_later: true }]) {
        const answer = await close({}, { ...TIMES, ...(choice === undefined ? {} : { choice }) });
        expect(answer.status).toBe(400);
        expect(await answer.json()).toMatchObject({ error: { code: "invalid_request", fields: ["choice"] } });
      }
      expect(await statusOf()).toBe("in_progress");
      expect(payments.made.links).toEqual([]);
    });

    it("asks for one of the hair patches offered that day, and closes on it with its payment link sent", async () => {
      expect(await asks()).toMatchObject({
        hair_patches: expect.arrayContaining([
          { tier: "natural", name: "Mane Man Natural" },
          { tier: "classic", name: "Mane Man Classic" },
        ]) as unknown,
        paid: false,
      });
      expect((await close({}, { ...TIMES, choice: { product: "natural" } })).status).toBe(200);
      expect(await stands()).toMatchObject({ type: "first_fit", tier: "natural", one_visit: "fitted" });
      expect(payments.made.links).toMatchObject([{ amount: 4_500_000, notes: { appointment_id: VISIT } }]);
      const { tasks } = await outstandingTasks(env.DB, NOW, TASK_SLA_HOURS);
      expect(tasks.map((task) => task.group)).toEqual(expect.arrayContaining(["payment_owed", "fit_unsigned"]));
    });

    it("closes as a free consultation where the client decided against it, with nothing to sign or pay", async () => {
      expect((await close({}, { ...TIMES, choice: { declined: true } })).status).toBe(200);
      expect(await stands()).toMatchObject({ type: "consultation", one_visit: "declined", going_ahead: 0 });
      expect(payments.made.links).toEqual([]);
      const { tasks } = await outstandingTasks(env.DB, NOW, TASK_SLA_HOURS);
      expect(tasks.map((task) => task.group)).not.toContain("fit_unsigned");
    });

    it("leaves the first fit to book, with the hair patch they chose, where it is for another day", async () => {
      expect((await close({}, { ...TIMES, choice: { product: "natural", fit_later: true } })).status).toBe(200);
      expect(await stands()).toEqual({
        type: "consultation",
        tier: "standard",
        one_visit: "declined",
        going_ahead: 1,
        picked_tier: "natural",
      });
      expect(payments.made.links).toEqual([]);
    });

    it("offers only the hair patch the client has paid for in the app, and asks them to pay nothing more", async () => {
      await paid(4_500_000);
      await asked("paid", "natural");
      expect(await asks()).toEqual({ hair_patches: [{ tier: "natural", name: "Mane Man Natural" }], paid: true });
      expect((await close({}, { ...TIMES, choice: { product: "classic" } })).status).toBe(400);
      expect((await close({}, { ...TIMES, choice: { product: "natural" } })).status).toBe(200);
      expect(await stands()).toMatchObject({ tier: "natural", one_visit: "fitted" });
      expect(payments.made.links).toEqual([]);
    });

    it("still offers the hair patch they paid for, where it has been switched off since", async () => {
      await paid(4_500_000);
      await asked("paid", "natural");
      await env.DB.prepare("UPDATE services SET retired_date = '2026-09-01' WHERE tier = 'natural'").run();
      expect(await asks()).toEqual({ hair_patches: [{ tier: "natural", name: "Mane Man Natural" }], paid: true });
      expect((await close({}, { ...TIMES, choice: { product: "natural" } })).status).toBe(200);
      expect(await stands()).toMatchObject({ tier: "natural", one_visit: "fitted" });
    });

    it("asks them to pay for what was fitted where their payment in the app had been given back", async () => {
      await paid(4_500_000);
      await env.DB.prepare("UPDATE payments SET status = 'refunded', refunded_amount = amount").run();
      await asked("paid", "natural");
      expect(await asks()).toMatchObject({ paid: false });
      expect((await close({}, { ...TIMES, choice: { product: "classic" } })).status).toBe(200);
      expect(await stands()).toMatchObject({ tier: "classic", one_visit: "fitted" });
      expect(payments.made.links).toMatchObject([{ amount: 3_000_000, notes: { appointment_id: VISIT } }]);
    });

    it("keeps the choice with the close, whatever fails after it, and a payment owed back on the Tasks board", async () => {
      await paid(4_500_000);
      await asked("paid", "natural");
      const broken = { DB: failingAfterTheFirstBatch(env.DB) };
      const { deps, answer } = await closedWith({ ...TIMES, choice: { declined: true } }, broken);
      expect(answer.status).toBe(200);
      expect(await stands()).toMatchObject({ type: "consultation", one_visit: "declined", going_ahead: 0 });
      const { tasks } = await outstandingTasks(env.DB, NOW, TASK_SLA_HOURS);
      expect(tasks.map((task) => task.group)).toContain("payment_to_refund");
      expect(deps.alerts).toEqual([]);
    });

    it("tells Finance of a payment link the close stopped before, as nothing asks for it again", async () => {
      const broken = { DB: failingAfterTheFirstBatch(env.DB) };
      const { deps, answer } = await closedWith({ ...TIMES, choice: { product: "natural" } }, broken);
      expect(answer.status).toBe(200);
      expect(await stands()).toMatchObject({ type: "first_fit", tier: "natural", one_visit: "fitted" });
      expect(payments.made.links).toEqual([]);
      expect(deps.alerts).toEqual([
        `${ALERT_WORDS.payment_link_stopped({ visit: VISIT })} http://ops.localhost:4323/clients/${PERSON}/payments`,
      ]);
    });

    it("writes nothing where the phone records another choice as ops close, and then closes on that", async () => {
      const raced = { DB: racedBy(pieceLands, "INSERT INTO visit_outcomes") };
      const refused = await close({}, { ...TIMES, choice: { declined: true } }, raced);
      expect(refused.status).toBe(400);
      expect(await refused.json()).toMatchObject({ error: { fields: ["choice"] } });
      expect(await stands()).toMatchObject({ type: "first_fit", one_visit: "booked" });
      expect(await auditOf("visit.close")).toBeNull();
      expect(await asks()).toBeNull();

      expect((await close({}, TIMES)).status).toBe(200);
      expect(await statusOf()).toBe("completed");
      expect(await stands()).toEqual({
        type: "first_fit",
        tier: "natural",
        one_visit: "fitted",
        going_ahead: null,
        picked_tier: null,
      });
      expect((await auditOf("visit.close"))?.detail).toEqual({
        outcome: "done",
        decision: "fitted",
        product: "natural",
      });
      expect(payments.made.links).toMatchObject([{ amount: 4_500_000, notes: { appointment_id: VISIT } }]);
      const { tasks } = await outstandingTasks(env.DB, NOW, TASK_SLA_HOURS);
      expect(tasks.map((task) => task.group)).toEqual(expect.arrayContaining(["payment_owed", "fit_unsigned"]));
    });

    it("closes once, where the phone records what ops chose as they close", async () => {
      const raced = { DB: racedBy(pieceLands, "INSERT INTO visit_outcomes") };
      expect((await close({}, { ...TIMES, choice: { product: "natural" } }, raced)).status).toBe(200);
      expect(await stands()).toMatchObject({ type: "first_fit", tier: "natural", one_visit: "fitted" });
      expect(payments.made.links).toMatchObject([{ amount: 4_500_000 }]);
    });

    it("stands on what ops said, where a fit lands once the visit is closed, and tells them of it", async () => {
      const late = { DB: followedBy(pieceLands) };
      const { deps, answer } = await closedWith({ ...TIMES, choice: { declined: true } }, late);
      expect(answer.status).toBe(200);
      expect(await stands()).toMatchObject({ type: "consultation", one_visit: "declined", going_ahead: 0 });
      expect(payments.made.links).toEqual([]);
      expect(deps.alerts).toEqual([ALERT_WORDS.fit_undone({ visit: VISIT })]);
    });

    it("changes nothing where the phone's own close lands just before it", async () => {
      const phoneCloses = () =>
        env.DB.batch([
          env.DB.prepare(
            "UPDATE appointments SET status = 'completed', one_visit = 'fitted', tier = 'natural' WHERE id = ?1",
          ).bind(VISIT),
          env.DB.prepare(
            `INSERT INTO visit_outcomes (id, appointment_id, outcome, updated_at) VALUES ('o', ?1, 'done', ?2)`,
          ).bind(VISIT, THIS_MORNING),
        ]);
      const raced = { DB: racedBy(phoneCloses, "INSERT INTO visit_outcomes") };
      expect((await close({}, { ...TIMES, choice: { declined: true } }, raced)).status).toBe(409);
      expect(await stands()).toMatchObject({ type: "first_fit", tier: "natural", one_visit: "fitted" });
      expect(await auditOf("visit.close")).toBeNull();
    });

    it("writes what was decided in the close's audit entry", async () => {
      expect((await close({}, { ...TIMES, choice: { product: "natural", fit_later: true } })).status).toBe(200);
      expect((await auditOf("visit.close"))?.detail).toEqual({
        outcome: "done",
        decision: "fit_later",
        product: "natural",
      });
    });

    it("gives back what the client paid in the app where they decided against it at the visit", async () => {
      await paid(4_500_000);
      await asked("paid", "natural");
      expect((await close({}, { ...TIMES, choice: { declined: true } })).status).toBe(200);
      expect(await stands()).toMatchObject({ type: "consultation", one_visit: "declined" });
      expect(payments.made.refunds).toEqual([{ paymentId: "pay_visit", amount: 4_500_000 }]);
    });

    it("closes on what the technician's phone says, where that came before ops' close did", async () => {
      expect(await asks()).not.toBeNull();
      await pieceLands();
      expect((await close({}, { ...TIMES, choice: { product: "classic" } })).status).toBe(400);
      expect((await close({}, TIMES)).status).toBe(200);
      expect(await stands()).toMatchObject({ tier: "natural", one_visit: "fitted" });
      expect(payments.made.links).toMatchObject([{ amount: 4_500_000 }]);
    });

    it("is asked of no other visit, nor of one closed as partly done", async () => {
      expect((await close({}, { ...TIMES, outcome: "partial" })).status).toBe(200);
      await env.DB.prepare("UPDATE appointments SET one_visit = NULL WHERE id = ?1").bind(VISIT).run();
      expect(await asks()).toBeNull();
    });
  });

  it("records a fit closed by hand as done, with no sign-off on record, as declined, and gives Care its Tasks row", async () => {
    await visit("replacement", THIS_MORNING);
    const reason = "Imran's phone was stolen; the client confirmed the visit by phone";
    const body = { outcome: "done", started_at: today("09:20"), ended_at: today("10:50"), reason };
    expect((await close({}, body)).status).toBe(200);
    const signOff = await env.DB.prepare(
      "SELECT state, declined_reason, guarantee_days FROM fit_sign_offs WHERE appointment_id = ?1",
    )
      .bind(VISIT)
      .first();
    expect(signOff).toEqual({ state: "declined", declined_reason: CLOSED_BY_HAND, guarantee_days: 14 });
    const { tasks } = await outstandingTasks(env.DB, NOW, TASK_SLA_HOURS);
    expect(tasks).toContainEqual(expect.objectContaining({ group: "fit_unsigned", id: VISIT }));
  });

  it("closes a fit by hand as done with no sign-off asked, while clients sign off in no app", async () => {
    await visit("replacement", THIS_MORNING);
    const body = { outcome: "done", started_at: today("09:20"), ended_at: today("10:50"), reason: "Phone lost" };
    const app = appFor("local", fakeDependencies({ payments }), { clientSignOff: false }, "ops");
    const closed = await request(
      app,
      `/api/visits/${VISIT}/close`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "https://maneman.test" },
        body: JSON.stringify(body),
      },
      { MESSAGE_QUEUE: messages },
    );
    expect(closed.status).toBe(200);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM fit_sign_offs").first("n")).toBe(0);
  });

  it("closes a visit once: a second close is refused, and the first stands", async () => {
    await visit("service", THIS_MORNING);
    const first = { outcome: "done", started_at: today("09:20"), ended_at: today("10:50"), reason: "Phone lost" };
    expect((await close({}, first)).status).toBe(200);

    const second = await close(
      {},
      { outcome: "partial", started_at: today("09:30"), ended_at: today("10:00"), reason: "Again" },
    );
    expect(second.status).toBe(409);
    expect(await second.json()).toMatchObject({ error: { code: "already_closed" } });
    expect(await visitsRow()).toMatchObject({ outcome: "done", close_reason: "Phone lost" });
  });

  it("refuses a visit the technician's phone already closed, and one that was cancelled", async () => {
    await visit("service", THIS_MORNING);
    await env.DB.prepare(
      `INSERT INTO job_events (id, appointment_id, event_id, technician_id, kind, body, occurred_at, received_at,
         updated_at)
       VALUES ('event-1', ?1, 'event-outcome-01', 't1', 'outcome', '{"outcome":"done"}', ?2, ?2, ?2)`,
    )
      .bind(VISIT, NOW.toISOString())
      .run();
    const body = { outcome: "done", started_at: today("09:20"), ended_at: today("10:50"), reason: "Phone lost" };

    expect(await (await close({}, body)).json()).toMatchObject({ error: { code: "already_closed" } });
    await env.DB.prepare("DELETE FROM job_events").run();
    await env.DB.prepare("UPDATE appointments SET status = 'cancelled' WHERE id = ?1").bind(VISIT).run();
    expect(await (await close({}, body)).json()).toMatchObject({ error: { code: "already_closed" } });
    expect(await visitsRow()).toBeNull();
  });

  it("refuses a visit whose time has not come", async () => {
    await visit("service", TUESDAY_MORNING);
    const answer = await close(
      {},
      { outcome: "done", started_at: today("09:20"), ended_at: today("10:50"), reason: "Phone lost" },
    );
    expect(answer.status).toBe(409);
    expect(await answer.json()).toMatchObject({ error: { code: "too_early_to_close" } });
  });

  it("refuses times that end before they start, end after now, or fall on another day than the visit's", async () => {
    await visit("service", THIS_MORNING);
    const sent = [
      { started_at: today("10:50"), ended_at: today("09:20") },
      { started_at: today("11:00"), ended_at: today("12:30") },
      { started_at: "2026-09-20T04:00:00.000Z", ended_at: "2026-09-20T05:00:00.000Z" },
    ];
    for (const times of sent) {
      const answer = await close({}, { outcome: "done", ...times, reason: "Phone lost" });
      expect(answer.status).toBe(400);
      expect(await answer.json()).toMatchObject({ error: { code: "invalid_request" } });
    }
    const unreasoned = await close(
      {},
      { outcome: "done", started_at: today("09:20"), ended_at: today("10:50"), reason: " " },
    );
    expect(await unreasoned.json()).toMatchObject({ error: { code: "invalid_request", fields: ["reason"] } });
    expect(await statusOf()).toBe("scheduled");
  });

  it("answers not_found for no such visit", async () => {
    const answer = await close(
      {},
      { outcome: "done", started_at: today("09:20"), ended_at: today("10:50"), reason: "Phone lost" },
    );
    expect(answer.status).toBe(404);
  });
});

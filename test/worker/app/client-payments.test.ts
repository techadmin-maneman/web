// The client app's payments and documents. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { paymentEntries } from "../../../src/domain/money/client-payments.ts";
import { openSession } from "../../../src/domain/sign-in/sessions.ts";
import { appFor, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";

let client: App;
let cookie: string;

async function person(id: string, mobile: string) {
  await env.DB.prepare("INSERT INTO people (id, created_at, mobile_e164, name) VALUES (?1, ?2, ?3, 'Rohit Malhotra')")
    .bind(id, NOW.toISOString(), mobile)
    .run();
}

/** A finished visit, with the invoice Books holds for it; `issued` is false while that invoice is a draft. */
async function visit(id: string, personId: string, invoiceId: string | null, issued = true) {
  await env.DB.prepare(
    `INSERT INTO appointments (id, fsm_id, person_id, type, status, fsm_status, window_start, window_end,
       books_invoice_id, invoice_issued_at, fsm_modified_at, synced_at)
     VALUES (?1, ?2, ?3, 'first_fit', 'completed', 'Completed', '2026-09-10T04:30:00.000Z', '2026-09-10T07:30:00.000Z',
       ?4, ?5, ?6, ?6)`,
  )
    .bind(
      id,
      `fsm-${id}`,
      personId,
      invoiceId,
      invoiceId !== null && issued ? NOW.toISOString() : null,
      NOW.toISOString(),
    )
    .run();
}

async function payment(id: string, personId: string, appointmentId: string | null, createdAt: string) {
  await env.DB.prepare(
    `INSERT INTO payments (id, reference, person_id, appointment_id, razorpay_payment_id, amount, currency, method,
       status, created_at, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, 3000000, 'INR', 'upi', 'captured', ?6, ?6)`,
  )
    .bind(id, `MM-2026-${id.slice(-4)}`, personId, appointmentId, `pay_${id}`, createdAt)
    .run();
}

const get = (path: string) => request(client, path, { headers: { Cookie: cookie } });

const P1 = "11111111-1111-4111-8111-111111111111";
const VISIT = "22222222-2222-4222-8222-222222222222";
const PAY_OLD = "33333333-3333-4333-8333-333333330001";
const PAY_NEW = "33333333-3333-4333-8333-333333330002";

beforeEach(async () => {
  client = appFor("local", fakeDependencies(), {}, "client");
  await markDatabase();
  await person(P1, "+919810000001");
  cookie = `mm_app=${await openSession(env.DB, { kind: "client", subjectId: P1, deviceLabel: null, now: NOW })}`;
});

/** A refund made at one moment, and heard of last at another: when it failed, for one that did. */
async function refund(
  id: string,
  paymentId: string,
  status: "created" | "processed" | "failed",
  createdAt: string,
  updatedAt = createdAt,
  amount = 200000,
) {
  await env.DB.prepare(
    `INSERT INTO refunds (id, payment_id, razorpay_refund_id, amount, status, speed, created_at, updated_at)
     VALUES (?1, ?2, ?3, ?7, ?4, 'normal', ?5, ?6)`,
  )
    .bind(id, paymentId, `rfnd_${id}`, status, createdAt, updatedAt, amount)
    .run();
}

const REFUND = "55555555-5555-4555-8555-555555555555";

interface Page {
  readonly open_refunds: { readonly id: string; readonly status: string }[];
}

/** The split a hold priced the payment at, kept on it when it was captured. */
const priced = (id: string, amountExGst: number, percent: number) =>
  env.DB.prepare("UPDATE payments SET amount_ex_gst = ?2, gst_percent = ?3 WHERE id = ?1")
    .bind(id, amountExGst, percent)
    .run();

describe("GET /api/payments", () => {
  it("lists payments and refunds as one list, newest first, each split at the rate it was sold at", async () => {
    await visit(VISIT, P1, "stub-41");
    await payment(PAY_OLD, P1, VISIT, "2026-09-01T06:00:00.000Z");
    await priced(PAY_OLD, 2542373, 18);
    await payment(PAY_NEW, P1, null, "2026-09-15T06:00:00.000Z");
    await refund(REFUND, PAY_OLD, "created", "2026-09-10T06:00:00.000Z");
    const { entries } = await (await get("/api/payments")).json<{ entries: Record<string, unknown>[] }>();
    expect(entries).toEqual([
      // No hold or link priced it, so no rate is known: never split at a guessed one.
      expect.objectContaining({
        kind: "payment",
        id: PAY_NEW,
        date: "2026-09-15",
        amount: 3000000,
        amount_ex_gst: null,
        gst_percent: null,
        visit: null,
        booking: null,
      }),
      expect.objectContaining({
        kind: "refund",
        id: REFUND,
        payment_id: PAY_OLD,
        amount: 200000,
        amount_ex_gst: 169492,
        gst_percent: 18,
        status: "created",
        destination: "upi",
        speed: "normal",
      }),
      expect.objectContaining({
        kind: "payment",
        id: PAY_OLD,
        reference: "MM-2026-0001",
        amount: 3000000,
        amount_ex_gst: 2542373,
        gst_percent: 18,
        status: "captured",
        method: "upi",
        visit: { id: VISIT, date: "2026-09-10", type: "first_fit" },
        booking: null,
      }),
    ]);
  });

  it("leaves out a failed attempt", async () => {
    await payment(PAY_OLD, P1, null, "2026-09-01T06:00:00.000Z");
    await env.DB.prepare("UPDATE payments SET status = 'failed' WHERE id = ?1").bind(PAY_OLD).run();
    expect((await (await get("/api/payments")).json<{ entries: unknown[] }>()).entries).toEqual([]);
    expect((await get(`/api/payments/${PAY_OLD}`)).status).toBe(404);
  });

  it("shows a payment with its visit's invoice, and a refund with its destination", async () => {
    await visit(VISIT, P1, "stub-41");
    await payment(PAY_OLD, P1, VISIT, "2026-09-01T06:00:00.000Z");
    await refund(REFUND, PAY_OLD, "processed", "2026-09-02T06:00:00.000Z");
    expect(await (await get(`/api/payments/${PAY_OLD}`)).json()).toMatchObject({
      kind: "payment",
      documents: { invoice: VISIT, receipt: null },
    });
    expect(await (await get(`/api/payments/${REFUND}`)).json()).toMatchObject({
      kind: "refund",
      date: "2026-09-02",
      status: "processed",
      destination: "upi",
    });
  });

  // The payment stays paid while a refund is on its way, so its page alone says what is coming back.
  it("gives a payment's page its refunds on their way or delayed, oldest first, and none that is back", async () => {
    await payment(PAY_OLD, P1, null, "2026-09-01T06:00:00.000Z");
    await payment(PAY_NEW, P1, null, "2026-09-02T06:00:00.000Z");
    const open = (nth: number) => `55555555-5555-4555-8555-55555555555${String(nth)}`;
    await refund(open(1), PAY_OLD, "failed", "2026-09-12T06:00:00.000Z");
    await refund(open(2), PAY_OLD, "created", "2026-09-10T06:00:00.000Z");
    await refund(open(3), PAY_OLD, "processed", "2026-09-09T06:00:00.000Z");
    expect(await (await get(`/api/payments/${PAY_OLD}`)).json()).toMatchObject({
      status: "captured",
      open_refunds: [
        { id: open(2), date: "2026-09-10", amount: 200000, status: "created", speed: "normal" },
        { id: open(1), date: "2026-09-12", amount: 200000, status: "failed", speed: "normal" },
      ],
    });
    expect(await (await get(`/api/payments/${PAY_NEW}`)).json()).toMatchObject({
      open_refunds: [],
      custom_order: false,
    });
  });

  // Ops make a refund Razorpay failed again as a new one, and the failed one stays failed.
  it("leaves out of a payment's page a delayed refund made again since, on its way and once it is back", async () => {
    await payment(PAY_OLD, P1, null, "2026-09-01T06:00:00.000Z");
    const [failed, again] = [REFUND, "55555555-5555-4555-8555-555555555556"];
    await refund(failed, PAY_OLD, "failed", "2026-09-10T06:00:00.000Z");
    await refund(again, PAY_OLD, "created", "2026-09-11T06:00:00.000Z");
    const openOnPage = async () => (await (await get(`/api/payments/${PAY_OLD}`)).json<Page>()).open_refunds;
    expect(await openOnPage()).toMatchObject([{ id: again, status: "created" }]);
    await env.DB.prepare("UPDATE refunds SET status = 'processed' WHERE id = ?1").bind(again).run();
    expect(await openOnPage()).toEqual([]);
  });

  it("keeps on a payment's page a part refund that failed after another part was asked for", async () => {
    await payment(PAY_OLD, P1, null, "2026-09-01T06:00:00.000Z");
    const other = "55555555-5555-4555-8555-555555555556";
    await refund(REFUND, PAY_OLD, "failed", "2026-09-10T06:00:00.000Z", "2026-09-10T08:00:00.000Z");
    await refund(other, PAY_OLD, "created", "2026-09-10T06:05:00.000Z");
    expect(await (await get(`/api/payments/${PAY_OLD}`)).json()).toMatchObject({
      open_refunds: [
        { id: REFUND, status: "failed" },
        { id: other, status: "created" },
      ],
    });
    expect(await (await get(`/api/payments/${REFUND}`)).json()).toMatchObject({ status: "failed", made_again: false });
  });

  it("leaves nothing delayed on a payment all given back, however late its failed refund was heard of", async () => {
    await payment(PAY_OLD, P1, null, "2026-09-01T06:00:00.000Z");
    await refund(REFUND, PAY_OLD, "failed", "2026-09-10T06:00:00.000Z", "2026-09-12T06:00:00.000Z");
    await refund("55555555-5555-4555-8555-555555555556", PAY_OLD, "processed", "2026-09-11T06:00:00.000Z");
    await env.DB.prepare("UPDATE payments SET status = 'refunded', refunded_amount = amount WHERE id = ?1")
      .bind(PAY_OLD)
      .run();
    expect(await (await get(`/api/payments/${PAY_OLD}`)).json()).toMatchObject({ open_refunds: [] });
  });

  it("says in the list and on its own page that a failed refund was made again, and of no other refund", async () => {
    await payment(PAY_OLD, P1, null, "2026-09-01T06:00:00.000Z");
    const again = "55555555-5555-4555-8555-555555555556";
    await refund(REFUND, PAY_OLD, "failed", "2026-09-10T06:00:00.000Z");
    const listed = async () =>
      (await (await get("/api/payments")).json<{ entries: { id: string; made_again?: boolean }[] }>()).entries.flatMap(
        ({ id, made_again: made }) => (made === undefined ? [] : [[id, made]]),
      );
    expect(await listed()).toEqual([[REFUND, false]]);
    await refund(again, PAY_OLD, "created", "2026-09-11T06:00:00.000Z");
    expect(await listed()).toEqual([
      [again, false],
      [REFUND, true],
    ]);
    expect(await (await get(`/api/payments/${REFUND}`)).json()).toMatchObject({ status: "failed", made_again: true });
  });

  it("says a failed refund was made again only once as much as it was has been asked for since", async () => {
    await payment(PAY_OLD, P1, null, "2026-09-01T06:00:00.000Z");
    const failedAt = "2026-09-10T06:00:00.000Z";
    await refund(REFUND, PAY_OLD, "failed", failedAt);
    const [first, second] = ["55555555-5555-4555-8555-555555555556", "55555555-5555-4555-8555-555555555557"];
    await refund(first, PAY_OLD, "processed", "2026-09-10T06:30:00.000Z", undefined, 199999);
    const own = async () => (await get(`/api/payments/${REFUND}`)).json();
    expect(await own()).toMatchObject({ made_again: false });
    expect(await (await get(`/api/payments/${PAY_OLD}`)).json()).toMatchObject({
      open_refunds: [{ id: REFUND, status: "failed", amount: 1 }],
    });
    await refund(second, PAY_OLD, "created", "2026-09-10T07:00:00.000Z", undefined, 1);
    expect(await own()).toMatchObject({ made_again: true });
  });

  it("shows a delayed refund for what is left of it, nothing once closed for less, and whole once all was sent", async () => {
    await payment(PAY_OLD, P1, null, "2026-09-01T06:00:00.000Z");
    const [part, rest] = ["55555555-5555-4555-8555-555555555556", "55555555-5555-4555-8555-555555555557"];
    await refund(REFUND, PAY_OLD, "failed", "2026-09-10T06:00:00.000Z", undefined, 500000);
    await refund(part, PAY_OLD, "processed", "2026-09-11T06:00:00.000Z", undefined, 300000);
    const listed = async () =>
      (await (await get("/api/payments")).json<{ entries: { id: string; kind: string; amount: number }[] }>()).entries
        .filter((entry) => entry.kind === "refund")
        .map((entry) => [entry.id, entry.amount]);
    const own = () => get(`/api/payments/${REFUND}`);
    const openOnPage = async () => (await (await get(`/api/payments/${PAY_OLD}`)).json<Page>()).open_refunds;

    expect(await listed()).toEqual([
      [part, 300000],
      [REFUND, 200000],
    ]);
    expect(await (await own()).json()).toMatchObject({ amount: 200000, made_again: false });
    expect(await openOnPage()).toMatchObject([{ id: REFUND, amount: 200000 }]);

    await env.DB.prepare("UPDATE refunds SET left_closed = IIF(status = 'failed', 'failed', 'sent')").run();
    expect(await listed()).toEqual([[part, 300000]]);
    expect((await own()).status).toBe(404);
    expect(await openOnPage()).toEqual([]);
    const forOps = await paymentEntries(env.DB, P1, NOW, "ops");
    expect(forOps.find((entry) => entry.id === REFUND)).toMatchObject({ amount: 500000 });

    await env.DB.prepare("UPDATE refunds SET left_closed = NULL").run();
    await refund(rest, PAY_OLD, "created", "2026-09-12T06:00:00.000Z", undefined, 200000);
    expect(await (await own()).json()).toMatchObject({ amount: 500000, made_again: true });
  });

  it("never says more is delayed than is left of the payment", async () => {
    await payment(PAY_OLD, P1, null, "2026-09-01T06:00:00.000Z");
    const part = "55555555-5555-4555-8555-555555555556";
    await refund(REFUND, PAY_OLD, "failed", "2026-09-10T06:00:00.000Z", "2026-09-12T06:00:00.000Z", 3000000);
    await refund(part, PAY_OLD, "created", "2026-09-11T06:00:00.000Z", undefined, 1800000);
    expect(await (await get(`/api/payments/${PAY_OLD}`)).json()).toMatchObject({
      open_refunds: [
        { id: REFUND, status: "failed", amount: 1200000 },
        { id: part, status: "created", amount: 1800000 },
      ],
    });
  });

  it("does not show another client's payment or refund", async () => {
    await person("p2", "+919810000002");
    await payment(PAY_OLD, "p2", null, "2026-09-01T06:00:00.000Z");
    await refund(REFUND, PAY_OLD, "created", "2026-09-02T06:00:00.000Z");
    expect((await get(`/api/payments/${PAY_OLD}`)).status).toBe(404);
    expect((await get(`/api/payments/${REFUND}`)).status).toBe(404);
    expect((await (await get("/api/payments")).json<{ entries: unknown[] }>()).entries).toEqual([]);
  });
});

// A payment for a booking still being made was "Payment", and its tax invoice "taking longer than it should" a week
// before the visit.
describe("GET /api/payments, a booking paid for and not yet a visit", () => {
  const ORDER = "order_held_1";

  async function paidHold() {
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO technicians (id, fsm_id, name, initials, active, updated_at) VALUES ('t1', 'resource-1', 'Imran Qureshi', 'IQ', 1, ?1)",
      ).bind(NOW.toISOString()),
      env.DB.prepare(
        `INSERT INTO slot_holds (id, person_id, type, date, window_label, technician_id, start_unit, amount,
           amount_ex_gst, gst_percent, state, razorpay_order_id, expires_at, created_at, updated_at, confirmed_at)
         VALUES ('hold-1', ?1, 'first_fit', '2026-09-24', 'morning', 't1', 0, 2700000, 2700000, 0, 'held', ?2, ?3, ?3,
           ?3, ?3)`,
      ).bind(P1, ORDER, NOW.toISOString()),
    ]);
    await payment(PAY_OLD, P1, null, "2026-09-15T06:00:00.000Z");
    await env.DB.prepare("UPDATE payments SET razorpay_order_id = ?2 WHERE id = ?1").bind(PAY_OLD, ORDER).run();
  }

  it("names what is being booked, and says it is still being booked", async () => {
    await paidHold();
    expect(await (await get(`/api/payments/${PAY_OLD}`)).json()).toMatchObject({
      visit: null,
      booking: { type: "first_fit", date: "2026-09-24", under_way: true },
    });
  });

  it("says the booking is no longer being made once it is refunded, on the payment and on its refund", async () => {
    await paidHold();
    await env.DB.prepare("UPDATE slot_holds SET state = 'released', refunded_at = ?1").bind(NOW.toISOString()).run();
    await refund(REFUND, PAY_OLD, "processed", "2026-09-16T06:00:00.000Z");
    const { entries } = await (await get("/api/payments")).json<{ entries: Record<string, unknown>[] }>();
    const gone = { type: "first_fit", date: "2026-09-24", under_way: false };
    expect(entries).toEqual([
      expect.objectContaining({ kind: "refund", id: REFUND, booking: gone }),
      expect.objectContaining({ kind: "payment", id: PAY_OLD, booking: gone }),
    ]);
  });
});

// A no-show and a credit never appeared in Payments, though each took or kept something.
describe("GET /api/payments, what else a visit took", () => {
  interface Body {
    entries: { id: string; no_show: unknown }[];
    credits: {
      id: string;
      event: string;
      visits: number;
      visit: { id: string } | null;
      source: string | null;
      referral_side: string | null;
      no_show: unknown;
    }[];
  }
  const payments = async () => (await get("/api/payments")).json<Body>();

  /** A visit Rohit was not home for, with the case the technician's close opened. */
  async function notHome(decision: "undecided" | "charged" | "waived") {
    await visit(VISIT, P1, null);
    await env.DB.batch([
      env.DB.prepare("UPDATE appointments SET status = 'terminated', fsm_status = 'Terminated'"),
      env.DB.prepare(
        "INSERT INTO technicians (id, fsm_id, name, initials, active, updated_at) VALUES ('t1', 'resource-1', 'Imran Qureshi', 'IQ', 1, ?1)",
      ).bind(NOW.toISOString()),
      env.DB.prepare(
        `INSERT INTO checkins (id, appointment_id, technician_id, at, lat, lng, radius_m, passed, created_at)
         VALUES ('checkin-1', ?1, 't1', '2026-09-10T04:32:00.000Z', 28.4, 77.0, 200, 1, '2026-09-10T04:32:00.000Z')`,
      ).bind(VISIT),
      env.DB.prepare(
        `INSERT INTO no_show_cases (id, checkin_id, appointment_id, wait_started_at, wait_ends_at, closed_at,
           decision, created_at)
         VALUES ('case-1', 'checkin-1', ?1, '2026-09-10T04:32:00.000Z', '2026-09-10T04:47:00.000Z',
           '2026-09-10T04:48:00.000Z', ?2, '2026-09-10T04:48:00.000Z')`,
      ).bind(VISIT, decision),
    ]);
  }

  async function credits(...entries: [id: string, kind: string, visits: number, source: string, sourceId: string][]) {
    await env.DB.batch(
      entries.map(([id, kind, visits, source, sourceId], index) =>
        env.DB.prepare(
          `INSERT INTO credit_ledger (id, person_id, kind, visits, grant_id, source_kind, source_id, expires_at,
             created_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`,
        ).bind(
          id,
          P1,
          kind,
          visits,
          kind === "grant" ? null : "grant-1",
          source,
          sourceId,
          kind === "grant" ? "2027-09-01T18:29:59.999Z" : null,
          `2026-09-0${String(index + 1)}T06:00:00.000Z`,
        ),
      ),
    );
  }

  it("says of a visit's payment that nobody was home, how long we waited, and the ruling", async () => {
    await notHome("charged");
    await payment(PAY_OLD, P1, VISIT, "2026-09-01T06:00:00.000Z");
    expect((await payments()).entries).toEqual([
      // Charged before a charge recorded what it took, so there is nothing to dispute.
      expect.objectContaining({
        id: PAY_OLD,
        no_show: {
          decision: "charged",
          waited_minutes: 16,
          charge: null,
          dispute: null,
          disputable: false,
          dispute_closed_at: null,
          dispute_until: null,
        },
      }),
    ]);
  });

  it("lists every change to the credits, newest first, each with the visit it was for", async () => {
    await visit(VISIT, P1, null);
    await credits(["grant-1", "grant", 3, "referral", "referral-1"], ["redeem-1", "redeem", -1, "appointment", VISIT]);
    expect((await payments()).credits).toEqual([
      {
        id: "redeem-1",
        date: "2026-09-02",
        event: "used",
        visits: -1,
        visit: { id: VISIT, date: "2026-09-10", type: "first_fit" },
        source: null,
        referral_side: null,
        no_show: null,
      },
      {
        id: "grant-1",
        date: "2026-09-01",
        event: "added",
        visits: 3,
        visit: null,
        source: "referral",
        referral_side: null,
        no_show: null,
      },
    ]);
  });

  // An invited friend read the referrer's line, "a friend you invited was fitted", for their own visits.
  it("says which side of an invite its visits were for: the friend fitted through it, or the referrer", async () => {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO people (id, created_at, mobile_e164, name) VALUES
           ('referrer-1', ?1, '+919810000009', 'Arjun Mehta'), ('friend-1', ?1, '+919810000008', 'Kabir Singh')`,
      ).bind(NOW.toISOString()),
      env.DB.prepare(
        `INSERT INTO referral_codes (code, person_id, created_at, updated_at)
         VALUES ('AM7K2Q', 'referrer-1', ?1, ?1), ('RM4P9X', ?2, ?1, ?1)`,
      ).bind(NOW.toISOString(), P1),
      env.DB.prepare(
        `INSERT INTO referral_attributions (id, code, referred_person_id, first_touch_at, via, created_at, updated_at)
         VALUES ('came-with', 'AM7K2Q', ?1, ?2, 'consultation', ?2, ?2),
           ('sent', 'RM4P9X', 'friend-1', ?2, 'consultation', ?2, ?2)`,
      ).bind(P1, NOW.toISOString()),
    ]);
    await credits(
      ["grant-1", "grant", 3, "referral", "came-with"],
      ["grant-2", "grant", 3, "referral", "sent"],
      ["grant-3", "grant", 1, "ops", "goodwill-1"],
    );
    const sides = (await payments()).credits.map((line) => [line.id, line.source, line.referral_side]);
    expect(sides).toEqual([
      ["grant-3", "ops", null],
      ["grant-2", "referral", "referrer"],
      ["grant-1", "referral", "friend"],
    ]);
  });

  it("says a credit is lost on a visit cancelled inside 24 hours, and back on one cancelled in time", async () => {
    await visit(VISIT, P1, null);
    await credits(["grant-1", "grant", 3, "referral", "referral-1"], ["redeem-1", "redeem", -1, "appointment", VISIT]);
    await env.DB.prepare(
      `INSERT INTO visit_changes (id, appointment_id, person_id, kind, notice, was_start, refund_amount, created_at)
       VALUES ('c1', ?1, ?2, 'cancelled', 'late', '2026-09-10T04:30:00.000Z', 0, ?3)`,
    )
      .bind(VISIT, P1, NOW.toISOString())
      .run();
    expect((await payments()).credits[0]).toMatchObject({ id: "redeem-1", event: "lost" });

    await env.DB.prepare("UPDATE visit_changes SET notice = 'free'").run();
    await env.DB.prepare(
      `INSERT INTO credit_ledger (id, person_id, kind, visits, grant_id, source_kind, source_id, created_at)
       VALUES ('restore-1', ?1, 'restore', 1, 'grant-1', 'appointment', ?2, '2026-09-05T06:00:00.000Z')`,
    )
      .bind(P1, VISIT)
      .run();
    expect((await payments()).credits.map((line) => line.event)).toEqual(["returned", "used", "added"]);
  });

  it("says a credit is lost on a no-show ops charged", async () => {
    await notHome("charged");
    await credits(["grant-1", "grant", 3, "referral", "referral-1"], ["redeem-1", "redeem", -1, "appointment", VISIT]);
    expect((await payments()).credits[0]).toMatchObject({
      event: "lost",
      no_show: { decision: "charged", waited_minutes: 16 },
    });
  });

  // A charge of nothing, or a disputed charge ops refunded, gives the credit back
  // (docs/decisions/0096-a-no-shows-charge-and-its-dispute.md): it was used, and returned, never lost.
  it("says a credit a charged no-show gave back was used, then returned", async () => {
    await notHome("charged");
    await credits(
      ["grant-1", "grant", 3, "referral", "referral-1"],
      ["redeem-1", "redeem", -1, "appointment", VISIT],
      ["restore-1", "restore", 1, "appointment", VISIT],
    );
    expect((await payments()).credits.map((line) => line.event)).toEqual(["returned", "used", "added"]);
  });
});

describe("GET /api/payments/:id/receipt", () => {
  const recorded = (id: string, booksPaymentId: string) =>
    env.DB.prepare("UPDATE payments SET books_payment_id = ?1 WHERE id = ?2").bind(booksPaymentId, id).run();

  it("offers the receipt once Books has the payment, and streams it", async () => {
    await payment(PAY_OLD, P1, null, "2026-09-01T06:00:00.000Z");
    expect((await get(`/api/payments/${PAY_OLD}/receipt`)).status).toBe(409);
    await recorded(PAY_OLD, "stub-payment-1");
    expect(await (await get(`/api/payments/${PAY_OLD}`)).json()).toMatchObject({
      documents: { invoice: null, receipt: PAY_OLD },
    });
    const response = await get(`/api/payments/${PAY_OLD}/receipt`);
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/pdf");
    expect(response.headers.get("Content-Disposition")).toBe('inline; filename="receipt.pdf"');
    expect(await response.text()).toMatch(/^%PDF-1\.4/);
  });

  it("says not ready while Books cannot find it, and not found for another client's payment", async () => {
    await payment(PAY_OLD, P1, null, "2026-09-01T06:00:00.000Z");
    await recorded(PAY_OLD, "gone-1");
    expect((await get(`/api/payments/${PAY_OLD}/receipt`)).status).toBe(409);
    await person("p2", "+919810000002");
    await payment(PAY_NEW, "p2", null, "2026-09-01T06:00:00.000Z");
    await recorded(PAY_NEW, "stub-payment-2");
    expect((await get(`/api/payments/${PAY_NEW}/receipt`)).status).toBe(404);
  });
});

describe("GET /api/documents/:id", () => {
  it("streams a visit's invoice from Books", async () => {
    await visit(VISIT, P1, "stub-41");
    const response = await get(`/api/documents/${VISIT}`);
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/pdf");
    expect(await response.text()).toMatch(/^%PDF-1\.4/);
  });

  it("says not ready while Books has not raised the invoice, and not found for another client's visit", async () => {
    await visit(VISIT, P1, null);
    expect((await get(`/api/documents/${VISIT}`)).status).toBe(409);
    await person("p2", "+919810000002");
    const theirs = "44444444-4444-4444-8444-444444444444";
    await visit(theirs, "p2", "stub-42");
    expect((await get(`/api/documents/${theirs}`)).status).toBe(404);
  });

  // Every view fetched the PDF from Books, so a Zoho outage or a spent day's quota closed every client's documents.
  it("keeps the invoice once viewed, counted on the storage meter, and serves it after without asking Books", async () => {
    await visit(VISIT, P1, "stub-41");
    expect((await get(`/api/documents/${VISIT}`)).status).toBe(200);
    const key = `documents/${P1}/invoice-stub-41.pdf`;
    expect(await env.CLIENT_PHOTOS.head(key)).not.toBeNull();
    expect(await env.DB.prepare("SELECT key FROM stored_objects WHERE key = ?1").bind(key).first("key")).toBe(key);

    const books = fakeDependencies().books;
    const askedBooks: string[] = [];
    const offline = {
      ...books,
      invoicePdf: (id: string) => {
        askedBooks.push(id);
        return Promise.resolve(null);
      },
    };
    client = appFor("local", fakeDependencies({ books: offline }), {}, "client");
    const again = await get(`/api/documents/${VISIT}`);
    expect(again.status).toBe(200);
    expect(await again.text()).toMatch(/^%PDF-1\.4/);
    expect(askedBooks).toEqual([]);
  });

  // A draft can still be edited, renumbered or deleted, so it is not a document the client may open (ADR 0056).
  it("says not ready while the invoice Books holds is still a draft", async () => {
    await visit(VISIT, P1, "stub-41", false);
    await payment(PAY_OLD, P1, VISIT, "2026-09-01T06:00:00.000Z");
    expect((await get(`/api/documents/${VISIT}`)).status).toBe(409);
    expect(await (await get(`/api/payments/${PAY_OLD}`)).json()).toMatchObject({ documents: { invoice: null } });
  });
});

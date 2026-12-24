// The two-hour reminder before a consultation (src/domain/messages/visit-messages.ts) and the nudges
// (src/domain/visits/nudges.ts). NOW is Monday 21 September 2026, 12 noon in India; the evening's messages go from
// 6 pm.
//
// What these hold: a consultation, or a consultation and fit, reminded once, two hours before; a client going ahead
// nudged to book the first fit two days and a week after their consultation, until a fit is booked or a hair system
// is on order for them; a Google review asked of every client once, a week after a first fit; a friend's invite asked
// once, after the second service visit; the nudges only with the launch alert's consent; and none of it written while
// its template awaits WhatsApp's approval, or a review while no link is set.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { composeVisitMessage } from "../../../src/domain/messages/visit-message-text.ts";
import { stalenessOf } from "../../../src/domain/messages/visit-messages.ts";
import { composeNudge, type NudgeKind } from "../../../src/domain/visits/nudges.ts";
import { STOP_LINKS } from "../../../src/config/message-templates.ts";
import { aConsent, aPerson, aTechnician, aVisit, dropTemplates, markTemplate } from "../fixtures/index.ts";
import { nudge, remindOfDemosSoon } from "../flows/timed-pass.ts";
import { markDatabase, NOW } from "../basics.ts";

const PERSON = "11111111-1111-4111-8111-111111111111";
const REVIEW = "https://g.page/r/test-review/review";
/** Every template approved, and the review link set. */
const APPROVED = { awaiting: new Set<never>(), reviewLink: REVIEW };
/** 6 pm in India on Monday 21 September. */
const EVENING = new Date("2026-09-21T12:30:00Z");
const HOUR = 18;
const MINUTE = 60_000;

async function visit(
  type: "consultation" | "first_fit" | "service",
  start: string,
  options: { status?: string; lostReason?: string | null; bookedAt?: string; oneVisit?: "booked" } = {},
): Promise<string> {
  const status = options.status ?? "completed";
  const { id = "" } = await aVisit({
    person_id: PERSON,
    type,
    one_visit: options.oneVisit ?? null,
    status,
    window_start: start,
    technician_id: "t1",
    first_seen_at: options.bookedAt ?? "2026-09-01T06:30:00.000Z",
  });
  if (status === "completed") {
    const end = new Date(Date.parse(start) + 90 * MINUTE).toISOString();
    await env.DB.prepare(
      `INSERT INTO visit_outcomes (id, appointment_id, started_at, ended_at, duration_minutes, outcome, lost_reason,
         updated_at)
       VALUES (?1, ?1, ?2, ?3, 90, 'done', ?4, ?3)`,
    )
      .bind(id, start, end, options.lostReason ?? null)
      .run();
  }
  return id;
}

const queued = async () =>
  (
    await env.DB.prepare("SELECT kind, subject_id FROM outbound_messages ORDER BY kind, created_at").all<{
      kind: string;
      subject_id: string;
    }>()
  ).results;

const compose = (kind: NudgeKind, visitId: string, reviewLink: string | null = REVIEW) =>
  composeNudge(env.DB, { kind, visitId, personId: PERSON }, reviewLink);

beforeEach(async () => {
  await markDatabase();
  await aTechnician({ id: "t1" });
  await aPerson({ id: PERSON, mobile_e164: "+919810000001" });
  await aConsent(PERSON);
  await aConsent(PERSON, { purpose: "whatsapp_launches", notice_version: "whatsapp-launches-v1" });
});

describe("a consultation's reminder", () => {
  const inMinutes = (minutes: number) => new Date(NOW.getTime() + minutes * MINUTE).toISOString();

  it("goes once, within two hours of it, and not for one booked within them or further off", async () => {
    const soon = await visit("consultation", inMinutes(100), { status: "scheduled" });
    await visit("consultation", inMinutes(110), { status: "scheduled", bookedAt: inMinutes(-5) });
    await visit("consultation", inMinutes(180), { status: "scheduled" });
    await visit("service", inMinutes(90), { status: "scheduled" });
    const oneVisit = await visit("first_fit", inMinutes(105), { status: "scheduled", oneVisit: "booked" });

    expect(await remindOfDemosSoon(NOW, APPROVED.awaiting)).toHaveLength(2);
    expect(await remindOfDemosSoon(new Date(NOW.getTime() + 15 * MINUTE), APPROVED.awaiting)).toEqual([]);
    expect((await queued()).map((row) => row.subject_id).sort()).toEqual([soon, oneVisit].sort());
    expect(await composeVisitMessage(env.DB, "consultation_soon", soon, PERSON)).toEqual({
      template: "consultation_soon_v1",
      params: ["Rohit", "demo", "Mon 21 Sep", expect.any(String) as string, "your technician", "", "", ""],
      hindi: { 2: "डेमो", 3: "सोम 21 सितंबर", 4: expect.any(String) as string, 5: "आपके टेक्नीशियन" },
    });
  });

  it("is not sent once the consultation has moved to another day", async () => {
    const soon = await visit("consultation", new Date(NOW.getTime() + 100 * MINUTE).toISOString(), {
      status: "scheduled",
    });
    await remindOfDemosSoon(NOW, APPROVED.awaiting);
    const about = { appointmentId: soon, writtenAt: NOW, visitWas: null, now: NOW };
    const check = { db: env.DB, kind: "consultation_soon" as const, ...about };
    expect(await stalenessOf(check)).toEqual({ untrue: { tomorrow: "the demo is not tomorrow" } });
    await env.DB.prepare("UPDATE appointments SET window_start = '2026-09-22T06:30:00.000Z' WHERE id = ?1")
      .bind(soon)
      .run();
    const far = "the demo is no longer in two hours";
    expect(await stalenessOf(check)).toEqual({ untrue: { soon: far, counted: far, today: "the demo is not today" } });
  });

  it("is not written while its template awaits WhatsApp's approval", async () => {
    await visit("consultation", inMinutes(100), { status: "scheduled" });
    await markTemplate("awaiting", "consultation_soon_v1");
    expect(await remindOfDemosSoon(NOW)).toEqual([]);
    expect(await queued()).toEqual([]);
    await markTemplate("approved", "consultation_soon_v1");
    expect(await remindOfDemosSoon(NOW)).toHaveLength(1);
  });

  it("is written where the templates cannot be read, as the code has it approved", async () => {
    await visit("consultation", inMinutes(100), { status: "scheduled" });
    await dropTemplates();
    expect(await remindOfDemosSoon(NOW)).toHaveLength(1);
  });
});

describe("the nudges to book the fit", () => {
  it("go two days and a week after a consultation the client is going ahead from, once each, from the evening", async () => {
    const demo = await visit("consultation", "2026-09-19T04:30:00.000Z");
    await visit("consultation", "2026-09-18T04:30:00.000Z"); // a day more: neither, on either evening
    const aWeekOn = new Date(EVENING.getTime() + 5 * 24 * 60 * MINUTE);

    expect(await nudge(NOW, HOUR, APPROVED)).toEqual([]);
    for (const now of [EVENING, aWeekOn]) {
      expect(await nudge(now, HOUR, APPROVED)).toHaveLength(1);
      expect(await nudge(now, HOUR, APPROVED)).toEqual([]);
    }
    expect(await queued()).toEqual([
      { kind: "fit_last_nudge", subject_id: demo },
      { kind: "fit_nudge", subject_id: demo },
    ]);
    expect(await compose("fit_nudge", demo)).toEqual({ template: "fit_nudge_v1", params: ["Rohit"], hindi: {} });
    expect(await compose("fit_last_nudge", demo)).toEqual({
      template: "fit_last_nudge_v1",
      params: ["Rohit"],
      hindi: {},
    });
  });

  it("go to no one with a reason not to go ahead or a fit booked, and one queued is let go once a fit is", async () => {
    await visit("consultation", "2026-09-19T04:30:00.000Z", { lostReason: "price" });
    await nudge(EVENING, HOUR, APPROVED);
    expect(await queued()).toEqual([]);

    const consulted = await visit("consultation", "2026-09-14T04:30:00.000Z");
    await nudge(EVENING, HOUR, APPROVED);
    await visit("first_fit", "2026-09-25T04:30:00.000Z", { status: "scheduled" });
    expect(await compose("fit_last_nudge", consulted)).toEqual({ skip: "a fit is booked" });
    await env.DB.prepare("DELETE FROM outbound_messages").run();
    await nudge(EVENING, HOUR, APPROVED);
    expect(await queued()).toEqual([]);
  });
});

describe("the nudges to book the fit, for a client whose hair system is on order", () => {
  it("are not written for a first fit made to order, nor a custom order not cancelled or refunded", async () => {
    const consulted = await visit("consultation", "2026-09-19T04:30:00.000Z");
    await env.DB.prepare(
      `INSERT INTO made_to_order_asks (id, person_id, kind, tier, requested_at)
       VALUES ('mto-1', ?1, 'first_fit', 'essential', '2026-09-19T06:30:00.000Z')`,
    )
      .bind(PERSON)
      .run();
    await nudge(EVENING, HOUR, APPROVED);
    expect(await queued()).toEqual([]);
    expect(await compose("fit_nudge", consulted)).toEqual({ skip: "a hair patch is on order" });

    await env.DB.prepare("UPDATE made_to_order_asks SET settled_at = '2026-09-20T06:30:00.000Z'").run();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO suppliers (id, name, country, currency, payment_terms_days, warranty_days, created_at, updated_at)
         VALUES ('sup-1', 'Supplier', 'CN', 'USD', 30, 90, ?1, ?1)`,
      ).bind(NOW.toISOString()),
      env.DB.prepare(
        `INSERT INTO custom_orders (id, number, person_id, product, base_width_in, base_length_in, colour, grey_percent,
           density_percent, supplier_id, supplier_price, amount, state, raised_by, raised_at, updated_at)
         VALUES ('co-1', 1, ?1, 'essential', 8, 10, '1B', 20, 100, 'sup-1', 12000, 4500000, 'awaiting_payment', 'test',
           ?2, ?2)`,
      ).bind(PERSON, NOW.toISOString()),
    ]);
    await nudge(EVENING, HOUR, APPROVED);
    expect(await queued()).toEqual([]);

    await env.DB.prepare("UPDATE custom_orders SET state = 'cancelled'").run();
    await nudge(EVENING, HOUR, APPROVED);
    expect(await queued()).toEqual([{ kind: "fit_nudge", subject_id: consulted }]);
  });
});

describe("the review request", () => {
  it("goes a week after a first fit, once a client, with our review link", async () => {
    const fitted = await visit("first_fit", "2026-09-14T05:30:00.000Z");
    await nudge(EVENING, HOUR, APPROVED);
    expect(await queued()).toEqual([{ kind: "review_request", subject_id: fitted }]);
    expect(await compose("review_request", fitted)).toEqual({
      template: "review_request_v1",
      params: ["Rohit", REVIEW],
      hindi: {},
    });
    expect(await compose("review_request", fitted, null)).toEqual({ skip: "no review link is set" });

    // A second first fit, a week later: the client was asked once.
    await visit("first_fit", "2026-09-21T05:30:00.000Z");
    await nudge(new Date(EVENING.getTime() + 7 * 24 * 60 * MINUTE), HOUR, APPROVED);
    expect(await queued()).toHaveLength(1);
  });

  it("is asked of a client whose fit needed putting right too: every client is asked, as Google's rules say", async () => {
    const fitted = await visit("first_fit", "2026-09-14T05:30:00.000Z");
    await env.DB.prepare(
      `INSERT INTO remedies (id, person_id, visits, reason, given_by, given_at, state)
       VALUES ('rm-1', ?1, 1, 'fit_problem', 'care@maneman.in', '2026-09-16T06:30:00.000Z', 'given')`,
    )
      .bind(PERSON)
      .run();
    await nudge(EVENING, HOUR, APPROVED);
    expect(await queued()).toEqual([{ kind: "review_request", subject_id: fitted }]);
  });
});

describe("the invite for a friend", () => {
  it("goes after the second service visit, once a client", async () => {
    await visit("service", "2026-08-21T04:30:00.000Z");
    const second = await visit("service", "2026-09-21T04:30:00.000Z");
    await nudge(EVENING, HOUR, APPROVED);
    expect(await queued()).toEqual([{ kind: "referral_nudge", subject_id: second }]);
    expect(await compose("referral_nudge", second)).toEqual({
      template: "referral_nudge_v1",
      params: ["Rohit"],
      hindi: {},
    });
  });

  it("does not go after the first service visit, nor the third", async () => {
    await visit("service", "2026-09-21T04:30:00.000Z");
    await nudge(EVENING, HOUR, APPROVED);
    expect(await queued()).toEqual([]);
    // Two done before it, as a client whose second came before the nudges did.
    await visit("service", "2026-07-21T04:30:00.000Z");
    await visit("service", "2026-08-21T04:30:00.000Z");
    await nudge(EVENING, HOUR, APPROVED);
    expect(await queued()).toEqual([]);
  });
});

describe("a nudge", () => {
  it("goes only with the launch alert's consent, which its stop link withdraws, never the visits'", async () => {
    const consulted = await visit("consultation", "2026-09-19T04:30:00.000Z");
    await aConsent(PERSON, {
      purpose: "whatsapp_launches",
      notice_version: "whatsapp-launches-v1",
      granted: 0,
      created_at: "2026-09-21T07:00:00.000Z",
    });
    expect(await compose("fit_nudge", consulted)).toEqual({ skip: "no consent to WhatsApp launches" });
    expect(STOP_LINKS.fit_nudge).toBe("whatsapp_launches");
    expect(STOP_LINKS.consultation_soon).toBe("whatsapp_visits");
  });
});

describe("while WhatsApp has not approved their templates", () => {
  it("nothing is written, nor a review while no link is set", async () => {
    await visit("consultation", "2026-09-19T04:30:00.000Z");
    await visit("first_fit", "2026-09-14T05:30:00.000Z");
    const templates = ["fit_nudge_v1", "fit_last_nudge_v1", "review_request_v1", "referral_nudge_v1"] as const;
    for (const template of templates) await markTemplate("awaiting", template);
    expect(await nudge(EVENING, HOUR, { reviewLink: REVIEW })).toEqual([]);
    for (const template of templates) await markTemplate("approved", template);
    expect(await nudge(EVENING, HOUR, { reviewLink: null })).toHaveLength(1);
    expect(await queued()).toEqual([{ kind: "fit_nudge", subject_id: expect.any(String) as string }]);
  });
});

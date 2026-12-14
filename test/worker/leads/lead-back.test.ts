// Who is owed a call and who has refused one, a lead lost who comes back, and what two records of one person make of it
// (docs/decisions/0413-leads-for-growth.md): the list and the board's tasks say the same of each. NOW is noon on a
// Monday in India. Every name and number is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { CONSULTATION_NOTICES, LANDING_NOTICES } from "../../../src/config/notices.ts";
import { formPerson } from "../../../src/domain/booking/form-person.ts";
import { leadNumberProved } from "../../../src/domain/booking/public-lead.ts";
import { contactStatements, tryAgainStatements } from "../../../src/domain/leads/lead-contacts.ts";
import { lostStatements } from "../../../src/domain/leads/lead-stages.ts";
import { leadStopStatements } from "../../../src/domain/leads/stopped.ts";
import { tryLostAgain } from "../../../src/domain/leads/try-again.ts";
import { mergeClients } from "../../../src/domain/merging/merge.ts";
import { outstandingTasks } from "../../../src/domain/ops/tasks.ts";
import { consentGiven } from "../../../src/domain/privacy/consents.ts";
import { askedNotSql } from "../../../src/lib/asked-not.ts";
import { CARE_HOURS } from "../../../src/policy/care-hours.ts";
import { TASK_SLA_HOURS } from "../../../src/policy/tasks.ts";
import { aConsent, aLead, aPerson, aVisit } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { WRITER, writes } from "../care/whatsapp-writer.ts";
import { fakeQueue, NOW, request } from "../helpers.ts";
import { post } from "../ops/staff-fixtures.ts";
import { post as formPost, site } from "../site/consultations-fixtures.ts";
import {
  aChatWith,
  aFormLead,
  ago,
  contact,
  growthTeamOfTwo,
  inDays,
  leadOf,
  NEHA,
  neha,
  OURS,
  POOJA,
  tasks,
} from "./lead-fixtures.ts";

beforeEach(growthTeamOfTwo);

const PRICE = { reason: "price", objection: "After my bonus" };
const ASHA = { kind: "staff", id: "asha@maneman.test" } as const;

const aPersonsId = async (row: object = {}): Promise<string> =>
  (await aPerson({ created_at: ago(5), ...row })).id ?? "";
const lose = (id: string, over: object = {}) => contact(id, { outcome: "not_interested", lost: { ...PRICE, ...over } });
const loseBefore = async (id: string, minutes: number, over: object = {}) => {
  await lose(id, over);
  await env.DB.prepare("UPDATE person_attribution SET lost_at = ?2 WHERE person_id = ?1").bind(id, ago(minutes)).run();
  await env.DB.prepare("UPDATE lead_contacts SET at = ?2 WHERE person_id = ?1").bind(id, ago(minutes)).run();
};
const personRow = (id: string) =>
  env.DB.prepare("SELECT contactable, said_city FROM people WHERE id = ?1")
    .bind(id)
    .first<{ contactable: number; said_city: string | null }>();
const asksNoContact = (id: string) =>
  post(neha(), `/api/clients/${id}/lost`, { lost_reason: "price", no_contact: true });
const mobileOf = (id: string) =>
  env.DB.prepare("SELECT mobile_e164 FROM people WHERE id = ?1").bind(id).first<string>("mobile_e164");

/** Their name and number left on the site again. */
const leaves = async (id: string) => {
  const left = { name: "Karan Bhatia", mobile: (await mobileOf(id))?.slice(3), consent: true, terms: true };
  const queues = { CRM_QUEUE: fakeQueue(), MESSAGE_QUEUE: fakeQueue() };
  return request(site(), "/api/lead", formPost({ ...left, turnstile_token: "token" }), queues);
};

describe("a call owed", () => {
  it("is to one who only tried a look on, as to anyone, but not once they sent STOP or asked us not to", async () => {
    const tried = await aPersonsId({ contactable: 0 });
    const stopped = await aPersonsId({ contactable: 0 });
    const never = await aPersonsId({ contactable: 0 });
    for (const id of [tried, stopped, never]) await aLead(id, { source: "tryon", created_at: ago(5) });
    await aConsent(stopped, { purpose: "whatsapp_visits", granted: 0, source: "whatsapp_stop", created_at: ago(1) });
    await asksNoContact(never);
    await post(neha(), `/api/clients/${never}/lost`, { lost_reason: null });
    // Our messages turned on again in the app are no word on a call.
    await aConsent(never, { purpose: "whatsapp_visits", granted: 1, created_at: inDays(0) });
    expect((await leadOf(tried)).next).toMatchObject({ why: "new" });
    for (const id of [stopped, never]) expect((await leadOf(id)).next).toBeNull();
    expect(await tasks("lead_to_contact")).toEqual([tried]);
  });

  it("is none to one who joined a waitlist, asked us not to, or sent STOP", async () => {
    const waiting = await aPersonsId({ contactable: 1 });
    await aLead(waiting, { source: "waitlist", created_at: ago(5) });
    const never = await aFormLead();
    await post(neha(), `/api/clients/${never}/lost`, { lost_reason: "price", no_contact: true });
    await post(neha(), `/api/clients/${never}/lost`, { lost_reason: null });
    const stopped = await aFormLead();
    await aConsent(stopped, { purpose: "whatsapp_visits", granted: 0, source: "whatsapp_stop", created_at: ago(1) });
    for (const id of [waiting, never, stopped]) expect((await leadOf(id)).next).toBeNull();
    expect(await tasks("lead_to_contact")).toEqual([]);
    const asked = await aFormLead();
    expect((await leadOf(asked)).next).toMatchObject({ why: "new" });
    expect(await tasks("lead_to_contact")).toEqual([asked]);
  });

  it("is another to one who left their details since we were last in touch, whatever came of that", async () => {
    const lost = await aFormLead(600);
    await loseBefore(lost, 500);
    const answered = await aFormLead(600);
    await aChatWith(answered, [500, OURS]);
    await env.DB.prepare("UPDATE conversations SET state = 'waiting'").run();
    const seen = await aFormLead(600);
    await aVisit({ person_id: seen, type: "consultation", status: "completed", window_start: ago(500) });
    for (const id of [lost, answered, seen]) expect((await leadOf(id)).next).toBeNull();
    expect(await tasks("lead_to_contact")).toEqual([]);
    for (const id of [lost, answered, seen]) await aLead(id, { source: "form", created_at: ago(5) });
    for (const id of [lost, answered, seen])
      expect(await leadOf(id)).toMatchObject({ lost: null, next: { why: "again", late: false } });
    expect((await tasks("lead_to_contact")).sort()).toEqual([lost, answered, seen].sort());
    await contact(lost, { outcome: "no_answer", follow_up_at: inDays(1) });
    expect((await leadOf(lost)).next).toMatchObject({ why: "follow_up" });
    expect((await tasks("lead_to_contact")).sort()).toEqual([answered, seen].sort());
  });

  it("is a task of its own each time, whoever had the last one", async () => {
    const id = await aFormLead(600);
    const ownersOf = async () => {
      const board = await (
        await request(neha(), "/api/tasks")
      ).json<{ groups: { group: string; tasks: { owner: string | null }[] }[] }>();
      return board.groups.find(({ group }) => group === "lead_to_contact")?.tasks.map(({ owner }) => owner);
    };
    const task = { task_group: "lead_to_contact", subject_id: id, episode: ago(600) };
    const given = { owner: POOJA, assigned_by: NEHA, assigned_at: ago(590) };
    await writeRow("task_owners", { ...task, ...given }, {});
    expect(await ownersOf()).toEqual([POOJA]);
    await contact(id, { outcome: "no_answer" });
    await env.DB.prepare("UPDATE lead_contacts SET at = ?1").bind(ago(500)).run();
    await aLead(id, { source: "form", created_at: ago(5) });
    expect(await ownersOf()).toEqual([null]);
  });

  it("stands again for one whose visit is called off before anybody spoke to them", async () => {
    const id = await aFormLead();
    const { id: visit = "" } = await aVisit({ person_id: id, type: "consultation", window_start: inDays(2) });
    expect((await leadOf(id)).next).toBeNull();
    expect(await tasks("lead_to_contact")).toEqual([]);
    await env.DB.prepare("UPDATE appointments SET status = 'cancelled' WHERE id = ?1").bind(visit).run();
    expect((await leadOf(id)).next).toMatchObject({ why: "new" });
    expect(await tasks("lead_to_contact")).toEqual([id]);
  });
});

describe("the call before a patch ends", () => {
  const worn = { kind: "silk", fitted_month: "2026-04", ends_month: "2026-10" };
  const patchTask = () =>
    env.DB.prepare("SELECT id FROM current_patches WHERE replaced_at IS NULL").first<string>("id");

  it("goes once a contact with them is logged after it came up, on the list and the board", async () => {
    const id = await aFormLead();
    await contact(id, {});
    await writeRow("current_patches", { id: "cp", person_id: id, ...worn, recorded_at: ago(60 * 24 * 10) }, {});
    await env.DB.prepare("UPDATE lead_contacts SET at = ?1")
      .bind(ago(60 * 24 * 9))
      .run();
    expect((await leadOf(id)).next).toMatchObject({ why: "patch_ending", late: true });
    expect(await tasks("patch_ending")).toEqual(["cp"]);
    await contact(id, { follow_up_at: inDays(20) });
    expect((await leadOf(id)).next).toMatchObject({ why: "follow_up" });
    expect(await tasks("patch_ending")).toEqual([]);
  });

  it("is none for one who asked us not to contact them, a patch recorded since among them", async () => {
    const id = await aFormLead(600);
    await post(neha(), `/api/clients/${id}/lost`, { lost_reason: "price", no_contact: true });
    await post(neha(), `/api/clients/${id}/lost`, { lost_reason: null });
    await writeRow("current_patches", { id: "cp", person_id: id, ...worn, recorded_at: ago(5) }, {});
    expect(await leadOf(id)).toMatchObject({ patch: { kind: "silk" }, next: null });
    expect(await tasks("patch_ending")).toEqual([]);
    const record = await request(neha(), `/api/clients/${id}`);
    expect((await record.json<{ current_patch: object }>()).current_patch).toMatchObject({
      ...{ calls_stopped: false, no_contact: true, call_on: null },
    });
    // It was never the patch's to say: once they agree again, its call comes up.
    await env.DB.prepare("UPDATE people SET contactable = 1 WHERE id = ?1").bind(id).run();
    await env.DB.prepare("UPDATE lead_contacts SET at = ?1").bind(ago(10)).run();
    expect(await leadOf(id)).toMatchObject({ no_contact: false, next: { why: "patch_ending" } });
    expect(await tasks("patch_ending")).toEqual(["cp"]);
  });

  it("goes from the list once its task is closed", async () => {
    const id = await aFormLead(600);
    await contact(id, {});
    expect((await post(neha(), `/api/clients/${id}/current-patch`, { ...worn, calls_stopped: false })).status).toBe(
      200,
    );
    await env.DB.prepare("UPDATE lead_contacts SET at = ?1").bind(ago(60)).run();
    expect((await leadOf(id)).next).toMatchObject({ why: "patch_ending", late: false });
    const row = { task_group: "patch_ending", subject_id: (await patchTask()) ?? "", reason: "not_interested" };
    await writeRow("task_closures", { id: "tc", ...row, closed_by: NEHA, closed_at: NOW.toISOString() }, {});
    expect((await leadOf(id)).next).toBeNull();
  });

  it("is written with the contact that told of it, or neither is", async () => {
    const id = await aFormLead();
    await env.DB.prepare(
      "CREATE TRIGGER no_contacts BEFORE INSERT ON lead_contacts BEGIN SELECT RAISE(ABORT, 'refused'); END",
    ).run();
    expect((await contact(id, { patch: worn })).status).toBe(500);
    await env.DB.prepare("DROP TRIGGER no_contacts").run();
    expect(await patchTask()).toBeNull();
    expect((await contact(id, { patch: worn })).status).toBe(200);
    expect(await patchTask()).not.toBeNull();
  });
});

// The try-on's notice says that a STOP ends our calls too (docs/decisions/0416-the-try-on-notice-tells-of-a-call.md): it
// ended our messages alone, and whoever saw our missed call and replied STOP was called again the next day.
describe("a lead's STOP on WhatsApp", () => {
  /** They write it, our answer goes, and Care close the chat. */
  const stops = async (id: string) => {
    expect((await writes("STOP", { from: (await mobileOf(id)) ?? "" })).status).toBe(204);
    await env.DB.prepare("UPDATE conversations SET state = 'closed', closed_at = ?1").bind(inDays(0)).run();
  };
  const tried = async () => {
    const id = await aPersonsId({ contactable: 0 });
    await aLead(id, { source: "tryon", created_at: ago(60) });
    return id;
  };

  it("ends the follow-up to a call nobody answered, and the day to try them again", async () => {
    // One who left their details, agreeing to a call, and one who only tried a look on.
    const [missed, lost] = [await aFormLead(60), await tried()];
    await contact(missed, { outcome: "no_answer", follow_up_at: inDays(1) });
    await lose(lost, { try_on: "2026-09-28" });
    expect((await leadOf(missed)).next).toMatchObject({ why: "follow_up" });
    for (const id of [missed, lost]) await stops(id);
    expect(await leadOf(missed)).toMatchObject({ no_contact: true, next: null });
    expect(await leadOf(lost)).toMatchObject({ no_contact: true, lost: { try_on: null }, next: null });
    await tryLostAgain(env.DB, { now: new Date("2026-09-28T04:00:00.000Z"), hours: CARE_HOURS });
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM lead_follow_ups").first("n")).toBe(0);
  });

  it("ends the call before a patch ends, and is told to the CRM, until a code proves the number they leave", async () => {
    const id = await tried();
    await contact(id, {});
    const worn = { kind: "silk", fitted_month: "2026-04", ends_month: "2026-10", recorded_at: ago(5) };
    await writeRow("current_patches", { id: "cp", person_id: id, ...worn }, {});
    await env.DB.prepare("UPDATE lead_contacts SET at = ?1").bind(ago(10)).run();
    expect(await tasks("patch_ending")).toEqual(["cp"]);
    await stops(id);
    expect(await leadOf(id)).toMatchObject({ no_contact: true, next: null });
    expect(await tasks("patch_ending")).toEqual([]);
    expect(await env.DB.prepare("SELECT person_id FROM crm_contact_updates").first("person_id")).toBe(id);
    // Asking us for something themselves takes it back, as it does what staff noted.
    expect((await leaves(id)).status).toBe(201);
    expect(await leadOf(id)).toMatchObject({ no_contact: true });
    await leadNumberProved(env.DB, { personId: id, ipHash: "h", now: NOW });
    expect(await leadOf(id)).toMatchObject({ no_contact: false });
  });

  it("is to our messages alone from a client: one fitted, with a fit or a service booked, or a patch paid for", async () => {
    const booked = async (over: object) => {
      const id = await aFormLead(600);
      await aVisit({ person_id: id, status: "scheduled", window_start: inDays(1), ...over });
      return id;
    };
    const made = await aFormLead(600);
    const supplier = {
      name: "Test Supplier",
      country: "IN",
      currency: "INR",
      payment_terms_days: 30,
      warranty_days: 90,
    };
    await writeRow("suppliers", { id: "sup", ...supplier, created_at: ago(99), updated_at: ago(99) }, {});
    const spec = { product: "lace", base_width_in: 8, base_length_in: 10, colour: "1B", grey_percent: 0 };
    const order = { density_percent: 100, supplier_id: "sup", supplier_price: 1, amount: 3_000_000, state: "paid" };
    const when = { raised_by: "ops", raised_at: ago(90), updated_at: ago(90), paid_at: ago(60) };
    await writeRow("custom_orders", { id: "co", number: 1, person_id: made, ...spec, ...order, ...when }, {});
    const clients = [
      await booked({ type: "first_fit", status: "completed", window_start: ago(500) }),
      await booked({ type: "first_fit" }),
      await booked({ type: "consultation", one_visit: "booked" }),
      await booked({ type: "service", tier: "own_patch" }),
      made,
    ];
    for (const id of clients) await stops(id);
    const noted = "SELECT person_id FROM person_attribution WHERE calls_stopped_at IS NOT NULL OR lost_no_contact = 1";
    expect((await env.DB.prepare(noted).all()).results).toEqual([]);
    for (const id of clients) expect(await personRow(id)).toMatchObject({ contactable: 1 });
    const no = env.DB.prepare("SELECT COUNT(*) AS n FROM consents WHERE granted = 0 AND source = 'whatsapp_stop'");
    expect(await no.first("n")).toBe(2 * clients.length);
    // A consultation, or a fit called off, makes nobody a client.
    const leads = [await booked({ type: "consultation" }), await booked({ type: "first_fit", status: "cancelled" })];
    for (const id of leads) await stops(id);
    for (const id of leads) expect(await leadOf(id)).toMatchObject({ no_contact: true });
  });

  // Replied to the reminder the day before: the fit then went wrong, and nothing told Care.
  it("hides nothing of a fit or a service booked since, and comes back if it is called off", async () => {
    const id = await aFormLead(600);
    await stops(id);
    expect(await leadOf(id)).toMatchObject({ no_contact: true });
    for (const [type, tier] of [
      ["first_fit", "essential"],
      ["service", "own_patch"],
    ] as const) {
      const visit = await aVisit({ person_id: id, type, tier, status: "completed", window_start: ago(300) });
      const rating = { appointment_id: visit.id, person_id: id, stars: 1, low: 1, created_at: ago(200) };
      await writeRow("visit_ratings", rating, {});
      expect(await tasks("low_rating")).toContain(visit.id);
      await env.DB.prepare("UPDATE appointments SET status = 'cancelled' WHERE id = ?1").bind(visit.id).run();
      expect(await tasks("low_rating")).toEqual([]);
    }
  });

  it("is not staff's note, which a loss taken back or a booking does not end", async () => {
    const id = await tried();
    await stops(id);
    await post(neha(), `/api/clients/${id}/lost`, { lost_reason: "price" });
    await post(neha(), `/api/clients/${id}/lost`, { lost_reason: null });
    expect(await env.DB.prepare("SELECT lost_no_contact AS n FROM person_attribution").first("n")).toBe(0);
    expect(await leadOf(id)).toMatchObject({ no_contact: true });
    await asksNoContact(id);
    await aVisit({ person_id: id, type: "first_fit", status: "scheduled", window_start: inDays(1) });
    const asked = await env.DB.prepare(`SELECT ${askedNotSql("?1")} AS asked`)
      .bind(id)
      .first("asked");
    expect(asked).toBe(1);
  });
});

describe("the board", () => {
  it("asks nobody to contact one who asked us not to, whatever was owed them before", async () => {
    const id = await aFormLead(600);
    const consulted = "2026-09-10T05:30:00.000Z";
    const { id: visit = "" } = await aVisit({
      ...{ person_id: id, type: "consultation", status: "completed", window_start: consulted },
    });
    const when = { pincode: "122018", requested_date: "2026-09-25", requested_window: "morning" };
    await writeRow("consultation_requests", { id: "asked", person_id: id, ...when, created_at: ago(550) }, {});
    await env.DB.prepare("UPDATE consultation_requests SET booked = 0").run();
    // That consultation rated low, and a message about it WhatsApp refused.
    const rating = { appointment_id: visit, person_id: id, stars: 2, low: 1, created_at: ago(500) };
    await writeRow("visit_ratings", rating, {});
    const about = { person_id: id, kind: "visit_reminder", subject_kind: "appointment", subject_id: visit };
    const refused = { state: "failed", provider_message_id: "wamid", last_error: "refused 131026", attempts: 1 };
    await writeRow("outbound_messages", { id: "m", ...about, ...refused, created_at: ago(500) }, {});
    const groups = [
      ...["first_fit_to_book", "consultation_request", "heard_from_missing"],
      ...["low_rating", "message_undelivered"],
    ];
    const waiting = async () => (await Promise.all(groups.map(tasks))).map((ids) => ids.length);
    expect(await waiting()).toEqual([1, 1, 1, 1, 1]);
    await post(neha(), `/api/clients/${id}/lost`, { lost_reason: "price", no_contact: true });
    await post(neha(), `/api/clients/${id}/lost`, { lost_reason: null });
    expect(await leadOf(id)).toMatchObject({ lost: null, no_contact: true });
    expect(await waiting()).toEqual([0, 0, 0, 0, 0]);
    await env.DB.prepare("UPDATE people SET contactable = 1 WHERE id = ?1").bind(id).run();
    expect(await waiting()).toEqual([1, 1, 1, 1, 1]);
  });

  it("asks nobody to call one fitted whose ask stands, as staff booked them on the phone", async () => {
    const id = await aFormLead(90_000);
    await asksNoContact(id);
    const fit = { person_id: id, type: "first_fit", status: "completed", window_start: "2026-08-01T04:30:00.000Z" };
    const { id: visit = "" } = await aVisit(fit);
    const done = { outcome: "done", ended_at: ago(60_000), updated_at: ago(60_000) };
    await writeRow("visit_outcomes", { id: "o", appointment_id: visit, ...done }, {});
    const unsigned = { state: "declined", declined_reason: "Client in a hurry" };
    const asked = { asked_at: ago(60_000), updated_at: ago(60_000) };
    await writeRow("fit_sign_offs", { appointment_id: visit, ...unsigned, ...asked }, {});
    const order = { kind: "replacement", tier: "natural", requested_at: ago(500) };
    await writeRow("made_to_order_asks", { id: "m", person_id: id, ...order }, {});
    const groups = ["at_risk_client", "fit_unsigned", "made_to_order_ask"];
    const waiting = async () => {
      const board = await outstandingTasks(env.DB, NOW, TASK_SLA_HOURS);
      return groups.map((group) => board.tasks.filter((task) => task.group === group).length);
    };
    expect(await waiting()).toEqual([0, 0, 0]);
    await env.DB.prepare("UPDATE people SET contactable = 1 WHERE id = ?1").bind(id).run();
    expect(await waiting()).toEqual([1, 1, 1]);
  });

  it("keeps what they may have paid for, and what the stock needs, and says what they asked", async () => {
    const id = await aFormLead(600);
    const fit = { person_id: id, type: "first_fit", status: "terminated", window_start: ago(500) };
    const { id: visit = "" } = await aVisit(fit);
    const closed = { outcome: "partial", partial_reason: "client_unwell", ended_at: ago(400), updated_at: ago(400) };
    await writeRow("visit_outcomes", { id: "o", appointment_id: visit, ...closed }, {});
    // And the hair patch to order for them, for the stock.
    const piece = { fsm_id: "pc", piece_code: "MM-1", fitted_at: ago(500), synced_at: ago(500) };
    await writeRow("pieces", { id: "pc", person_id: id, ...piece, replacement_due_at: "2026-09-25" }, {});
    const noContact = async () =>
      (await outstandingTasks(env.DB, NOW, TASK_SLA_HOURS)).tasks
        .flatMap(({ facts }) =>
          facts.group === "partial_visit" || facts.group === "replacement_order"
            ? [[facts.group, facts.no_contact]]
            : [],
        )
        .sort();
    const both = (said: boolean) => [
      ["partial_visit", said],
      ["replacement_order", said],
    ];
    expect(await noContact()).toEqual(both(false));
    await asksNoContact(id);
    expect(await noContact()).toEqual(both(true));
  });
});

describe("a lead lost who comes back", () => {
  it("by calling us is open again, the call logged", async () => {
    const id = await aFormLead(600);
    await loseBefore(id, 500);
    const body = { name: "Karan Bhatia", mobile: (await mobileOf(id))?.slice(3), channel: "partner" };
    expect((await post(neha(), "/api/leads/call", body)).status).toBe(200);
    expect(await leadOf(id)).toMatchObject({ step: "talking", lost: null });
  });

  it("by leaving their number on the site is owed a call, though they had a visit or left it that day", async () => {
    const id = await aFormLead(600);
    await aVisit({ person_id: id, type: "consultation", status: "completed", window_start: ago(550) });
    await loseBefore(id, 500);
    expect((await leaves(id)).status).toBe(201);
    expect(await leadOf(id)).toMatchObject({ lost: null, next: { why: "again" } });
    expect(await tasks("lead_to_contact")).toEqual([id]);
    // Back already, a second press the same day leaves no second lead.
    await leaves(id);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM leads WHERE person_id = ?1").bind(id).first("n")).toBe(2);
  });

  it("who had asked us not to contact them asks it no more once a code proves the number left", async () => {
    const id = await aFormLead(2000);
    await aVisit({ person_id: id, type: "consultation", status: "completed", window_start: ago(550) });
    await loseBefore(id, 500, { no_contact: true });
    const messages = async () => [
      await consentGiven(env.DB, id, "whatsapp_visits"),
      (await env.DB.prepare(
        "SELECT notice_version FROM consents WHERE person_id = ?1 ORDER BY created_at DESC, rowid DESC LIMIT 1",
      )
        .bind(id)
        .first<string>("notice_version")) ?? "",
    ];
    // A code entered, with nothing left here in the last day, takes nothing back, whatever they agreed to elsewhere.
    await aConsent(id, { purpose: "whatsapp_visits", granted: 1, created_at: ago(60) });
    await leadNumberProved(env.DB, { personId: id, ipHash: "the-code", now: NOW });
    expect(await leadOf(id)).toMatchObject({ no_contact: true, next: null });
    // Anyone can type a number: they are lost no more, and asked after no more than before.
    expect((await leaves(id)).status).toBe(201);
    expect(await leadOf(id)).toMatchObject({ lost: null, no_contact: true, next: null });
    expect(await messages()).toEqual([false, "withdrawal"]);
    await leaves(id);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM leads WHERE person_id = ?1").bind(id).first("n")).toBe(2);
    await leadNumberProved(env.DB, { personId: id, ipHash: "the-code", now: NOW });
    expect(await leadOf(id)).toMatchObject({ no_contact: false, next: { why: "again" } });
    expect(await messages()).toEqual([true, CONSULTATION_NOTICES.site_booking]);
    // Given by whoever entered the code, not whoever typed the number.
    expect(await env.DB.prepare("SELECT ip_hash FROM consents ORDER BY rowid DESC LIMIT 1").first("ip_hash")).toBe(
      "the-code",
    );
    expect(await tasks("lead_to_contact")).toEqual([id]);
  });

  it("is a lead again by the number left though they had a visit, where the loss was taken back and the ask was not", async () => {
    const id = await aFormLead(2000);
    await aVisit({ person_id: id, type: "consultation", status: "completed", window_start: ago(1900) });
    const left = async () => {
      await leaves(id);
      return env.DB.prepare("SELECT COUNT(*) AS n FROM leads WHERE person_id = ?1").bind(id).first("n");
    };
    expect(await left()).toBe(1);
    await asksNoContact(id);
    await post(neha(), `/api/clients/${id}/lost`, { lost_reason: null });
    expect(await left()).toBe(2);
  });

  it("who never asked so has agreed once, not again as the code proves their number", async () => {
    const id = await aFormLead(2000);
    await leaves(id);
    const agreed = () =>
      env.DB.prepare("SELECT COUNT(*) AS n FROM consents WHERE person_id = ?1").bind(id).first<number>("n");
    expect(await agreed()).toBe(1);
    await leadNumberProved(env.DB, { personId: id, ipHash: "the-code", now: NOW });
    expect(await agreed()).toBe(1);
  });

  it("is asked after no more by a waitlist joined with a number only typed", async () => {
    const id = await aFormLead(600);
    await asksNoContact(id);
    const mobile = (await mobileOf(id)) ?? "";
    const typed = { knownId: id, mobile, name: "Karan Bhatia", testRecord: false, ipHash: null, now: NOW } as const;
    const joins = (proved: boolean) =>
      env.DB.batch(
        formPerson(env.DB, {
          ...{ ...typed, proved, purpose: "contact", notice: LANDING_NOTICES.waitlist, source: "site_waitlist" },
        }).statements,
      );
    await joins(false);
    expect([(await personRow(id))?.contactable, await consentGiven(env.DB, id, "contact")]).toEqual([0, false]);
    await joins(true);
    expect([(await personRow(id))?.contactable, await consentGiven(env.DB, id, "contact")]).toEqual([1, true]);
  });

  it("keeps that they asked us not to contact them when they only write, until they agree again", async () => {
    const id = await aFormLead(600, { mobile_e164: WRITER });
    await post(neha(), `/api/clients/${id}/lost`, { lost_reason: "price", no_contact: true });
    await env.DB.prepare("UPDATE person_attribution SET lost_at = ?1").bind(ago(500)).run();
    await writes("Please stop calling me");
    expect(await leadOf(id)).toMatchObject({ lost: null, no_contact: true, next: { why: "reply" } });
    await post(neha(), `/api/clients/${id}/lost`, { lost_reason: "price" });
    expect(await leadOf(id)).toMatchObject({ lost: { label: "The price" }, no_contact: true });
    await env.DB.prepare("UPDATE people SET contactable = 1 WHERE id = ?1").bind(id).run();
    expect(await leadOf(id)).toMatchObject({ no_contact: false });
  });

  it("keeps the day to try them again as why they were lost is changed", async () => {
    const id = await aFormLead();
    await lose(id, { try_on: "2027-03-15" });
    await post(neha(), `/api/clients/${id}/lost`, { lost_reason: "not_ready" });
    expect(await leadOf(id)).toMatchObject({ lost: { try_on: "2027-03-15" } });
    await post(neha(), `/api/clients/${id}/lost`, { lost_reason: "not_ready", no_contact: true });
    expect(await leadOf(id)).toMatchObject({ lost: { try_on: null }, no_contact: true });
  });

  it("is tried again on no day once they asked us not to contact them, however they are marked lost", async () => {
    const id = await aFormLead(600);
    await post(neha(), `/api/clients/${id}/lost`, { lost_reason: "price", no_contact: true });
    await post(neha(), `/api/clients/${id}/lost`, { lost_reason: null });
    const again = { reason: "never_answered", try_on: "2027-03-15" };
    const given = [
      await contact(id, { outcome: "no_answer", lost: again }),
      await post(neha(), `/api/clients/${id}/lost`, { lost_reason: "price", try_on: "2027-03-15" }),
    ];
    for (const answer of given)
      expect([answer.status, (await answer.json<{ error: { fields: string[] } }>()).error.fields[0]]).toEqual([
        400,
        expect.stringMatching(/try_on$/) as string,
      ]);
    expect((await contact(id, { outcome: "no_answer", lost: { reason: "never_answered" } })).status).toBe(200);
    expect(await leadOf(id)).toMatchObject({ no_contact: true, lost: { label: "Never answered", try_on: null } });
    // Agreed again since, a day may be named, and what they had asked is over.
    await env.DB.prepare("UPDATE people SET contactable = 1 WHERE id = ?1").bind(id).run();
    expect((await post(neha(), `/api/clients/${id}/lost`, { lost_reason: "price", try_on: "2027-03-15" })).status).toBe(
      204,
    );
    await env.DB.prepare("UPDATE people SET contactable = 0 WHERE id = ?1").bind(id).run();
    expect(await leadOf(id)).toMatchObject({ no_contact: false, lost: { try_on: "2027-03-15" } });
  });

  it("on the day they are tried again has why they were lost beside the follow-up, until the next contact", async () => {
    const id = await aFormLead();
    await lose(id, { try_on: "2026-10-05" });
    await tryLostAgain(env.DB, { now: new Date("2026-10-05T04:00:00.000Z"), hours: CARE_HOURS });
    expect(await leadOf(id)).toMatchObject({
      lost: null,
      next: { why: "try_again" },
      was_lost: { label: "The price", objection: "After my bonus" },
    });
    await env.DB.prepare("UPDATE lead_follow_ups SET at = ?1").bind(ago(10)).run();
    const board = await (
      await request(neha(), "/api/tasks")
    ).json<{ groups: { group: string; tasks: { facts: { was_lost: string | null } }[] }[] }>();
    const due = board.groups.find(({ group }) => group === "lead_follow_up")?.tasks;
    expect(due?.map(({ facts }) => facts.was_lost)).toEqual(["The price"]);
    await contact(id, { follow_up_at: inDays(20) });
    expect(await leadOf(id)).toMatchObject({ next: { why: "follow_up" }, was_lost: null });
  });

  it("is not tried again where staff said otherwise since the run read them", async () => {
    const id = await aFormLead();
    await lose(id, { try_on: "2026-09-28" });
    const run = { personId: id, at: inDays(7), today: "2026-09-28" };
    const opens = tryAgainStatements(env.DB, run, new Date(inDays(7)));
    await post(neha(), `/api/clients/${id}/lost`, { lost_reason: "price", no_contact: true });
    await env.DB.batch(opens);
    expect(await leadOf(id)).toMatchObject({ step: "lost", no_contact: true, next: null });
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM lead_follow_ups").first("n")).toBe(0);
  });
});

describe("a contact", () => {
  it("is refused for one someone else has just marked lost, and kept for one marked lost with it", async () => {
    const id = await aFormLead();
    await lose(id);
    const late = await contact(id, { follow_up_at: inDays(1) });
    expect([late.status, (await late.json<{ error: { code: string } }>()).error.code]).toEqual([409, "superseded"]);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM lead_follow_ups").first("n")).toBe(0);
    expect((await contact(id, { outcome: "wrong", lost: { reason: "wrong_number" } })).status).toBe(200);
  });

  it("leaves nothing of itself on someone erased as it was saved, nor why they were lost", async () => {
    const id = await aFormLead();
    const logged = { way: "call", outcome: "later", note: "Rings out.", followUpAt: new Date(inDays(1)) } as const;
    const by = { personId: id, actor: ASHA, requestId: "r", now: NOW };
    const lost = { reason: "price", objection: "After my bonus", tryOn: null, noContact: false };
    const statements = contactStatements(env.DB, { ...by, ...logged });
    const [loss] = lostStatements(env.DB, { ...by, lost });
    await env.DB.prepare("UPDATE people SET erased_at = ?2 WHERE id = ?1").bind(id, ago(0)).run();
    await env.DB.batch([...statements, ...(loss === undefined ? [] : [loss])]);
    for (const table of ["lead_contacts", "lead_follow_ups", "audit_log", "person_attribution"])
      expect([table, await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first("n")]).toEqual([table, 0]);
  });
});

describe("two records of one person, merged", () => {
  const merge = (kept: string, merged: string) =>
    mergeClients(env.DB, { kept, merged, actor: ASHA, requestId: "merge", now: NOW });

  it("are lost only if the one kept was, and not where the other came back since", async () => {
    const [open, wrong] = [await aFormLead(600), await aFormLead(600)];
    await contact(open, { outcome: "later", follow_up_at: inDays(1) });
    await lose(wrong);
    expect(await merge(open, wrong)).toBe("merged");
    expect(await leadOf(open)).toMatchObject({ lost: null, next: { why: "follow_up" } });

    const [lost, quiet] = [await aFormLead(600), await aFormLead(700)];
    await loseBefore(lost, 500);
    await merge(lost, quiet);
    expect(await leadOf(lost)).toMatchObject({ lost: { label: "The price" } });

    const [was, back] = [await aFormLead(600), await aFormLead(5)];
    await loseBefore(was, 500);
    await merge(was, back);
    expect(await leadOf(was)).toMatchObject({ lost: null, next: { why: "again" } });

    const [gone, booked] = [await aFormLead(600), await aPersonsId({ contactable: 1 })];
    await loseBefore(gone, 500);
    await aVisit({ person_id: booked, type: "consultation", window_start: inDays(2), first_seen_at: ago(60) });
    await merge(gone, booked);
    expect(await leadOf(gone)).toMatchObject({ lost: null, step: "booked" });

    // One record lost for never answering, the other spoken to and to be called again.
    const [dead, worked] = [await aFormLead(700), await aFormLead(800)];
    await contact(worked, { follow_up_at: inDays(5) });
    await loseBefore(dead, 500);
    await merge(dead, worked);
    expect(await leadOf(dead)).toMatchObject({ lost: null, next: { why: "follow_up" } });

    const [left, writer] = [await aFormLead(700), await aFormLead(800)];
    await loseBefore(left, 500);
    await aChatWith(writer, [60, { direction: "in", author: "client" }]);
    await env.DB.prepare("UPDATE conversations SET last_inbound_at = ?2 WHERE person_id = ?1")
      .bind(writer, ago(60))
      .run();
    await merge(left, writer);
    expect(await leadOf(left)).toMatchObject({ lost: null, next: { why: "reply" } });
  });

  it("keep that either stopped our calls themselves", async () => {
    const [kept, gone] = [await aFormLead(600), await aFormLead(600)];
    const stop = { personId: gone, now: NOW };
    await env.DB.batch(await leadStopStatements(env.DB, stop));
    await contact(kept, { follow_up_at: inDays(1) });
    await merge(kept, gone);
    expect(await leadOf(kept)).toMatchObject({ no_contact: true, next: null });
  });

  it("keep that either asked us not to contact them, over a day to try the other again", async () => {
    const [kept, never] = [await aFormLead(600), await aFormLead(600)];
    await loseBefore(kept, 500, { try_on: "2027-03-15" });
    await loseBefore(never, 500, { reason: "not_ready", no_contact: true });
    await merge(kept, never);
    expect(await leadOf(kept)).toMatchObject({
      no_contact: true,
      lost: { label: "Not ready yet", try_on: null },
    });
    expect((await personRow(kept))?.contactable).toBe(0);

    const [open, asked] = [await aFormLead(600), await aFormLead(600)];
    await loseBefore(asked, 500, { no_contact: true });
    await merge(open, asked);
    expect(await leadOf(open)).toMatchObject({ no_contact: true, lost: null, next: null });

    // Nor is one followed up, or to be tried again, whose other record said never and is open again.
    const asks = async (minutes: number) => {
      const id = await aFormLead(minutes);
      await post(neha(), `/api/clients/${id}/lost`, { lost_reason: "price", no_contact: true });
      await post(neha(), `/api/clients/${id}/lost`, { lost_reason: null });
      return id;
    };
    const refused = await asks(600);
    await merge(refused, await aFormLead(600));
    expect(await leadOf(refused)).toMatchObject({ no_contact: true, next: null });
    const followed = await aFormLead(600);
    await contact(followed, { follow_up_at: inDays(1) });
    await merge(followed, await asks(600));
    expect(await leadOf(followed)).toMatchObject({ no_contact: true, next: null });
    const later = await aFormLead(600);
    await loseBefore(later, 500, { try_on: "2027-03-15" });
    await merge(later, await asks(700));
    expect(await leadOf(later)).toMatchObject({ no_contact: true, lost: { label: "The price", try_on: null } });

    // Agreed again since, the ask is over, and the other's word stands.
    const [first, second] = [await aFormLead(600), await aFormLead(600)];
    await loseBefore(second, 500, { no_contact: true });
    await env.DB.prepare("UPDATE people SET contactable = 1 WHERE id = ?1").bind(second).run();
    await merge(first, second);
    expect((await personRow(first))?.contactable).toBe(1);
  });

  it("keep the city staff set on either, the kept record's first", async () => {
    const [kept, other] = [await aFormLead(60, {}), await aFormLead(60, { said_city: "Delhi" })];
    await merge(kept, other);
    expect([(await personRow(kept))?.said_city, (await personRow(other))?.said_city]).toEqual(["Delhi", null]);
    const third = await aFormLead(60, { said_city: "Noida" });
    await merge(kept, third);
    expect((await personRow(kept))?.said_city).toBe("Delhi");
  });
});

describe("someone whose own patch we serviced", () => {
  it("is a lead still, and their page says so", async () => {
    const record = async (id: string) =>
      (await request(neha(), `/api/clients/${id}`)).json<{ is_lead: boolean; stage: string }>();
    const id = await aFormLead();
    await aVisit({ person_id: id, type: "service", tier: "own_patch", status: "completed", window_start: ago(60) });
    expect(await record(id)).toMatchObject({ is_lead: true });
    await aVisit({ person_id: id, type: "first_fit", status: "completed", window_start: ago(30) });
    expect(await record(id)).toMatchObject({ is_lead: false, stage: "active" });
  });
});

describe("what Growth may do for a lead", () => {
  it("is for the client a booking's body names, whoever its query does", async () => {
    const [lead, client] = [await aFormLead(), await aPersonsId()];
    await aVisit({ person_id: client, type: "first_fit", status: "completed", window_start: ago(900) });
    const booking = {
      ...{ client, kind: "service", date: "2026-09-24", window: "morning" },
      starts_at: "2026-09-24T04:30:00.000Z",
    };
    expect((await post(neha(), `/api/visits?client=${lead}`, booking)).status).toBe(403);
  });

  it("changes no client's city by a call taken from them", async () => {
    const client = await aPersonsId({ said_city: "Delhi" });
    const call = {
      name: "Karan Bhatia",
      mobile: (await mobileOf(client))?.slice(3),
      channel: "partner",
      city: "Noida",
    };
    await post(neha(), "/api/leads/call", call);
    expect((await personRow(client))?.said_city).toBe("Noida");
    await aVisit({ person_id: client, type: "first_fit", status: "completed", window_start: ago(900) });
    await post(neha(), "/api/leads/call", { ...call, city: "Gurgaon" });
    expect((await personRow(client))?.said_city).toBe("Noida");
  });
});

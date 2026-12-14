// A lead who stops our messages themselves, and what that stops (docs/decisions/0416-the-try-on-notice-tells-of-a-call.md):
// Growth's calls for as long as they are a lead, and nothing Care ask of a visit or an order of theirs. NOW is noon on a
// Monday in India. Every name and number is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { leadNumberProved } from "../../../src/domain/booking/public-lead.ts";
import { contactableByTyping } from "../../../src/domain/clients/people.ts";
import { leadStopStatements } from "../../../src/domain/leads/stopped.ts";
import { tryLostAgain } from "../../../src/domain/leads/try-again.ts";
import { mergeClients } from "../../../src/domain/merging/merge.ts";
import { askedNotAsClientSql, askedNotSql } from "../../../src/lib/asked-not.ts";
import { CARE_HOURS } from "../../../src/policy/care-hours.ts";
import { writes } from "../care/whatsapp-writer.ts";
import { aLead, aVisit } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { NOW } from "../helpers.ts";
import { post } from "../ops/staff-fixtures.ts";
import {
  aFormLead,
  ago,
  aPersonsId,
  asksNoContact,
  contact,
  growthTeamOfTwo,
  inDays,
  leadOf,
  leaves,
  lose,
  mobileOf,
  neha,
  personRow,
  tasks,
} from "./lead-fixtures.ts";

beforeEach(growthTeamOfTwo);

const ASHA = { kind: "staff", id: "asha@maneman.test" } as const;
/** Whether Growth's rule still holds them to have asked. */
const askedStill = (id: string) =>
  env.DB.prepare(`SELECT ${askedNotSql("?1")} AS asked`)
    .bind(id)
    .first<number>("asked");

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
    const [fitted, ...leads] = clients;
    // Growth's lists read it of each who is a lead still; what Care ask of a visit or an order does not.
    const asked = async (id = "") => {
      const row = await env.DB.prepare(`SELECT ${askedNotSql("?1")} AS any, ${askedNotAsClientSql("?1")} AS client`)
        .bind(id)
        .first<{ any: number; client: number }>();
      return [row?.any, row?.client];
    };
    expect(await asked(fitted)).toEqual([0, 0]);
    expect(await personRow(fitted ?? "")).toMatchObject({ contactable: 1 });
    for (const id of leads) expect(await asked(id)).toEqual([1, 0]);
    const no = env.DB.prepare("SELECT COUNT(*) AS n FROM consents WHERE granted = 0 AND source = 'whatsapp_stop'");
    expect(await no.first("n")).toBe(2 * clients.length);
    // A consultation, or a fit called off, is nothing of theirs under way.
    const others = [await booked({ type: "consultation" }), await booked({ type: "first_fit", status: "cancelled" })];
    for (const id of others) await stops(id);
    for (const id of others) expect(await asked(id)).toEqual([1, 1]);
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

  // Most reply to a visit's reminder: the fit then called off, the board asked for a call to them the next day.
  it("sent to the reminder of a fit stands once that is called off, or came to nothing", async () => {
    for (const status of ["cancelled", "terminated"]) {
      const id = await aFormLead(60 * 24 * 12);
      const consulted = { type: "consultation", status: "completed", window_start: ago(60 * 24 * 11) };
      await aVisit({ person_id: id, ...consulted });
      await contact(id, { follow_up_at: inDays(1) });
      const fit = await aVisit({ person_id: id, type: "first_fit", status: "scheduled", window_start: inDays(1) });
      await stops(id);
      const worn = { kind: "silk", fitted_month: "2026-04", ends_month: "2026-10", recorded_at: ago(5) };
      await writeRow("current_patches", { id: `worn-${status}`, person_id: id, ...worn }, {});
      await env.DB.prepare("UPDATE lead_contacts SET at = ?1").bind(ago(10)).run();
      await env.DB.prepare("UPDATE appointments SET status = ?2 WHERE id = ?1").bind(fit.id, status).run();
      expect(await leadOf(id), status).toMatchObject({ no_contact: true, next: null });
      expect(await tasks("first_fit_to_book"), status).toEqual([]);
      expect(await tasks("patch_ending"), status).toEqual([]);
    }
  });

  it("is not taken back by a number only typed, though a fit was booked then", async () => {
    const id = await aFormLead(600);
    await stops(id);
    const fit = await aVisit({ person_id: id, type: "first_fit", status: "scheduled", window_start: inDays(1) });
    await contactableByTyping(env.DB, id).run();
    await env.DB.prepare("UPDATE appointments SET status = 'cancelled' WHERE id = ?1").bind(fit.id).run();
    expect(await leadOf(id)).toMatchObject({ no_contact: true });
  });

  it("brings back no note of staff's they had agreed over since", async () => {
    const id = await aFormLead(600);
    await asksNoContact(id);
    await env.DB.prepare("UPDATE people SET contactable = 1 WHERE id = ?1").bind(id).run();
    await stops(id);
    const visit = await aVisit({ person_id: id, type: "first_fit", status: "completed", window_start: ago(300) });
    const rating = { appointment_id: visit.id, person_id: id, stars: 1, low: 1, created_at: ago(200) };
    await writeRow("visit_ratings", rating, {});
    expect(await tasks("low_rating")).toEqual([visit.id]);
    // One that still stood is kept.
    const other = await aFormLead(600);
    await asksNoContact(other);
    await stops(other);
    const kept = env.DB.prepare("SELECT lost_no_contact AS n FROM person_attribution WHERE person_id = ?1");
    expect(await kept.bind(other).first("n")).toBe(1);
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
    const asked = env.DB.prepare(`SELECT ${askedNotAsClientSql("?1")} AS asked`);
    expect(await asked.bind(id).first("asked")).toBe(1);
  });

  it("brings back no such note from another record of theirs, merged with it", async () => {
    for (const stopped of ["kept", "merged"] as const) {
      const pair = { kept: await aFormLead(600), merged: await aFormLead(600) };
      const noted = stopped === "kept" ? pair.merged : pair.kept;
      await asksNoContact(noted);
      await env.DB.prepare("UPDATE people SET contactable = 1 WHERE id = ?1").bind(noted).run();
      await env.DB.batch(await leadStopStatements(env.DB, { personId: pair[stopped], now: NOW }));
      await mergeClients(env.DB, { ...pair, actor: ASHA, requestId: "merge", now: NOW });
      const visit = { person_id: pair.kept, type: "first_fit", status: "completed", window_start: ago(300) };
      const { id: fit = "" } = await aVisit(visit);
      const rating = { appointment_id: fit, person_id: pair.kept, stars: 1, low: 1, created_at: ago(200) };
      await writeRow("visit_ratings", rating, {});
      expect(await tasks("low_rating"), stopped).toContain(fit);
      expect(await askedStill(pair.kept), stopped).toBe(1);
    }
  });

  it("stands on the record kept of two that are one person, whichever has a fit booked", async () => {
    for (const stopped of ["kept", "merged"] as const) {
      const pair = { kept: await aFormLead(600), merged: await aFormLead(600) };
      await env.DB.batch(await leadStopStatements(env.DB, { personId: pair[stopped], now: NOW }));
      const other = stopped === "kept" ? pair.merged : pair.kept;
      await contact(other, { follow_up_at: inDays(1) });
      const fit = await aVisit({ person_id: other, type: "first_fit", status: "scheduled", window_start: inDays(2) });
      await mergeClients(env.DB, { ...pair, actor: ASHA, requestId: "merge", now: NOW });
      await env.DB.prepare("UPDATE appointments SET status = 'cancelled' WHERE id = ?1").bind(fit.id).run();
      expect(await leadOf(pair.kept), stopped).toMatchObject({ no_contact: true, next: null });
    }
  });
});

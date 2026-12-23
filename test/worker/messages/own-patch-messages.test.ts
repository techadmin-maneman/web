// What WhatsApp tells someone who wears another brand's hair patch (src/domain/visits/own-patch-messages.ts). NOW is
// Monday 21 September 2026, 12 noon in India; the evening's messages go from 6 pm. Every name and number here is made up.
//
// What these hold: the welcome as they are first marked, from each place that marks them, and never for one on record
// before, serviced or with the service booked; one nudge on the day ops set while nothing is booked; neither without the
// launch alert's consent, nor once it is withdrawn; and their first service booked, reminded and followed in its own words.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { renderMessage } from "../../../src/config/message-templates.ts";
import { bookedPatchStatements, setCurrentPatch } from "../../../src/domain/clients/current-patch.ts";
import { composeVisitMessage } from "../../../src/domain/messages/visit-message-text.ts";
import { composeFollowUp } from "../../../src/domain/visits/follow-ups.ts";
import { composeOwnPatchMessage, type OwnPatchMessageKind } from "../../../src/domain/visits/own-patch-messages.ts";
import { PATCH_RULE } from "../../../src/policy/current-patch.ts";
import { CHECK_IN_DAYS } from "../../../src/policy/follow-ups.ts";
import { aConsent, aLead, aPayment, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { followUp, nudge, nudgeOwnPatch } from "../flows/timed-pass.ts";
import { captureLogs, markDatabase, NOW } from "../basics.ts";
import { JOB, PERSON as CLIENT, working } from "../job-fixtures.ts";
import { contact } from "../leads/lead-fixtures.ts";

const PERSON = "99999999-9999-4999-8999-999999999999";
const ORIGIN = "https://maneman.in";
const HOUR = 18;
const DAYS = 3;
/** 6 pm in India on Monday 21 September, and so many days later. */
const evening = (days = 0) => new Date(Date.parse("2026-09-21T12:30:00Z") + days * 86_400_000);
const OWN = { person_id: PERSON, type: "service", tier: "own_patch", technician_id: "t9" } as const;

const mark = (kind: "mono" | "none" = "mono", now = NOW) =>
  setCurrentPatch(env.DB, {
    personId: PERSON,
    patch: { brand: "Norvane", kind, fitted_month: null, last_service_date: null },
    worn: PATCH_RULE,
    callsStopped: "as_before",
    now,
    audit: { surface: "ops", actor: { kind: "staff", id: "ops@localhost" }, requestId: "req" },
  });
const agrees = (granted = 1, at = NOW) =>
  aConsent(PERSON, {
    purpose: "whatsapp_launches",
    notice_version: "whatsapp-launches-v1",
    granted,
    created_at: at.toISOString(),
  });
const welcomes = async (person = PERSON) =>
  (
    await env.DB.prepare("SELECT id FROM outbound_messages WHERE kind = 'own_patch_welcome' AND person_id = ?1")
      .bind(person)
      .all()
  ).results.length;
const welcomeSent = () =>
  env.DB.prepare(
    "UPDATE outbound_messages SET state = 'sent', sent_at = created_at WHERE kind = 'own_patch_welcome'",
  ).run();
const nudges = (days: number) => nudgeOwnPatch(evening(days), DAYS, HOUR);
const compose = (kind: OwnPatchMessageKind) =>
  composeOwnPatchMessage(env.DB, { kind, personId: PERSON, origin: ORIGIN });

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await aTechnician({ id: "t9" });
  await aPerson({ id: PERSON, name: "Rohit Malhotra", mobile_e164: "+919810000091" });
  await aConsent(PERSON);
});

describe("the welcome", () => {
  it("goes as someone is first marked, once, with where to book and no price", async () => {
    await agrees();
    expect(await mark()).not.toBeNull();
    const composed = await compose("own_patch_welcome");
    const params = ["Rohit", "https://maneman.in/book"];
    expect(composed).toEqual({ template: "own_patch_welcome_v1", params, hindi: {} });
    if ("template" in composed) expect(renderMessage(composed.template, composed.params)).not.toContain("Rs.");

    const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
    expect(await mark("none", later(1))).toBeNull();
    expect(await mark("mono", later(2))).toBeNull();
    expect(await welcomes()).toBe(1);
  });

  it("is not written for one who never agreed, or said no", async () => {
    expect(await mark()).toBeNull();
    await agrees();
    await agrees(0, new Date(NOW.getTime() + 1));
    await env.DB.prepare("DELETE FROM current_patches").run();
    expect(await mark()).toBeNull();
    expect(await welcomes()).toBe(0);
  });

  it("is not sent once they stopped our messages, or booked the service, after it was written", async () => {
    await agrees();
    await mark();
    await aVisit({ ...OWN, id: "booked", status: "scheduled" });
    expect(await compose("own_patch_welcome")).toEqual({ skip: "a visit is booked or done" });
    await env.DB.prepare("UPDATE appointments SET status = 'cancelled'").run();
    expect(await compose("own_patch_welcome")).toMatchObject({ template: "own_patch_welcome_v1" });
    await agrees(0, new Date(NOW.getTime() + 1));
    expect(await compose("own_patch_welcome")).toEqual({ skip: "no consent to WhatsApp launches" });
  });

  it("is never for one on record before, wearing none, whom we fitted, or who books the service", async () => {
    await agrees();
    await env.DB.prepare(
      "INSERT INTO current_patches (id, person_id, kind, recorded_at) VALUES ('old', ?1, 'silk', '2026-09-01T06:30:00.000Z')",
    )
      .bind(PERSON)
      .run();
    expect(await mark()).toBeNull();
    await env.DB.prepare("DELETE FROM current_patches").run();
    expect(await mark("none")).toBeNull();
    await env.DB.prepare("DELETE FROM current_patches").run();

    await aVisit({ ...OWN, id: "booked", status: "scheduled" });
    await env.DB.batch(bookedPatchStatements(env.DB, { personId: PERSON, visitId: "booked", at: NOW.toISOString() }));
    expect(await mark()).toBeNull();
    await env.DB.prepare("DELETE FROM current_patches").run();
    await env.DB.prepare("UPDATE appointments SET type = 'first_fit', tier = 'essential', status = 'completed'").run();
    expect(await mark()).toBeNull();
    expect(await welcomes()).toBe(0);
  });

  it("goes as a contact with a lead marks them, and not where that call says never to message", async () => {
    await aLead(PERSON, { source: "form" });
    await agrees();
    const patch = { brand: null, kind: "mono", fitted_month: null, last_service_date: null };
    const lost = { reason: "price", no_contact: true };
    expect((await contact(PERSON, { outcome: "not_interested", patch, lost })).status).toBe(200);
    expect(await welcomes()).toBe(0);

    const other = (await aPerson({ mobile_e164: "+919810000092" })).id ?? "";
    await aLead(other, { source: "form" });
    await aConsent(other, { purpose: "whatsapp_launches", notice_version: "whatsapp-launches-v1" });
    expect((await contact(other, { patch })).status).toBe(200);
    expect(await welcomes(other)).toBe(1);
  });

  it("goes as a technician marks them at a demo, once however often the close is sent", async () => {
    const job = await working("consultation");
    await aConsent(CLIENT, { purpose: "whatsapp_launches", notice_version: "whatsapp-launches-v1" });
    await job.workTo("outcome");
    const said = { kind: "mono", fitted_month: null };
    const close = { outcome: "done", going_ahead: false, lost_reason: "price", current_patch: said };
    const send = () => job.post(`/api/tech/jobs/${JOB}/outcome`, close, "event-outcome-01");
    await send();
    await send();
    expect(await env.DB.prepare("SELECT recorded_from FROM current_patches").all()).toMatchObject({
      results: [{ recorded_from: "demo" }],
    });
    expect(await env.DB.prepare("SELECT status FROM appointments WHERE id = ?1").bind(JOB).first("status")).toBe(
      "completed",
    );
    expect(await welcomes(CLIENT)).toBe(1);
  });
});

describe("the nudge", () => {
  beforeEach(async () => {
    await agrees();
    await mark();
    await welcomeSent();
  });

  it("goes once, on the evening of the day ops set, and not where the welcome never went", async () => {
    expect(await nudges(2)).toEqual([]);
    expect(await nudgeOwnPatch(new Date(evening(3).getTime() - 60 * 60_000), DAYS, HOUR)).toEqual([]);
    await env.DB.prepare("UPDATE outbound_messages SET state = 'skipped'").run();
    expect(await nudges(3)).toEqual([]);
    expect(await env.DB.prepare("SELECT outcome FROM flow_runs").first("outcome")).toBe("nothing_sent");
    await env.DB.prepare("DELETE FROM flow_runs").run();
    await welcomeSent();
    expect(await nudges(3)).toHaveLength(1);
    expect(await nudges(3)).toEqual([]);
    expect(await compose("own_patch_nudge")).toEqual({
      template: "own_patch_nudge_v1",
      params: ["Rohit", "https://maneman.in/book"],
      hindi: {},
    });
  });

  it("is not written, nor sent, with any visit booked, the consent withdrawn or ours fitted", async () => {
    await aVisit({ id: "demo", person_id: PERSON, type: "consultation", status: "scheduled" });
    expect(await nudges(3)).toEqual([]);
    expect(await compose("own_patch_nudge")).toEqual({ skip: "a visit is booked or done" });
    await env.DB.prepare("UPDATE appointments SET type = 'first_fit', status = 'completed'").run();
    expect(await nudges(3)).toEqual([]);
    expect(await compose("own_patch_nudge")).toEqual({ skip: "they no longer wear another brand's hair patch" });
    await env.DB.prepare("UPDATE appointments SET status = 'cancelled'").run();
    await agrees(0, new Date(NOW.getTime() + 1));
    expect(await nudges(3)).toEqual([]);
    expect(await compose("own_patch_nudge")).toEqual({ skip: "no consent to WhatsApp launches" });
  });

  it("is not for one marked lost", async () => {
    await env.DB.prepare(
      `INSERT INTO person_attribution (person_id, lost_reason, lost_at, updated_at) VALUES (?1, 'price', ?2, ?2)
       ON CONFLICT (person_id) DO UPDATE SET lost_reason = excluded.lost_reason, lost_at = excluded.lost_at`,
    )
      .bind(PERSON, NOW.toISOString())
      .run();
    expect(await nudges(3)).toEqual([]);
  });

  it("is held for one at it who asked meanwhile not to be contacted, and goes that evening once they agree again", async () => {
    await nudges(3);
    // At the nudge with their city's hour still to come.
    await env.DB.batch([
      env.DB.prepare("DELETE FROM outbound_messages WHERE kind = 'own_patch_nudge'"),
      env.DB.prepare("DELETE FROM flow_steps_done"),
      env.DB.prepare("UPDATE flow_runs SET ended_at = NULL, outcome = NULL, step = 'nudge'"),
      env.DB.prepare(
        `INSERT INTO person_attribution (person_id, lost_no_contact, updated_at) VALUES (?1, 1, ?2)
         ON CONFLICT (person_id) DO UPDATE SET lost_no_contact = 1`,
      ).bind(PERSON, NOW.toISOString()),
      env.DB.prepare("UPDATE people SET contactable = 0 WHERE id = ?1").bind(PERSON),
    ]);
    expect(await nudges(3)).toEqual([]);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM flow_steps_done").first("n")).toBe(0);
    expect(await compose("own_patch_nudge")).toEqual({ skip: "no consent to WhatsApp launches" });
    // Agreeing makes them contactable again.
    await env.DB.prepare("UPDATE people SET contactable = 1 WHERE id = ?1").bind(PERSON).run();
    expect(await nudges(3)).toHaveLength(1);
  });

  it("goes in the place of the nudges to book a fit", async () => {
    await aVisit({
      ...{ id: "demo", person_id: PERSON, type: "consultation", status: "completed", technician_id: "t9" },
      window_start: "2026-09-19T04:30:00.000Z",
    });
    const approved = { awaiting: new Set<never>(), reviewLink: null };
    expect(await nudge(evening(), HOUR, approved)).toEqual([]);
    await env.DB.prepare("DELETE FROM current_patches").run();
    expect(await nudge(evening(), HOUR, approved)).toHaveLength(1);
  });
});

describe("the first service of their own hair patch", () => {
  const said = async (kind: "payment_receipt" | "visit_reminder", id: string) => {
    const composed = await composeVisitMessage(env.DB, kind, id, PERSON);
    return "template" in composed ? composed.template : composed.skip;
  };
  const paid = (appointment: string) =>
    aPayment({
      razorpay_payment_id: `pay_${appointment}`,
      reference: `ref_${appointment}`,
      person_id: PERSON,
      appointment_id: appointment,
      kind: "visit",
    });

  it("is confirmed and reminded in its own words, and a later one as any service visit", async () => {
    await aVisit({ ...OWN, id: "first", status: "scheduled", window_start: "2026-09-22T06:30:00.000Z" });
    await paid("first");
    expect(await said("payment_receipt", "first")).toBe("own_patch_booked_v1");
    expect(await said("visit_reminder", "first")).toBe("own_patch_reminder_v1");

    await env.DB.prepare("UPDATE appointments SET status = 'completed'").run();
    await aVisit({ ...OWN, id: "second", status: "scheduled", window_start: "2026-10-22T06:30:00.000Z" });
    await paid("second");
    expect(await said("payment_receipt", "second")).toBe("visit_booked_v1");
    expect(await said("visit_reminder", "second")).toBe("visit_reminder_v1");
  });

  it("has its receipt alone without their consent to messages about visits", async () => {
    await aVisit({ ...OWN, id: "first", status: "scheduled", window_start: "2026-09-22T06:30:00.000Z" });
    await paid("first");
    await aConsent(PERSON, { granted: 0, created_at: new Date(NOW.getTime() + 1).toISOString() });
    expect(await said("payment_receipt", "first")).toBe("visit_booked_v1");
    expect(await said("visit_reminder", "first")).toBe("no consent to WhatsApp about visits");
  });

  it("is followed by the care guide three hours after, the first time alone", async () => {
    const done = { ...OWN, status: "completed" } as const;
    await aVisit({ ...done, id: "first", window_start: "2026-09-21T06:30:00.000Z" });
    const due = (now: Date) => followUp(now, CHECK_IN_DAYS, HOUR);
    expect(await due(evening())).toHaveLength(1);
    expect(await due(evening())).toEqual([]);
    const about = { kind: "own_patch_care", visitId: "first", personId: PERSON, origin: ORIGIN } as const;
    const says = {
      template: "own_patch_care_v1",
      params: ["Rohit", "https://maneman.in/guides/looking-after-a-hair-patch"],
      hindi: {},
    };
    expect(await composeFollowUp(env.DB, about, evening())).toEqual(says);
    // Its words may thank them for having us today.
    const untrue = { today: "the visit was on an earlier day" };
    expect(await composeFollowUp(env.DB, about, evening(1))).toEqual({ ...says, untrue });

    await aVisit({ ...done, id: "second", window_start: "2026-10-21T06:30:00.000Z" });
    expect(await due(evening(30))).toEqual([]);
  });
});

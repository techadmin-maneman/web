// A client's record for the technicians (docs/decisions/0242-client-record.md): the alerts and the note left at a close,
// kept on the client, never in the event, once however often the phone sends the close; the job card's alerts and
// handoff; and the client's history with its photographs, for the technician's own job alone. NOW is Monday 21
// September 2026, 12 noon in India; today's job is at 13:00. Every name here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { captureLogs, markDatabase, NOW } from "../helpers.ts";
import { alertAtClose } from "../../../src/domain/clients/client-alerts.ts";
import { noteAtClose } from "../../../src/domain/clients/handoff-notes.ts";
import { serviceIntervalStatements } from "../../../src/domain/clients/service-interval.ts";
import { MINUTE_MS } from "../../../src/lib/durations.ts";
import { NEXT_VISIT_DAYS } from "../../../src/policy/next-visit.ts";
import { uuidv7 } from "../../../apps/tech/src/store/uuidv7.ts";
import { IMRAN, JOB, PERSON, SAMEER, working, type Working } from "../job-fixtures.ts";
import { aPerson, aVisit } from "../fixtures/index.ts";

const EARLIER = "22222222-2222-4222-8222-222222222299";
const OLDER = "22222222-2222-4222-8222-222222222298";
const LATER = "22222222-2222-4222-8222-222222222297";
const OPEN = "22222222-2222-4222-8222-222222222296";
const PHOTO = "44444444-4444-4444-8444-444444444441";

beforeEach(async () => {
  captureLogs();
  await markDatabase();
});

/** Rohit's service visit on 1 September, done by Imran, with a note for the next, its after photographs and a piece. */
async function anEarlierVisit(): Promise<void> {
  const at = "2026-09-01T05:00:00.000Z";
  await aVisit({
    id: EARLIER,
    person_id: PERSON,
    status: "completed",
    window_start: at,
    technician_id: IMRAN,
  });
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO handoff_notes (appointment_id, person_id, technician_id, body, written_at)
       VALUES (?1, ?2, ?3, 'Edge lifting at the left temple.', ?4)`,
    ).bind(EARLIER, PERSON, IMRAN, at),
    env.DB.prepare(
      "INSERT INTO photo_sets (id, appointment_id, phase, created_at) VALUES ('set-1', ?1, 'after', ?2)",
    ).bind(EARLIER, at),
    env.DB.prepare(
      `INSERT INTO photos (id, photo_set_id, angle, r2_key, content_type, bytes, taken_at, created_at)
       VALUES (?1, 'set-1', 'front', 'after/front.jpg', 'image/jpeg', 3, ?2, ?2)`,
    ).bind(PHOTO, at),
  ]);
  await env.CLIENT_PHOTOS.put("after/front.jpg", new Uint8Array([1, 2, 3]));
}

const outcome = (job: Working, body: object, event = "event-outcome-01") =>
  job.post(`/api/tech/jobs/${JOB}/outcome`, body, event);

describe("what a close leaves on the client's record", () => {
  it("keeps the note for the next technician and an alert, once, in their own tables and not in the event", async () => {
    const job = await working("service");
    await job.workTo("outcome");
    const close = { outcome: "done", handoff_note: "Use the softer tape.", client_alert: "Allergic to latex." };
    expect((await outcome(job, close)).status).toBe(202);
    expect((await outcome(job, close)).status).toBe(202);

    expect(await env.DB.prepare("SELECT body, technician_id FROM handoff_notes").all()).toMatchObject({
      results: [{ body: "Use the softer tape.", technician_id: IMRAN }],
    });
    expect(await env.DB.prepare("SELECT body, appointment_id FROM client_alerts").all()).toMatchObject({
      results: [{ body: "Allergic to latex.", appointment_id: JOB }],
    });
    const event = await env.DB.prepare("SELECT body FROM job_events WHERE kind = 'outcome'").first<{ body: string }>();
    expect(event?.body).not.toContain("tape");
    expect(event?.body).not.toContain("latex");
  });

  it("leaves nothing from another step's event ID sent to the close", async () => {
    const job = await working("service");
    await job.workTo("outcome");
    const answer = await outcome(job, { outcome: "done", client_alert: "Late." }, "event-checkin-01");
    expect(answer.status).toBe(202);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM client_alerts").first()).toEqual({ n: 0 });
  });

  it("keeps the close sent again within the hour after it, and nothing it brings past the hour", async () => {
    let now = NOW;
    const job = await working("service", { now: () => now });
    await job.workTo("outcome");
    expect((await outcome(job, { outcome: "done" })).status).toBe(202);

    now = new Date(NOW.getTime() + 10 * MINUTE_MS);
    expect((await outcome(job, { outcome: "done", handoff_note: "Use the softer tape." })).status).toBe(202);
    now = new Date(NOW.getTime() + 61 * MINUTE_MS);
    expect((await outcome(job, { outcome: "done", client_alert: "Late." })).status).toBe(202);

    expect(await env.DB.prepare("SELECT body FROM handoff_notes").all()).toMatchObject({
      results: [{ body: "Use the softer tape." }],
    });
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM client_alerts").first()).toEqual({ n: 0 });
  });

  it("keeps the note of a close held offline, sent again within the hour after it reached us", async () => {
    const at = (minutes: number) => new Date(NOW.getTime() + minutes * MINUTE_MS);
    let now = at(70);
    const job = await working("service", { now: () => now });
    await job.workTo("outcome");
    // Closed at 1:20 pm with no signal; it reached us at 3 pm, and the answer was lost.
    const heldOffline = uuidv7(at(80).getTime());
    now = at(180);
    expect((await outcome(job, { outcome: "done" }, heldOffline)).status).toBe(202);
    now = at(181);
    expect((await outcome(job, { outcome: "done", client_alert: "Allergic to latex." }, heldOffline)).status).toBe(202);
    expect(await env.DB.prepare("SELECT body FROM client_alerts").all()).toMatchObject({
      results: [{ body: "Allergic to latex." }],
    });
  });

  // docs/decisions/0407-the-patch-they-wear.md.
  it("keeps the patch they wear that is not ours, once and not in the event, for the next job's card", async () => {
    const job = await working("consultation");
    await job.workTo("outcome");
    const worn = { kind: "french_lace", fitted_month: "2026-09" };
    const close = { outcome: "done", going_ahead: false, lost_reason: "price", current_patch: worn };
    expect((await outcome(job, close)).status).toBe(202);
    expect((await outcome(job, close)).status).toBe(202);

    const kept = "SELECT kind, fitted_month, ends_month, appointment_id, calls_stopped_at FROM current_patches";
    expect((await env.DB.prepare(kept).all()).results).toEqual([
      { ...worn, ends_month: "2027-03", appointment_id: JOB, calls_stopped_at: null },
    ]);
    const event = await env.DB.prepare("SELECT body FROM job_events WHERE kind = 'outcome'").first<{ body: string }>();
    expect(event?.body).not.toContain("french_lace");
    expect(await (await job.get(`/api/tech/jobs/${JOB}`)).json()).toMatchObject({ current_patch: worn });
  });

  it("leaves nothing on the record of a person erased before the close is sent again", async () => {
    let now = NOW;
    const job = await working("consultation", { now: () => now });
    await job.workTo("outcome");
    const close = { outcome: "done", going_ahead: false, lost_reason: "price" };
    expect((await outcome(job, close)).status).toBe(202);
    await env.DB.prepare("UPDATE people SET erased_at = ?1 WHERE id = ?2").bind(NOW.toISOString(), PERSON).run();
    now = new Date(NOW.getTime() + 10 * MINUTE_MS);
    const worn = { kind: "silk", fitted_month: null };
    const said = { handoff_note: "Use the softer tape.", client_alert: "Allergic to latex.", current_patch: worn };
    await outcome(job, { ...close, ...said });
    for (const table of ["handoff_notes", "client_alerts", "current_patches"]) {
      expect(await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first(), table).toEqual({ n: 0 });
    }
  });

  // "Allergic to latex", raised as Care merged the client's two records, was nobody's.
  it("is kept on the record a client's was merged into as the visit closed", async () => {
    const standing = "11111111-1111-4111-8111-111111110099";
    await working("consultation");
    await aPerson({ id: standing });
    await env.DB.prepare("UPDATE people SET merged_into = ?1, erased_at = ?2 WHERE id = ?3")
      .bind(standing, NOW.toISOString(), PERSON)
      .run();
    const close = { personId: PERSON, appointmentId: JOB, technicianId: IMRAN, now: NOW };
    await env.DB.batch([
      alertAtClose(env.DB, { ...close, body: "Allergic to latex." }),
      noteAtClose(env.DB, { ...close, body: "Use the softer tape." }),
    ]);
    for (const table of ["handoff_notes", "client_alerts"]) {
      const { results } = await env.DB.prepare(`SELECT person_id FROM ${table}`).all();
      expect(results, table).toEqual([{ person_id: standing }]);
    }
  });

  // A phone sends a close again where its answer was lost, and put back the patch it had, over what Care had put right.
  it.each([
    ["recorded another", []],
    ["recorded the one already there", ["silk"]],
  ])("leaves Care's correction where a close that %s is sent again", async (_what, before) => {
    let now = NOW;
    const job = await working("consultation", { now: () => now });
    await job.workTo("outcome");
    const recorded = (kind: string, at: Date) =>
      env.DB.batch([
        env.DB.prepare("UPDATE current_patches SET replaced_at = ?1 WHERE replaced_at IS NULL").bind(at.toISOString()),
        env.DB.prepare(
          `INSERT INTO current_patches (id, person_id, kind, fitted_month, recorded_at) VALUES (?1, ?2, ?3, NULL, ?4)`,
        ).bind(`${kind}-${at.toISOString()}`, PERSON, kind, at.toISOString()),
      ]);
    for (const kind of before) await recorded(kind, new Date("2026-09-01T06:30:00.000Z"));
    const worn = { kind: "silk", fitted_month: null };
    const close = { outcome: "done", going_ahead: false, lost_reason: "price", current_patch: worn };
    expect((await outcome(job, close)).status).toBe(202);

    await recorded("mono", new Date(NOW.getTime() + 5 * MINUTE_MS));
    now = new Date(NOW.getTime() + 10 * MINUTE_MS);
    expect((await outcome(job, close)).status).toBe(202);
    const stands = await env.DB.prepare("SELECT kind FROM current_patches WHERE replaced_at IS NULL").all();
    expect(stands.results).toEqual([{ kind: "mono" }]);
  });

  it("refuses a patch of no type with a month, and one it does not know", async () => {
    const job = await working("consultation");
    await job.workTo("outcome");
    for (const patch of [
      { kind: "none", fitted_month: "2026-09" },
      { kind: "wig", fitted_month: null },
    ])
      expect((await outcome(job, { outcome: "done", going_ahead: false, current_patch: patch })).status).toBe(400);
    expect((await env.DB.prepare("SELECT id FROM current_patches").all()).results).toEqual([]);
  });

  it("keeps a service visit's days to the next service on the client, audited as the technician's, once", async () => {
    const job = await working("service");
    await job.workTo("outcome");
    expect((await outcome(job, { outcome: "done", service_every_days: 15 })).status).toBe(202);
    expect((await outcome(job, { outcome: "done", service_every_days: 15 })).status).toBe(202);

    const person = await env.DB.prepare("SELECT service_every_days FROM people WHERE id = ?1").bind(PERSON).first();
    expect(person).toEqual({ service_every_days: 15 });
    const audit = await env.DB.prepare(
      "SELECT surface, actor_kind, actor, subject_id, detail FROM audit_log WHERE action = 'client.service_every'",
    ).all();
    expect(audit.results).toEqual([
      { surface: "tech", actor_kind: "technician", actor: IMRAN, subject_id: PERSON, detail: '{"days":15}' },
    ]);
    const event = await env.DB.prepare("SELECT body FROM job_events WHERE kind = 'outcome'").first<{ body: string }>();
    expect(event?.body).not.toContain("service_every");
  });

  it("keeps the days of a close sent again within the hour, unless they were changed after it reached us", async () => {
    let now = NOW;
    const job = await working("service", { now: () => now });
    await job.workTo("outcome");
    expect((await outcome(job, { outcome: "done" })).status).toBe(202);
    const own = async () =>
      env.DB.prepare("SELECT service_every_days AS days FROM people WHERE id = ?1").bind(PERSON).first();

    now = new Date(NOW.getTime() + 5 * MINUTE_MS);
    expect((await outcome(job, { outcome: "done", service_every_days: 20 })).status).toBe(202);
    expect(await own()).toEqual({ days: 20 });

    const opsChange = { surface: "ops", actor: { kind: "staff", id: "ops@localhost" }, requestId: "r-ops" } as const;
    await env.DB.batch(
      serviceIntervalStatements(env.DB, { ...opsChange, personId: PERSON, days: 30, now: new Date(now.getTime() + 1) }),
    );
    now = new Date(NOW.getTime() + 10 * MINUTE_MS);
    expect((await outcome(job, { outcome: "done", service_every_days: 15 })).status).toBe(202);
    expect(await own()).toEqual({ days: 30 });
  });

  it("keeps no days from any close but a service visit's", async () => {
    const demo = await working("consultation");
    await demo.workTo("outcome");
    expect((await outcome(demo, { outcome: "done", going_ahead: true, service_every_days: 15 })).status).toBe(202);
    const person = await env.DB.prepare("SELECT service_every_days FROM people WHERE id = ?1").bind(PERSON).first();
    expect(person).toEqual({ service_every_days: null });
  });

  it("keeps days past how far ahead clients may book to that, so the close still lands", async () => {
    const job = await working("service");
    await job.workTo("outcome");
    expect((await outcome(job, { outcome: "done", service_every_days: 90 })).status).toBe(202);
    const person = await env.DB.prepare("SELECT service_every_days FROM people WHERE id = ?1").bind(PERSON).first();
    expect(person).toEqual({ service_every_days: NEXT_VISIT_DAYS.horizon });
  });

  it("refuses days outside 7 to 90", async () => {
    const service = await working("service");
    await service.workTo("outcome");
    for (const days of [6, 91, 14.5]) {
      expect((await outcome(service, { outcome: "done", service_every_days: days })).status).toBe(400);
    }
  });

  it("refuses a note past its length", async () => {
    const job = await working("service");
    await job.workTo("outcome");
    const answer = await outcome(job, { outcome: "done", handoff_note: "x".repeat(501) });
    expect(answer.status).toBe(400);
  });
});

describe("the job card", () => {
  it("carries the client's own days and their package's at a service visit", async () => {
    const service = await working("service");
    await env.DB.prepare("UPDATE people SET service_every_days = 21 WHERE id = ?1").bind(PERSON).run();
    const card = await (await service.get(`/api/tech/jobs/${JOB}`)).json<{ service_every: unknown }>();
    expect(card.service_every).toEqual({ own: 21, package: 30, most: NEXT_VISIT_DAYS.horizon });
  });

  it("carries no days at a visit other than a service visit", async () => {
    const demo = await working("consultation");
    const demoCard = await (await demo.get(`/api/tech/jobs/${JOB}`)).json<{ service_every: unknown }>();
    expect(demoCard.service_every).toBeNull();
  });

  it("carries the client's alerts and the note left at their visit before, whoever left it, with its photographs", async () => {
    const job = await working("service");
    await anEarlierVisit();
    await env.DB.prepare(
      "INSERT INTO client_alerts (id, person_id, body, staff, written_at) VALUES ('al-1', ?1, 'Allergic to latex.', 'ops@maneman.in', ?2)",
    )
      .bind(PERSON, "2026-09-02T05:00:00.000Z")
      .run();
    const card = await (await job.get(`/api/tech/jobs/${JOB}`)).json<Record<string, unknown>>();
    expect(card).toMatchObject({
      client_alerts: [{ body: "Allergic to latex.", raised_by: { kind: "staff" } }],
      handoff: {
        note: "Edge lifting at the left temple.",
        technician: "Imran",
        visit_id: EARLIER,
        date: "2026-09-01",
        photos: [{ angle: "front", url: `/api/tech/jobs/${JOB}/history-photos/${PHOTO}` }],
      },
    });
  });
});

describe("the handoff on the card", () => {
  it("is the latest note left at an earlier visit, whoever left it", async () => {
    const job = await working("service");
    await anEarlierVisit();
    await aVisit({ id: OLDER, person_id: PERSON, status: "completed", window_start: "2026-08-01T05:00:00.000Z" });
    await env.DB.batch([
      env.DB.prepare("UPDATE handoff_notes SET technician_id = ?1").bind(SAMEER),
      env.DB.prepare(
        `INSERT INTO handoff_notes (appointment_id, person_id, technician_id, body, written_at)
         VALUES (?1, ?2, ?3, 'An older note.', '2026-08-01T05:00:00.000Z')`,
      ).bind(OLDER, PERSON, IMRAN),
    ]);
    const card = await (await job.get(`/api/tech/jobs/${JOB}`)).json<Record<string, unknown>>();
    expect(card).toMatchObject({ handoff: { note: "Edge lifting at the left temple.", technician: "Sameer" } });
  });
});

describe("the client's history", () => {
  it("is each visit closed before the job, newest first, with its note, photographs, and result", async () => {
    const job = await working("service");
    await anEarlierVisit();
    const answer = await job.get(`/api/tech/jobs/${JOB}/client-history`);
    expect(answer.status).toBe(200);
    expect(await answer.json()).toMatchObject({
      alerts: [],
      visits: [
        {
          id: EARLIER,
          date: "2026-09-01",
          type: "service",
          technician: "Imran",
          yours: true,
          note: "Edge lifting at the left temple.",
          photos: [{ angle: "front", url: `/api/tech/jobs/${JOB}/history-photos/${PHOTO}` }],
          consumables: [],
          piece: null,
        },
      ],
    });
    const photo = await job.get(`/api/tech/jobs/${JOB}/history-photos/${PHOTO}`);
    expect(photo.status).toBe(200);
    expect(photo.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("says which visits were another technician's, for the phone to name them", async () => {
    const job = await working("service");
    await anEarlierVisit();
    await env.DB.prepare("UPDATE appointments SET technician_id = ?2 WHERE id = ?1").bind(EARLIER, SAMEER).run();
    const { visits } = await (
      await job.get(`/api/tech/jobs/${JOB}/client-history`)
    ).json<{ visits: { technician: string; yours: boolean }[] }>();
    expect(visits).toMatchObject([{ technician: "Sameer", yours: false }]);
  });

  it("is not found for a job ops gave to another technician, nor its photographs", async () => {
    const job = await working("service");
    await anEarlierVisit();
    await env.DB.prepare("UPDATE appointments SET technician_id = ?2 WHERE id = ?1").bind(JOB, SAMEER).run();
    expect((await job.get(`/api/tech/jobs/${JOB}/client-history`)).status).toBe(404);
    expect((await job.get(`/api/tech/jobs/${JOB}/history-photos/${PHOTO}`)).status).toBe(404);
  });

  it("serves no photograph of another client's visit through this job", async () => {
    const job = await working("service");
    await anEarlierVisit();
    await aPerson({ id: "p-other" });
    await env.DB.prepare("UPDATE appointments SET person_id = 'p-other' WHERE id = ?1").bind(EARLIER).run();
    expect((await job.get(`/api/tech/jobs/${JOB}/history-photos/${PHOTO}`)).status).toBe(404);
  });

  it("leaves out the job's own visit, a later one and one not closed, and lists the rest newest first", async () => {
    const job = await working("service");
    await anEarlierVisit();
    await aVisit({ id: OLDER, person_id: PERSON, status: "completed", window_start: "2026-08-01T05:00:00.000Z" });
    await aVisit({ id: LATER, person_id: PERSON, status: "completed", window_start: "2026-09-25T05:00:00.000Z" });
    await aVisit({ id: OPEN, person_id: PERSON, status: "scheduled", window_start: "2026-09-10T05:00:00.000Z" });
    const { visits } = await (
      await job.get(`/api/tech/jobs/${JOB}/client-history`)
    ).json<{ visits: { id: string }[] }>();
    expect(visits.map((visit) => visit.id)).toEqual([EARLIER, OLDER]);
    // The card counts the same visits for the job's row, "2 visits since Aug", and dates the first.
    const card = await (await job.get(`/api/tech/jobs/${JOB}`)).json<{ client_visits: unknown }>();
    expect(card.client_visits).toEqual({ count: 2, first: "2026-08-01" });
  });

  it("gives a closed visit's result and what its last consumables step used, not every step sent", async () => {
    const job = await working("service");
    await job.workTo("consumables");
    const used = (quantity: number, event: string) =>
      job.post(`/api/tech/jobs/${JOB}/consumables`, { items: [{ name: "Walker tape", quantity }] }, event);
    expect((await used(2, "event-consumables-01")).status).toBe(202);
    expect((await used(3, "event-consumables-02")).status).toBe(202);
    await job.post(`/api/tech/jobs/${JOB}/photos`, { phase: "after" }, "event-afterphotos-01");
    expect((await outcome(job, { outcome: "done" })).status).toBe(202);
    // The day's next job of the client's, Imran's too, reads the closed one as history.
    await env.DB.prepare("UPDATE appointments SET status = 'completed' WHERE id = ?1").bind(JOB).run();
    await aVisit({ id: LATER, person_id: PERSON, window_start: "2026-09-21T10:30:00.000Z", technician_id: IMRAN });

    const answer = await job.get(`/api/tech/jobs/${LATER}/client-history`);
    expect(await answer.json()).toMatchObject({
      visits: [{ id: JOB, result: "done", consumables: [{ name: "Walker tape", quantity: 3, unit: null }] }],
    });
  });

  it("gives each thing used in the unit the stock counts it in", async () => {
    const job = await working("service");
    for (const consumable of [
      { name: "Tape strips", unit: "strip", sku_cost: 1200 },
      { name: "Solvent", unit: "ml", sku_cost: 50 },
    ]) {
      expect((await job.opsPost("/api/consumables", consumable)).status).toBe(200);
    }
    await job.workTo("consumables");
    const items = [
      { code: "tape_strips", quantity: 5 },
      { code: "solvent", quantity: 10 },
    ];
    expect((await job.post(`/api/tech/jobs/${JOB}/consumables`, { items }, "event-consumables-01")).status).toBe(202);
    await job.post(`/api/tech/jobs/${JOB}/photos`, { phase: "after" }, "event-afterphotos-01");
    expect((await outcome(job, { outcome: "done" })).status).toBe(202);
    await env.DB.prepare("UPDATE appointments SET status = 'completed' WHERE id = ?1").bind(JOB).run();
    await aVisit({ id: LATER, person_id: PERSON, window_start: "2026-09-21T10:30:00.000Z", technician_id: IMRAN });

    const answer = await job.get(`/api/tech/jobs/${LATER}/client-history`);
    expect(await answer.json()).toMatchObject({
      visits: [
        {
          id: JOB,
          yours: true,
          consumables: [
            { name: "Tape strips", quantity: 5, unit: "strip" },
            { name: "Solvent", quantity: 10, unit: "ml" },
          ],
        },
      ],
    });
  });

  it("gives the piece its last piece step fitted, not the one it named before", async () => {
    const job = await working("replacement");
    await job.workTo("piece");
    const piece = (code: string, event: string) => job.post(`/api/tech/jobs/${JOB}/piece`, { piece_code: code }, event);
    expect((await piece("MM-STD-5520-A", "event-piece-01")).status).toBe(202);
    expect((await piece("MM-STD-5521-A", "event-piece-02")).status).toBe(202);
    await env.DB.prepare("UPDATE appointments SET status = 'completed' WHERE id = ?1").bind(JOB).run();
    await aVisit({ id: LATER, person_id: PERSON, window_start: "2026-09-21T10:30:00.000Z", technician_id: IMRAN });

    const answer = await job.get(`/api/tech/jobs/${LATER}/client-history`);
    expect(await answer.json()).toMatchObject({ visits: [{ id: JOB, piece: "MM-STD-5521-A" }] });
  });

  it("serves no photograph of a visit after the job's", async () => {
    const job = await working("service");
    await anEarlierVisit();
    await env.DB.prepare("UPDATE appointments SET window_start = '2026-09-25T05:00:00.000Z' WHERE id = ?1")
      .bind(EARLIER)
      .run();
    expect((await job.get(`/api/tech/jobs/${JOB}/history-photos/${PHOTO}`)).status).toBe(404);
  });

  it("is not found for a job still locked, nor its photographs", async () => {
    const job = await working("service");
    await anEarlierVisit();
    // Tomorrow's job opens at 6 pm today; it is noon.
    await env.DB.prepare(
      "UPDATE appointments SET window_start = '2026-09-22T07:30:00.000Z', window_end = '2026-09-22T09:00:00.000Z' WHERE id = ?1",
    )
      .bind(JOB)
      .run();
    expect((await job.get(`/api/tech/jobs/${JOB}/client-history`)).status).toBe(404);
    expect((await job.get(`/api/tech/jobs/${JOB}/history-photos/${PHOTO}`)).status).toBe(404);
  });
});

describe("the photograph an angle is compared with", () => {
  it("is the client's last after photograph of it before the visit, and this visit's own before one after it", async () => {
    const job = await working("service");
    await anEarlierVisit();
    const before = await job.get(`/api/tech/jobs/${JOB}/compare/before/front`);
    expect(before.status).toBe(200);
    expect(before.headers.get("Cache-Control")).toBe("private, no-store");
    expect((await job.get(`/api/tech/jobs/${JOB}/compare/before/top`)).status).toBe(404);

    expect((await job.get(`/api/tech/jobs/${JOB}/compare/after/front`)).status).toBe(404);
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO photo_sets (id, appointment_id, phase, created_at) VALUES ('set-today', ?1, 'before', ?2)",
      ).bind(JOB, NOW.toISOString()),
      env.DB.prepare(
        `INSERT INTO photos (id, photo_set_id, angle, r2_key, content_type, bytes, taken_at, created_at)
         VALUES ('44444444-4444-4444-8444-444444444442', 'set-today', 'front', 'before/front.jpg', 'image/jpeg', 3, ?1, ?1)`,
      ).bind(NOW.toISOString()),
    ]);
    await env.CLIENT_PHOTOS.put("before/front.jpg", new Uint8Array([4, 5, 6]));
    const after = await job.get(`/api/tech/jobs/${JOB}/compare/after/front`);
    expect(after.status).toBe(200);
    expect(new Uint8Array(await after.arrayBuffer())).toEqual(new Uint8Array([4, 5, 6]));
  });

  it("is not found for a job ops gave to another technician", async () => {
    const job = await working("service");
    await anEarlierVisit();
    await env.DB.prepare("UPDATE appointments SET technician_id = ?2 WHERE id = ?1").bind(JOB, SAMEER).run();
    expect((await job.get(`/api/tech/jobs/${JOB}/compare/before/front`)).status).toBe(404);
  });

  it("compares with no photograph of another client's visit, a later visit or one deleted", async () => {
    const job = await working("service");
    await anEarlierVisit();
    const before = () => job.get(`/api/tech/jobs/${JOB}/compare/before/front`);
    await aPerson({ id: "p-other" });
    await env.DB.prepare("UPDATE appointments SET person_id = 'p-other' WHERE id = ?1").bind(EARLIER).run();
    expect((await before()).status).toBe(404);
    await env.DB.prepare(
      "UPDATE appointments SET person_id = ?2, window_start = '2026-09-25T05:00:00.000Z' WHERE id = ?1",
    )
      .bind(EARLIER, PERSON)
      .run();
    expect((await before()).status).toBe(404);
    await env.DB.prepare(
      "UPDATE appointments SET window_start = '2026-09-01T05:00:00.000Z', deleted_at = ?2 WHERE id = ?1",
    )
      .bind(EARLIER, NOW.toISOString())
      .run();
    expect((await before()).status).toBe(404);
  });

  it("compares with nothing for a job still locked", async () => {
    const job = await working("service");
    await anEarlierVisit();
    await env.DB.prepare(
      "UPDATE appointments SET window_start = '2026-09-22T07:30:00.000Z', window_end = '2026-09-22T09:00:00.000Z' WHERE id = ?1",
    )
      .bind(JOB)
      .run();
    expect((await job.get(`/api/tech/jobs/${JOB}/compare/before/front`)).status).toBe(404);
  });
});

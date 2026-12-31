// A visit as it happens reaches the client's app (docs/decisions/0255-client-alerts-and-push.md):
// the technician's latest word before they arrive, the wait at the door once checked in, and the step under way, by the
// plan the technician's app works (src/policy/visit-plan.ts). Nothing of where the technician is, nor their phone. NOW
// is Monday 21 September 2026, 12 noon in India. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { appFor, fakeDependencies, markDatabase, request } from "../helpers.ts";
import { IMRAN, SANA, client, technician, visit } from "../booking/client-booking-fixtures.ts";

let app: App;

beforeEach(async () => {
  await markDatabase();
  app = appFor("local", fakeDependencies(), {}, "client");
  await technician(IMRAN, "Imran Qureshi", "IQ");
  await technician(SANA, "Sana Mirza", "SM");
});

/** 12:30 pm in India today, half an hour from NOW. */
const TODAY_AT = "2026-09-21T07:00:00.000Z";

type Live = { stage: string | null; latest_update: unknown; step: unknown; waits_until: string | null };

const nextVisit = async (who: { cookie: string }) =>
  (await (await request(app, "/api/me", { headers: { Cookie: who.cookie } })).json<{ next_visit: Live }>()).next_visit;

const said = (visitId: string, preset: string, minutes: number | null, at: string) =>
  env.DB.prepare(
    `INSERT INTO technician_updates (id, appointment_id, technician_id, preset, minutes, written_at, created_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)`,
  )
    .bind(crypto.randomUUID(), visitId, IMRAN, preset, minutes, at)
    .run();

const landed = (visitId: string, kind: string, at: string) =>
  env.DB.prepare(
    `INSERT INTO job_events (id, appointment_id, event_id, technician_id, kind, body, occurred_at, received_at,
       superseded, updated_at) VALUES (?1, ?2, ?1, ?3, ?4, '{}', ?5, ?5, 0, ?5)`,
  )
    .bind(crypto.randomUUID(), visitId, IMRAN, kind, at)
    .run();

/** A visit today with Imran, booked for 12:30 pm and taking 90 minutes. */
async function today(personId: string, type: string): Promise<string> {
  const id = await visit(personId, type, "scheduled", TODAY_AT, IMRAN);
  await env.DB.prepare("UPDATE appointments SET window_end = ?2 WHERE id = ?1")
    .bind(id, "2026-09-21T08:30:00.000Z")
    .run();
  return id;
}

describe("a visit today", () => {
  it("says the technician's latest word before they arrive, and nothing of where they are", async () => {
    const rohit = await client();
    const id = await today(rohit.id, "service");
    expect(await nextVisit(rohit)).toMatchObject({ stage: "booked", latest_update: null });

    await said(id, "on_the_way", 20, "2026-09-21T06:20:00.000Z");
    expect((await nextVisit(rohit)).latest_update).toEqual({
      kind: "on_the_way",
      minutes: 20,
      at: "2026-09-21T06:20:00.000Z",
    });

    await said(id, "running_late", 15, "2026-09-21T06:25:00.000Z");
    expect((await nextVisit(rohit)).latest_update).toMatchObject({ kind: "running_late", minutes: 15 });

    await said(id, "at_gate", null, "2026-09-21T06:28:00.000Z");
    expect((await nextVisit(rohit)).latest_update).toMatchObject({ kind: "at_the_gate", minutes: null });
  });

  it("forgets a word past its time, and one from a technician the visit was taken from", async () => {
    const rohit = await client();
    const id = await today(rohit.id, "service");
    // Forty minutes ago: on WhatsApp too, an "on the way" helps for thirty.
    await said(id, "on_the_way", 20, "2026-09-21T05:50:00.000Z");
    expect((await nextVisit(rohit)).latest_update).toBeNull();

    await said(id, "running_late", 15, "2026-09-21T06:25:00.000Z");
    await env.DB.prepare("UPDATE appointments SET technician_id = ?2 WHERE id = ?1").bind(id, SANA).run();
    expect((await nextVisit(rohit)).latest_update).toBeNull();
  });

  it.each(["dispatch_moves", "visit_changes"])(
    "forgets a word said before the visit was moved, by %s",
    async (table) => {
      const rohit = await client();
      const id = await today(rohit.id, "service");
      await said(id, "on_the_way", 20, "2026-09-21T06:20:00.000Z");
      expect((await nextVisit(rohit)).latest_update).not.toBeNull();
      const at = "2026-09-21T06:24:00.000Z";
      const start = "2026-09-21T09:00:00.000Z";
      await env.DB.prepare("UPDATE appointments SET window_start = ?2 WHERE id = ?1").bind(id, start).run();
      await (
        table === "dispatch_moves"
          ? env.DB.prepare(
              `INSERT INTO dispatch_moves (id, appointment_id, was_technician_id, now_technician_id, was_start, now_start,
             reason, actor, fsm_write_state, write_state, created_at, updated_at)
           VALUES ('move-1', ?1, ?2, ?2, ?3, ?4, 'client_asked', 'ops', 'written', 'written', ?5, ?5)`,
            ).bind(id, IMRAN, TODAY_AT, start, at)
          : env.DB.prepare(
              `INSERT INTO visit_changes (id, appointment_id, person_id, kind, notice, was_start, now_start, kept_amount,
             created_at) VALUES ('change-1', ?1, ?2, 'moved', 'free', ?3, ?4, 0, ?5)`,
            ).bind(id, rohit.id, TODAY_AT, start, at)
      ).run();
      expect((await nextVisit(rohit)).latest_update).toBeNull();

      await said(id, "running_late", 15, "2026-09-21T06:25:00.000Z");
      expect((await nextVisit(rohit)).latest_update).toMatchObject({ kind: "running_late" });
    },
  );

  it("says how long the technician waits at the door once checked in: from the booked start, as ops set it", async () => {
    const rohit = await client();
    const id = await today(rohit.id, "service");
    await said(id, "on_the_way", 20, "2026-09-21T06:20:00.000Z");
    await landed(id, "check_in", "2026-09-21T06:55:00.000Z");

    // Early, so the wait runs from the booked 12:30 pm: to 12:45 pm.
    expect(await nextVisit(rohit)).toMatchObject({
      stage: "arrived",
      latest_update: null,
      waits_until: "2026-09-21T07:15:00.000Z",
    });
  });

  it("counts a service's steps as the client knows them, the count of what was used left out", async () => {
    const rohit = await client();
    const id = await today(rohit.id, "service");
    await landed(id, "check_in", "2026-09-21T06:55:00.000Z");
    await landed(id, "start", "2026-09-21T07:00:00.000Z");
    expect(await nextVisit(rohit)).toMatchObject({
      stage: "in_progress",
      waits_until: null,
      step: { index: 1, of: 3, name: "before_photos" },
    });

    await landed(id, "before_photos", "2026-09-21T07:05:00.000Z");
    expect((await nextVisit(rohit)).step).toEqual({ index: 2, of: 3, name: "service" });

    await landed(id, "checklist", "2026-09-21T07:40:00.000Z");
    await landed(id, "consumables", "2026-09-21T07:41:00.000Z");
    expect((await nextVisit(rohit)).step).toEqual({ index: 3, of: 3, name: "after_photos" });
  });

  it("counts a first fit's steps in the order the technician's app works them", async () => {
    const lead = await client(true);
    const id = await today(lead.id, "first_fit");
    await landed(id, "check_in", "2026-09-21T06:55:00.000Z");
    await landed(id, "start", "2026-09-21T07:00:00.000Z");
    await landed(id, "before_photos", "2026-09-21T07:05:00.000Z");
    expect((await nextVisit(lead)).step).toEqual({ index: 2, of: 6, name: "hair_profile" });

    await landed(id, "piece", "2026-09-21T07:20:00.000Z");
    expect((await nextVisit(lead)).step).toEqual({ index: 4, of: 6, name: "fitting" });
  });

  it("counts the hair profile among the steps of a service of their own patch", async () => {
    const lead = await client(true);
    const id = await today(lead.id, "service");
    await env.DB.prepare("UPDATE appointments SET tier = 'own_patch' WHERE id = ?1").bind(id).run();
    await landed(id, "check_in", "2026-09-21T06:55:00.000Z");
    await landed(id, "start", "2026-09-21T07:00:00.000Z");
    await landed(id, "before_photos", "2026-09-21T07:05:00.000Z");
    await landed(id, "checklist", "2026-09-21T07:40:00.000Z");
    expect((await nextVisit(lead)).step).toEqual({ index: 3, of: 4, name: "hair_profile" });
  });

  it("is told of on the visit's own page too", async () => {
    const rohit = await client();
    const id = await today(rohit.id, "service");
    await said(id, "on_the_way", 20, "2026-09-21T06:20:00.000Z");
    const detail = await (await request(app, `/api/visits/${id}`, { headers: { Cookie: rohit.cookie } })).json<Live>();
    expect(detail.latest_update).toMatchObject({ kind: "on_the_way" });
  });
});

describe("a fit's sign-off under way", () => {
  it("reaches the client without the technician's why they did not sign, on Home and in the list", async () => {
    const rohit = await client();
    const id = await today(rohit.id, "replacement");
    await landed(id, "check_in", "2026-09-21T06:55:00.000Z");
    await landed(id, "start", "2026-09-21T07:00:00.000Z");
    await env.DB.prepare(
      `INSERT INTO fit_sign_offs (appointment_id, state, declined_reason, asked_at, guarantee_days, updated_at)
       VALUES (?1, 'declined', 'Client in a hurry', ?2, 14, ?2)`,
    )
      .bind(id, "2026-09-21T07:50:00.000Z")
      .run();
    const declined = { state: "declined", declined_reason: null };
    expect(await nextVisit(rohit)).toMatchObject({ stage: "in_progress", sign_off: declined });
    const list = await (
      await request(app, "/api/visits", { headers: { Cookie: rohit.cookie } })
    ).json<{
      upcoming: { id: string; sign_off: unknown }[];
    }>();
    expect(list.upcoming.find((each) => each.id === id)?.sign_off).toMatchObject(declined);
  });

  // A fit runs past its booked window, and the technician asks for the sign-off after it: the client can still sign, as
  // the visit is under way until they do. It was "being closed", with no sign-off, so it could never be signed.
  it("reaches the client when asked after the visit's window, the visit under way until they answer", async () => {
    const rohit = await client();
    const id = await today(rohit.id, "replacement");
    await landed(id, "check_in", "2026-09-21T06:55:00.000Z");
    await landed(id, "start", "2026-09-21T07:00:00.000Z");
    await env.DB.prepare(
      `INSERT INTO fit_sign_offs (appointment_id, state, asked_at, guarantee_days, updated_at)
       VALUES (?1, 'asked', ?2, 14, ?2)`,
    )
      .bind(id, "2026-09-21T08:40:00.000Z")
      .run();
    // 2:15 pm, a quarter of an hour past the window's end.
    const later = appFor("local", fakeDependencies({ now: () => new Date("2026-09-21T08:45:00.000Z") }), {}, "client");
    const home = async () =>
      (await (await request(later, "/api/me", { headers: { Cookie: rohit.cookie } })).json<{ next_visit: Live }>())
        .next_visit;
    expect(await home()).toMatchObject({ stage: "in_progress", sign_off: { state: "asked" } });
    // Signed, or closed by the technician, it is being closed again as its window says.
    await env.DB.prepare("UPDATE fit_sign_offs SET state = 'signed', signed_at = ?2 WHERE appointment_id = ?1")
      .bind(id, "2026-09-21T08:44:00.000Z")
      .run();
    expect(await home()).toMatchObject({ stage: "closing" });
  });

  it("comes first on Home while its sign-off is asked after the window, before a visit booked for later", async () => {
    const rohit = await client();
    const id = await today(rohit.id, "replacement");
    const laterOn = await visit(rohit.id, "service", "scheduled", "2026-10-05T05:30:00.000Z", IMRAN);
    await landed(id, "check_in", "2026-09-21T06:55:00.000Z");
    await landed(id, "start", "2026-09-21T07:00:00.000Z");
    await env.DB.prepare(
      `INSERT INTO fit_sign_offs (appointment_id, state, asked_at, guarantee_days, updated_at)
       VALUES (?1, 'flagged', ?2, 14, ?2)`,
    )
      .bind(id, "2026-09-21T08:40:00.000Z")
      .run();
    const later = appFor("local", fakeDependencies({ now: () => new Date("2026-09-21T08:45:00.000Z") }), {}, "client");
    const home = async () =>
      (
        await (
          await request(later, "/api/me", { headers: { Cookie: rohit.cookie } })
        ).json<{
          next_visit: Live & { id: string };
        }>()
      ).next_visit;
    expect(await home()).toMatchObject({ id, stage: "in_progress", sign_off: { state: "flagged" } });
    await env.DB.prepare("UPDATE fit_sign_offs SET state = 'signed', signed_at = ?2 WHERE appointment_id = ?1")
      .bind(id, "2026-09-21T08:44:00.000Z")
      .run();
    expect(await home()).toMatchObject({ id: laterOn });
  });
});

// What `node scripts/staging/seed-technician-tester.ts --clear` deletes (scripts/lib/technician-tester.ts), run against the
// schema every migration builds, since D1 keeps foreign keys and a row left pointing at one deleted stops the
// whole clear. NOW is Monday 21 September 2026, 12 noon in India. Nothing here is a real person or number.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { clearTester } from "../../../scripts/lib/technician-tester.ts";
import { reportProblem } from "../../../src/domain/care/app-reports.ts";
import { deliveriesTo, receiveDelivery, sendDelivery } from "../../../src/domain/inventory/kit-deliveries.ts";
import { addTools, loseTool, moveTool } from "../../../src/domain/inventory/tool-changes.ts";
import { allTools, toolsWith } from "../../../src/domain/inventory/tools.ts";
import { aPayment, aPerson, aTechnician } from "../fixtures/index.ts";
import { markDatabase, NOW } from "../basics.ts";

const TECHNICIAN = "44444444-4444-4444-8444-444444444444";
const OTHER = "55555555-5555-4555-8555-555555555555";
const CLIENT = "11111111-1111-4111-8111-111111111111";
const JOB = "22222222-2222-4222-8222-222222222222";

beforeEach(async () => {
  await markDatabase();
  const at = NOW.toISOString();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO technicians (id, fsm_id, name, initials, active, zone, mobile_e164, updated_at, hand_written)
       VALUES (?1, 'tech-tester-1a2b3c4d', 'Test Technician', 'TT', 1, 'Gurgaon', '+919810000008', ?2, 1)`,
    ).bind(TECHNICIAN, at),
    env.DB.prepare(
      "INSERT INTO people (id, created_at, mobile_e164, name, contactable) VALUES (?1, ?2, '+919810000009', 'Staging test', 1)",
    ).bind(CLIENT, at),
    env.DB.prepare(
      `INSERT INTO appointments (id, fsm_id, person_id, type, status, fsm_status, window_start, window_end,
         technician_id, fsm_modified_at, synced_at)
       VALUES (?1, 'tech-tester-1a2b3c4d-job', ?2, 'service', 'terminated', 'Terminated', '2026-09-19T04:30:00.000Z',
         '2026-09-19T06:00:00.000Z', ?3, ?4, ?4)`,
    ).bind(JOB, CLIENT, TECHNICIAN, at),
  ]);
});

async function clear() {
  await env.DB.batch(clearTester([TECHNICIAN], [CLIENT]).map((statement) => env.DB.prepare(statement)));
}

const left = async (table: string) =>
  (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())?.n;

describe("clearing the technician tester", () => {
  it("clears the technician, their jobs and the invented client", async () => {
    await clear();
    expect([await left("technicians"), await left("appointments"), await left("people")]).toEqual([0, 0, 0]);
  });

  it("clears the invented client's calls, and what was said of them", async () => {
    const at = NOW.toISOString();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO calls (id, person_id, flow_id, flow_step, flow_version, state, tries, tries_most, due_at, result, seconds,
           created_at) VALUES ('c-1', ?1, 'waitlist', 'first', 1, 'ended', 1, 1, ?2, 'done', 40, ?2)`,
      ).bind(CLIENT, at),
      env.DB.prepare(
        "INSERT INTO call_reviews (id, call_id, person_id, what, said, by, at) VALUES ('r-1', 'c-1', ?1, 'note', 'Good.', 'neha', ?2)",
      ).bind(CLIENT, at),
    ]);
    await clear();
    expect([await left("call_reviews"), await left("calls"), await left("people")]).toEqual([0, 0, 0]);
  });

  it("clears a report the invented client filed about their job, and the Care chat it opened", async () => {
    const report = {
      personId: CLIENT,
      mobileE164: "+919810000009",
      category: "visit" as const,
      visitId: JOB,
      text: "The technician came late.",
      at: NOW,
      guaranteeDays: 14,
    };
    expect(await reportProblem(env.DB, report)).not.toBeNull();
    expect([await left("client_reports"), await left("conversations")]).toEqual([1, 1]);
    await clear();
    expect([
      await left("client_reports"),
      await left("conversations"),
      await left("chat_messages"),
      await left("care_owners"),
      await left("people"),
    ]).toEqual([0, 0, 0, 0, 0]);
  });

  it("clears the invented client's alerts in their app, written beside their job's messages", async () => {
    await env.DB.prepare(
      `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
       VALUES ('m-arrival', ?2, ?3, 'arrival_notice', 'appointment', ?1, 'queued', ?2)`,
    )
      .bind(JOB, NOW.toISOString(), CLIENT)
      .run();
    expect(await left("client_app_alerts")).toBe(1);
    await clear();
    expect([await left("client_app_alerts"), await left("people")]).toEqual([0, 0]);
  });

  it("clears a refund we owe for their job", async () => {
    await aPayment({ id: "payment-1", person_id: (await aPerson()).id ?? "" });
    await env.DB.prepare(
      `INSERT INTO refunds_owed (id, kind, payment_id, appointment_id, what, amount, created_at)
       VALUES ('nf-1', 'not_fitted', 'payment-1', ?1, 'for visit', 100, ?2)`,
    )
      .bind(JOB, NOW.toISOString())
      .run();

    await clear();

    expect([await left("refunds_owed"), await left("appointments")]).toEqual([0, 0]);
  });

  // A job the tester closed as a no-show, which ops charged and the invented client disputed
  // (docs/decisions/0096-a-no-shows-charge-and-its-dispute.md).
  it("clears a no-show the client disputed", async () => {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO checkins (id, appointment_id, technician_id, at, lat, lng, radius_m, passed, created_at)
         VALUES ('checkin-1', ?1, ?2, '2026-09-19T04:31:00.000Z', 28.4, 77.0, 200, 1, '2026-09-19T04:31:00.000Z')`,
      ).bind(JOB, TECHNICIAN),
      env.DB.prepare(
        `INSERT INTO no_show_cases (id, checkin_id, appointment_id, wait_started_at, wait_ends_at, closed_at, decision,
           charge, kept_amount, refund_amount, created_at)
         VALUES ('case-1', 'checkin-1', ?1, '2026-09-19T04:31:00.000Z', '2026-09-19T04:46:00.000Z',
           '2026-09-19T04:47:00.000Z', 'charged', 'visit', 200000, 0, '2026-09-19T04:47:00.000Z')`,
      ).bind(JOB),
      env.DB.prepare(
        `INSERT INTO no_show_disputes (id, case_id, person_id, reason, created_at)
         VALUES ('dispute-1', 'case-1', ?1, 'I was home', ?2)`,
      ).bind(CLIENT, NOW.toISOString()),
    ]);

    await clear();

    expect([await left("no_show_disputes"), await left("no_show_cases"), await left("people")]).toEqual([0, 0, 0]);
  });

  it("clears what they asked for and were sent, a tool going back where it came from", async () => {
    const at = NOW.toISOString();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO consumables (code, name, unit, unit_cost, created_at, updated_at, tool)
         VALUES ('clipper', 'Clipper', 'piece', 450000, ?1, ?1, 1)`,
      ).bind(at),
      env.DB.prepare(
        "INSERT INTO kit_requests (id, technician_id, items, requested_at) VALUES ('request-1', ?1, '[]', ?2)",
      ).bind(TECHNICIAN, at),
    ]);
    await aTechnician({ id: OTHER, name: "Other Technician", initials: "OT" });
    const written = { actor: { kind: "staff", id: "ops@maneman.in" }, requestId: "r-1", now: NOW } as const;
    const bought = { code: "clipper", quantity: 5, cost: 450_000, boughtOn: "2026-09-01" };
    expect(await addTools(env.DB, bought, written)).toEqual({ ok: true });
    const receiveFirst = async (kit: string) => {
      const [first] = await deliveriesTo(env.DB, kit);
      await receiveDelivery(env.DB, { kit, id: first?.id ?? "", notReceived: [] }, written);
    };
    for (const kind of ["kit", "items"] as const) {
      const sent = await sendDelivery(
        env.DB,
        {
          id: crypto.randomUUID(),
          technicianId: TECHNICIAN,
          kind,
          templateId: null,
          requestId: null,
          from: "central",
          lines: [{ code: "clipper", quantity: kind === "kit" ? 4 : 1 }],
        },
        written,
      );
      expect(sent).toMatchObject({ ok: true });
      // The kit is received, and the items are still on their way.
      if (kind === "kit") await receiveFirst(TECHNICIAN);
    }
    const [lost, ...passedOn] = (await toolsWith(env.DB, TECHNICIAN)).slice(0, 3);
    await loseTool(env.DB, lost?.id ?? "", { as: "lost", note: "Left in an auto" }, written);
    // Two are sent on to someone else, who receives the first.
    for (const tool of passedOn) {
      const sent = await moveTool(env.DB, tool.id, { to: OTHER, deliveryId: crypto.randomUUID() }, written);
      expect(sent).toMatchObject({ ok: true });
      if (tool === passedOn[0]) await receiveFirst(OTHER);
    }
    expect((await allTools(env.DB)).map(({ status, place }) => [status, place?.name]).sort()).toEqual([
      ["in_use", "Other Technician"],
      ["in_use", "Test Technician"],
      ["lost", "Test Technician"],
      ["on_its_way", "Other Technician"],
      ["on_its_way", "Test Technician"],
    ]);

    await clear();

    for (const table of ["kit_requests", "kit_deliveries", "stock_transfers"]) expect(await left(table), table).toBe(0);
    expect(await env.DB.prepare("SELECT id FROM technicians").all()).toMatchObject({ results: [{ id: OTHER }] });
    expect((await allTools(env.DB)).map(({ status, place }) => [status, place?.id])).toEqual(
      Array.from({ length: 5 }, () => ["spare", "central"]),
    );
    const { results: held } = await env.DB.prepare(
      "SELECT place, quantity FROM stock_balances WHERE quantity <> 0",
    ).all();
    expect(held).toEqual([{ place: "central", quantity: 5 }]);
  });

  it("leaves a tool they sent on where it has since gone", async () => {
    await env.DB.prepare(
      `INSERT INTO consumables (code, name, unit, unit_cost, created_at, updated_at, tool)
       VALUES ('clipper', 'Clipper', 'piece', 450000, ?1, ?1, 1)`,
    )
      .bind(NOW.toISOString())
      .run();
    await aTechnician({ id: OTHER, name: "Other Technician", initials: "OT" });
    const written = { actor: { kind: "staff", id: "ops@maneman.in" }, requestId: "r-1", now: NOW } as const;
    await addTools(env.DB, { code: "clipper", quantity: 1, cost: 450_000, boughtOn: "2026-09-01" }, written);
    const [tool] = await allTools(env.DB);
    for (const to of [TECHNICIAN, OTHER]) {
      await moveTool(env.DB, tool?.id ?? "", { to, deliveryId: crypto.randomUUID() }, written);
      const [sent] = await deliveriesTo(env.DB, to);
      await receiveDelivery(env.DB, { kit: to, id: sent?.id ?? "", notReceived: [] }, written);
    }
    await loseTool(env.DB, tool?.id ?? "", { as: "retired", note: "Motor gone" }, written);

    await clear();

    expect(await allTools(env.DB)).toMatchObject([{ status: "retired", place: { id: OTHER } }]);
  });

  // A hair profile is never deleted (docs/decisions/0106-a-clients-hair-profile.md), so what it points at stays.
  it("leaves a job a profile was taken at, its client and the technician, them inactive, and clears the rest", async () => {
    const at = NOW.toISOString();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO hair_profiles (id, person_id, appointment_id, event_id, technician_id, created_at, colour)
         VALUES ('profile-1', ?1, ?2, 'event-1', ?3, ?4, '1B')`,
      ).bind(CLIENT, JOB, TECHNICIAN, at),
      env.DB.prepare(
        `INSERT INTO sessions (id, subject_kind, subject_id, created_at, last_seen_at, expires_at)
         VALUES ('session-1', 'technician', ?1, ?2, ?2, '2026-10-21T06:30:00.000Z')`,
      ).bind(TECHNICIAN, at),
    ]);

    await clear();

    expect([await left("hair_profiles"), await left("appointments"), await left("people")]).toEqual([1, 1, 1]);
    expect(await env.DB.prepare("SELECT active FROM technicians").first()).toEqual({ active: 0 });
    expect(await left("sessions")).toBe(0);
  });
});

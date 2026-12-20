// A person's Timeline on the ops surface (src/routes/ops/client-timeline.ts): every kind of line, in order, with whose it
// was. NOW is Monday 21 September 2026, 12 noon in India. Every name, number and word is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { contactStatements } from "../../../src/domain/leads/lead-contacts.ts";
import { lostStatements } from "../../../src/domain/leads/lead-stages.ts";
import type { App } from "../../../src/http/context.ts";
import { aChat, aChatMessage, aConsent, aLead, aPayment, aRefund, aTechnician, aVisit } from "../fixtures/index.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { MOBILE, OTHER, person, PERSON, UNKNOWN } from "./ops-clients-fixtures.ts";

let ops: App;

interface Line {
  readonly kind: string;
  readonly at: string;
  readonly by: { readonly side: string; readonly name: string | null };
  readonly [field: string]: unknown;
}

const NEHA = "neha@maneman.in";
const timeline = async (id = PERSON): Promise<Line[]> =>
  (await (await request(ops, `/api/clients/${id}/timeline`)).json<{ lines: Line[] }>()).lines;
const of = async (kind: string) => (await timeline()).filter((line) => line.kind === kind);
const run = (sql: string, ...values: (string | number | null)[]) =>
  env.DB.prepare(sql)
    .bind(...values)
    .run();

const aNote = (body: string, at: string, takenOffAt: string | null = null) =>
  run(
    "INSERT INTO staff_notes (id, person_id, body, written_by, written_at, taken_off_at, taken_off_by) VALUES (?1, ?2, ?3, ?4, ?5, ?6, iif(?6 IS NULL, NULL, ?4))",
    ...[crypto.randomUUID(), PERSON, body, NEHA, at, takenOffAt],
  );

const aTryOn = (id: string, provedAt: string | null, state = "ready") =>
  run(
    `INSERT INTO tryon_jobs (id, created_at, upload_key, state, stage, photo_consent_version, photo_consent_at, ip_hash,
       request_id, person_id, number_proved_at)
     VALUES (?1, '2026-08-30T15:42:00.000Z', ?1, ?3, 'crown', 'photo-v2', '2026-08-30T15:42:00.000Z', 'h', 'r', ?2, ?4)`,
    ...[id, PERSON, state, provedAt],
  );

const aContact = (at: string, followUpAt: Date | null) =>
  env.DB.batch(
    contactStatements(env.DB, {
      ...{ personId: PERSON, way: "call", outcome: "spoke", note: "Wants a weekend.", followUpAt },
      ...{ actor: { kind: "staff", id: NEHA }, requestId: crypto.randomUUID(), now: new Date(at) },
    }),
  );

beforeEach(async () => {
  captureLogs();
  ops = appFor("local", fakeDependencies(), {}, "ops");
  await markDatabase();
  await person(PERSON, "Rohit Malhotra", MOBILE);
});

describe("GET /api/clients/{id}/timeline", () => {
  it("puts a contact, a visit, a payment and a note in one list, newest first", async () => {
    await aContact("2026-09-01T05:00:00.000Z", null);
    await aVisit({
      ...{ person_id: PERSON, type: "consultation", status: "scheduled", first_seen_at: "2026-09-02T05:00:00.000Z" },
      ...{ window_start: "2026-09-25T05:00:00.000Z", window_end: "2026-09-25T06:00:00.000Z" },
    });
    await aPayment({
      person_id: PERSON,
      status: "captured",
      captured_at: null,
      created_at: "2026-09-03T05:00:00.000Z",
    });
    await aNote("Prefers mornings.", "2026-09-04T05:00:00.000Z");

    expect((await timeline()).map(({ kind, at }) => [kind, at.slice(0, 10)])).toEqual([
      ["note", "2026-09-04"],
      ["payment", "2026-09-03"],
      ["visit", "2026-09-02"],
      ["contact", "2026-09-01"],
    ]);
  });

  it("answers an empty list for someone with nothing yet, and 404 for nobody of ours and for someone erased", async () => {
    expect(await timeline()).toEqual([]);
    expect((await request(ops, `/api/clients/${UNKNOWN}/timeline`)).status).toBe(404);
    await run("UPDATE people SET erased_at = ?2 WHERE id = ?1", PERSON, NOW.toISOString());
    expect((await request(ops, `/api/clients/${PERSON}/timeline`)).status).toBe(404);
  });

  it("keeps every follow-up set, with when each was for, once a later one has taken its place", async () => {
    await aContact("2026-09-01T05:00:00.000Z", new Date("2026-09-03T05:30:00.000Z"));
    await aContact("2026-09-03T06:00:00.000Z", new Date("2026-09-08T05:30:00.000Z"));
    expect(await of("follow_up")).toEqual([
      expect.objectContaining({ due: "2026-09-08T05:30:00.000Z", by: { side: "staff", name: NEHA } }),
      expect.objectContaining({ due: "2026-09-03T05:30:00.000Z", by: { side: "staff", name: NEHA } }),
    ]);
    expect(await of("contact")).toHaveLength(2);
  });

  it("says how they reached us, and when they were marked lost and reopened", async () => {
    await aLead(PERSON, { source: "phone", created_at: "2026-09-01T05:00:00.000Z" });
    const mark = (lost: Parameters<typeof lostStatements>[1]["lost"], at: string) =>
      env.DB.batch(
        lostStatements(env.DB, {
          ...{ personId: PERSON, lost, now: new Date(at), actor: { kind: "staff", id: NEHA } },
          requestId: crypto.randomUUID(),
        }),
      );
    await mark(
      { reason: "price", objection: "Costs too much.", tryOn: null, noContact: false },
      "2026-09-02T05:00:00.000Z",
    );
    await mark(null, "2026-09-03T05:00:00.000Z");
    await mark(
      { reason: "price", objection: "Still too much.", tryOn: null, noContact: false },
      "2026-09-04T05:00:00.000Z",
    );
    expect(await of("stage")).toEqual([
      // The loss that stands alone keeps their words.
      expect.objectContaining({ event: "lost", reason: "The price", text: "Still too much." }),
      expect.objectContaining({ event: "reopened", by: { side: "staff", name: NEHA } }),
      expect.objectContaining({ event: "lost", reason: "The price", text: null }),
      expect.objectContaining({ event: "reached_us", source: "phone", by: { side: "client", name: null } }),
    ]);
  });

  it("gives a chat one line a day in India, with how many messages and the last of them", async () => {
    const chat = await aChat({ person_id: PERSON, mobile_e164: MOBILE });
    const said = (sent_at: string, direction: string, author: string, text: string) =>
      aChatMessage({ conversation_id: chat.id ?? "", sent_at, direction, author, text });
    await said("2026-09-10T05:00:00.000Z", "in", "client", "Are you open on Sunday?");
    await said("2026-09-10T05:10:00.000Z", "out", NEHA, "Yes, from 9 am.");
    await said("2026-09-10T05:11:00.000Z", "out", "system", "An automatic message.");
    // 12:30 am in India, so the day after.
    await said("2026-09-10T19:00:00.000Z", "in", "client", "Book me in.");
    await said("2026-09-10T19:05:00.000Z", "note", NEHA, "Wants the same technician.");
    expect(await of("chat")).toEqual([
      expect.objectContaining({ messages: 1, text: "Book me in.", by: { side: "client", name: null } }),
      expect.objectContaining({ messages: 2, text: "Yes, from 9 am.", by: { side: "staff", name: NEHA } }),
    ]);
    expect(await of("note")).toEqual([expect.objectContaining({ in_chat: true, text: "Wants the same technician." })]);
  });

  it("says when a visit was booked and for when, moved, and done, and that it first fitted them", async () => {
    const imran = await aTechnician({ name: "Imran Qureshi" });
    const visit = await aVisit({
      ...{ person_id: PERSON, type: "first_fit", status: "completed", technician_id: imran.id ?? null },
      ...{ first_seen_at: "2026-09-01T05:00:00.000Z", window_start: "2026-09-09T05:00:00.000Z" },
      window_end: "2026-09-09T07:00:00.000Z",
    });
    await run(
      `INSERT INTO visit_changes (id, appointment_id, person_id, kind, notice, was_start, now_start, created_at)
       VALUES ('c1', ?1, ?2, 'moved', 'free', '2026-09-07T05:00:00.000Z', '2026-09-09T05:00:00.000Z',
         '2026-09-02T05:00:00.000Z')`,
      ...[visit.id ?? "", PERSON],
    );
    await run(
      `INSERT INTO visit_outcomes (id, appointment_id, outcome, ended_at, updated_at)
       VALUES ('o1', ?1, 'done', '2026-09-09T06:40:00.000Z', '2026-09-09T06:40:00.000Z')`,
      visit.id ?? "",
    );
    const lines = await timeline();
    expect(lines.map(({ kind, event, at, by }) => [kind, event, at, by.name])).toEqual([
      ["visit", "done", "2026-09-09T06:40:00.000Z", "Imran Qureshi"],
      ["stage", "fitted", "2026-09-09T06:40:00.000Z", "Imran Qureshi"],
      ["visit", "moved", "2026-09-02T05:00:00.000Z", null],
      ["visit", "booked", "2026-09-01T05:00:00.000Z", null],
    ]);
    expect(lines.at(-1)).toMatchObject({ start: "2026-09-07T05:00:00.000Z" });
    expect(lines.at(-2)).toMatchObject({ start: "2026-09-09T05:00:00.000Z", was_start: "2026-09-07T05:00:00.000Z" });
  });

  it("says a payment taken and what was given back, and leaves out one that failed", async () => {
    const paid = await aPayment({
      ...{ person_id: PERSON, status: "partially_refunded", amount: 236000, method: "upi", captured_at: null },
      created_at: "2026-09-03T05:00:00.000Z",
    });
    await aRefund({ payment_id: paid.id ?? "", amount: 50000, created_at: "2026-09-05T05:00:00.000Z" });
    await aPayment({ person_id: PERSON, status: "failed" });
    expect((await of("payment")).map(({ event, amount }) => [event, amount])).toEqual([
      ["refunded", 50000],
      ["paid", 236000],
    ]);
  });

  it("shows the tasks about them, opened and closed, through whichever record each names, and nobody else's", async () => {
    await person(OTHER, "Kunal Shah", "+919810000002");
    const visit = await aVisit({ person_id: PERSON, first_seen_at: "2026-08-01T05:00:00.000Z" });
    const span = (id: string, group: string, subject: string, opened: string, closed: string | null) =>
      run(
        "INSERT INTO task_spans (id, task_group, subject_id, episode, opened_at, closed_at) VALUES (?1, ?2, ?3, '', ?4, ?5)",
        ...[id, group, subject, opened, closed],
      );
    await run(
      `INSERT INTO staff_tasks (id, department, what, person_id, due_at, created_by, created_at)
       VALUES ('written', 'customer_care', 'Call about the lifted edge', ?1, ?2, ?3, ?2)`,
      ...[PERSON, NOW.toISOString(), NEHA],
    );
    await span("s1", "address_to_confirm", visit.id ?? "", "2026-09-01T05:00:00.000Z", "2026-09-02T05:00:00.000Z");
    await span("s2", "staff_task_customer_care", "written", "2026-09-03T05:00:00.000Z", null);
    await span("s3", "lead_follow_up", OTHER, "2026-09-04T05:00:00.000Z", null);
    expect((await of("task")).map(({ event, group, text }) => [event, group, text])).toEqual([
      ["opened", "staff_task_customer_care", "Call about the lifted edge"],
      ["closed", "address_to_confirm", null],
      ["opened", "address_to_confirm", null],
    ]);
  });

  it("shows a try-on made with their proved number, and none without or that failed", async () => {
    await aTryOn("proved", "2026-08-30T15:50:00.000Z");
    await aTryOn("not-proved", null);
    await aTryOn("failed", "2026-08-30T15:50:00.000Z", "failed");
    expect(await of("try_on")).toEqual([expect.objectContaining({ id: "proved", stage: "crown", colour: null })]);
  });

  it("shows each consent given and taken back, and only the notes still on", async () => {
    await aConsent(PERSON, { purpose: "photos_marketing", granted: 1, created_at: "2026-09-01T05:00:00.000Z" });
    await aConsent(PERSON, { purpose: "photos_marketing", granted: 0, created_at: "2026-09-02T05:00:00.000Z" });
    await aNote("Old.", "2026-09-01T05:00:00.000Z", "2026-09-02T05:00:00.000Z");
    expect((await of("consent")).map(({ granted }) => granted)).toEqual([false, true]);
    expect(await of("note")).toEqual([]);
  });

  it("follows a custom order from placed to given back", async () => {
    await run(
      `INSERT INTO suppliers (id, name, country, currency, payment_terms_days, warranty_days, created_at, updated_at)
       VALUES ('sup', 'A supplier', 'CN', 'USD', 30, 90, ?1, ?1)`,
      NOW.toISOString(),
    );
    await run(
      `INSERT INTO services (kind, tier, name, minutes, sort, updated_by, updated_at)
       VALUES ('first_fit', 'essential', 'Mane Man Essential', 180, 1, ?1, ?2)`,
      ...[NEHA, NOW.toISOString()],
    );
    await run(
      `INSERT INTO custom_orders (id, number, person_id, product, base_width_in, base_length_in, colour, grey_percent,
         density_percent, supplier_id, supplier_price, amount, state, raised_by, raised_at, updated_at, paid_at, refunded_at)
       VALUES ('ord', 7, ?1, 'essential', 8, 10, 'natural black', 0, 100, 'sup', 100, 200, 'cancelled', ?2,
         '2026-09-01T05:00:00.000Z', ?3, '2026-09-02T05:00:00.000Z', '2026-09-03T05:00:00.000Z')`,
      ...[PERSON, NEHA, NOW.toISOString()],
    );
    expect((await of("order")).map(({ event, by }) => [event, by.side])).toEqual([
      ["refunded", "nobody"],
      ["paid", "client"],
      ["placed", "staff"],
    ]);
    // By the name it is sold under, not its code.
    expect((await of("order"))[0]).toMatchObject({ product: "Mane Man Essential", width_in: 8, length_in: 10 });
  });
});

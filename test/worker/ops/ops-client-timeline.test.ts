// A person's Timeline on the ops surface (src/routes/ops/client-timeline.ts): every kind of line, in order, with whose it
// was. NOW is Monday 21 September 2026, 12 noon in India. Every name, number and word is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { removeLinkTag, tagToLink } from "../../../src/domain/attribution/link-tag.ts";
import { contactStatements } from "../../../src/domain/leads/lead-contacts.ts";
import { lostStatements } from "../../../src/domain/leads/lead-stages.ts";
import type { App } from "../../../src/http/context.ts";
import {
  aChat,
  aChatMessage,
  aConsent,
  aLead,
  aPayment,
  aPaymentLink,
  aRefund,
  aTechnician,
  aVisit,
} from "../fixtures/index.ts";
import { writeRow, type RowOf } from "../fixtures/rows.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { copyMessage } from "../../../src/domain/messages/own-messages.ts";
import { added, ASHA } from "../messages/own-message-fixtures.ts";
import { MOBILE, OTHER, person, PERSON, UNKNOWN } from "./ops-clients-fixtures.ts";
import { enforce, holdRole, listStaff, opsAs, person as staffPerson } from "./staff-fixtures.ts";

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

const aTryOn = (id: string, provedAt: string | null, state = "ready", resultKey: string | null = `results/${id}`) =>
  run(
    `INSERT INTO tryon_jobs (id, created_at, upload_key, state, stage, photo_consent_version, photo_consent_at, ip_hash,
       request_id, person_id, number_proved_at, result_key)
     VALUES (?1, '2026-08-30T15:42:00.000Z', ?1, ?3, 'crown', 'photo-v2', '2026-08-30T15:42:00.000Z', 'h', 'r', ?2, ?4, ?5)`,
    ...[id, PERSON, state, provedAt, resultKey],
  );

const span = (id: string, group: string, subject: string, opened: string, closed: string | null) =>
  run(
    "INSERT INTO task_spans (id, task_group, subject_id, episode, opened_at, closed_at) VALUES (?1, ?2, ?3, '', ?4, ?5)",
    ...[id, group, subject, opened, closed],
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

  it("tells what each of the assistant's calls came to, and what was said only on a route of its own", async () => {
    const asks = [
      { key: "demo", name: "Wants a demo", type: "yes_no" },
      { key: "day", name: "Day that suits", type: "day" },
      { key: "about", name: "Asked about", type: "one_of", options: ["Price", "Care"] },
    ];
    const steps = [
      { id: "hello", kind: "message" },
      { id: "first", kind: "call", asks },
      { id: "second", kind: "call", asks: [] },
    ];
    await run(
      `INSERT INTO flows (id, name, position, is_on, locked, step_locks) VALUES ('f-1', 'New lead', 90, 0, 0, '{}')`,
    );
    await writeRow("flow_versions", { flow_id: "f-1", version: 1, definition: JSON.stringify({ steps }) }, {});
    const said = [
      { who: "assistant", said: "Hello, am I speaking to Rohit?" },
      { who: "person", said: "Yes." },
    ];
    const aCall = (id: string, change: Partial<RowOf<"calls">>) =>
      writeRow(
        "calls",
        {
          ...{ id, person_id: PERSON, flow_id: "f-1", flow_step: "first", flow_version: 1, provider: "ours" },
          ...{ state: "ended", tries: 2, tries_most: 3, result: "done", seconds: 108 },
          ...{ placed_at: "2026-09-02T04:42:00.000Z", due_at: "2026-09-02T04:42:00.000Z" },
          ...{ created_at: "2026-09-02T04:42:00.000Z", ended_at: "2026-09-02T04:44:00.000Z", ...change },
        },
        {},
      );
    const words = { note: "Wants a demo.", answers: '{"demo":true,"day":"2026-09-26"}' };
    await aCall("call-1", { ...words, transcript: JSON.stringify(said) });
    // Due again: what the last try came to. One not placed yet has come to nothing, and says nothing.
    const tried = { state: "due", result: "no_answer", seconds: 0, tries: 1 };
    await aCall("call-2", { ...tried, flow_step: "second", placed_at: "2026-09-03T04:42:00.000Z" });
    await aCall("call-3", { state: "due", result: null, ended_at: null, placed_at: null, tries: 0 });
    // Placed, and no word of it since.
    const noWord = { state: "placing", result: null, seconds: null, ended_at: null };
    await aCall("call-4", { ...noWord, placed_at: "2026-09-04T04:42:00.000Z" });

    const flow = { by: { side: "nobody", name: null }, kind: "call", flow: "New lead", tries_most: 3 };
    const nothingFound = asks.map(({ name, type }) => ({ name, type, answer: null }));
    expect(await of("call")).toEqual([
      {
        ...{ ...flow, id: "call-4", at: "2026-09-04T04:42:00.000Z", nth: 1, result: "not_confirmed" },
        ...{ text: null, seconds: 0, tries: 2, found: nothingFound },
      },
      {
        ...{ ...flow, id: "call-2", at: "2026-09-03T04:42:00.000Z", nth: 2, result: "no_answer" },
        ...{ text: null, seconds: 0, tries: 1, found: [] },
      },
      {
        ...{ ...flow, id: "call-1", at: "2026-09-02T04:42:00.000Z", nth: 1, result: "done" },
        ...{ text: "Wants a demo.", seconds: 108, tries: 2 },
        found: [
          { name: "Wants a demo", type: "yes_no", answer: true },
          { name: "Day that suits", type: "day", answer: "2026-09-26" },
          { name: "Asked about", type: "one_of", answer: null },
        ],
      },
    ]);
    expect(JSON.stringify(await timeline())).not.toContain("speaking to Rohit");

    // Its next try under way, the line still tells of the last; with no word of that one, of none but it.
    const tryAgain = (at: string) =>
      run(`UPDATE calls SET state = 'placing', tries = 2, note = 'Rang out', placed_at = '${at}' WHERE id = 'call-2'`);
    const secondOf = async () => (await of("call")).find((line) => "id" in line && line.id === "call-2");
    await tryAgain(new Date().toISOString());
    expect(await secondOf()).toMatchObject({ at: "2026-09-02T04:44:00.000Z", result: "no_answer", tries: 1 });
    await tryAgain("2026-09-05T04:42:00.000Z");
    const lost = { at: "2026-09-05T04:42:00.000Z", result: "not_confirmed", tries: 2, text: null, seconds: 0 };
    expect(await secondOf()).toMatchObject(lost);

    const read = (call: string, who = PERSON) => request(ops, `/api/clients/${who}/calls/${call}/transcript`);
    expect(await (await read("call-1")).json()).toEqual({ turns: said, voice: null });
    expect(await (await read("call-2")).json()).toEqual({ turns: [], voice: null });
    await person(OTHER, "Vikram Sethi", "+919810000002");
    expect((await read("call-1", OTHER)).status).toBe(404);
    expect((await read("call-9")).status).toBe(404);
  });

  it("tells each message a flow sent, once it has gone, by the flow's name and in its words", async () => {
    await run(
      `INSERT INTO flows (id, name, position, is_on, locked, step_locks) VALUES ('f-1', 'New lead', 90, 0, 0, '{}')`,
    );
    const own = await added();
    const steps = [{ id: "m-5", kind: "message", template: own }];
    await writeRow("flow_versions", { flow_id: "f-1", version: 1, definition: JSON.stringify({ steps }) }, {});
    await run(
      `INSERT INTO flow_runs (id, flow_id, version, person_id, subject_kind, subject_id, event, counted_from, moment_at, started_at)
       VALUES ('r-1', 'f-1', 1, ?1, 'person', ?1, 'came', ?2, ?2, ?2)`,
      ...[PERSON, "2026-09-02T04:00:00.000Z"],
    );
    const aMessage = (id: string, change: Partial<RowOf<"outbound_messages">>) =>
      writeRow(
        "outbound_messages",
        {
          ...{ id, person_id: PERSON, kind: "fit_nudge", subject_kind: "person", subject_id: PERSON, state: "sent" },
          ...{ created_at: "2026-09-02T04:05:00.000Z", sent_at: "2026-09-02T04:06:00.000Z", text: "Pick a day." },
          ...{ flow_run_id: "r-1", flow_step: id, ...change },
        },
        {},
      );
    await aMessage("m-1", {});
    // One waiting or refused has not reached them, and one no flow sent is in their chat alone.
    await aMessage("m-2", { state: "queued", sent_at: null, text: null });
    await aMessage("m-3", { state: "failed" });
    await aMessage("m-4", { flow_run_id: null, flow_step: null });
    // One ops wrote goes by the name they gave it.
    await aMessage("m-5", { kind: "flow_message", sent_at: "2026-09-02T04:07:00.000Z" });

    expect(await of("message")).toEqual([
      {
        ...{ id: "m-5", at: "2026-09-02T04:07:00.000Z", by: { side: "nobody", name: null }, kind: "message" },
        ...{ message: "flow_message", called: "Pick another day", flow: "New lead", text: "Pick a day." },
      },
      {
        ...{ id: "m-1", at: "2026-09-02T04:06:00.000Z", by: { side: "nobody", name: null }, kind: "message" },
        ...{ message: "fit_nudge", called: null, flow: "New lead", text: "Pick a day." },
      },
    ]);
  });

  it("tells a copied message by the copy's name, though it goes under the first's at WhatsApp", async () => {
    const first = await added();
    const named = async (from: string, name: string) => {
      const copied = await copyMessage(env.DB, { from, name }, ASHA);
      if (copied.outcome !== "copied") throw new Error(copied.outcome);
      return copied.id;
    };
    const steps = [
      { id: "one", kind: "message", template: await named(first, "Pick a new time") },
      { id: "two", kind: "message", template: await named("fit_nudge_v1", "Our own nudge") },
    ];
    await run("UPDATE message_wordings SET name = 'first_w1' WHERE message = ?1", first);
    await run(
      `INSERT INTO flows (id, name, position, is_on, locked, step_locks) VALUES ('f-1', 'New lead', 90, 0, 0, '{}')`,
    );
    await writeRow("flow_versions", { flow_id: "f-1", version: 1, definition: JSON.stringify({ steps }) }, {});
    await run(
      `INSERT INTO flow_runs (id, flow_id, version, person_id, subject_kind, subject_id, event, counted_from, moment_at, started_at)
       VALUES ('r-1', 'f-1', 1, ?1, 'person', ?1, 'came', ?2, ?2, ?2)`,
      ...[PERSON, "2026-09-02T04:00:00.000Z"],
    );
    for (const { id } of steps)
      await writeRow(
        "outbound_messages",
        {
          ...{ id, person_id: PERSON, kind: id === "one" ? "flow_message" : "fit_nudge", state: "sent" },
          ...{ subject_kind: "person", subject_id: PERSON, created_at: "2026-09-02T04:05:00.000Z" },
          ...{ sent_at: "2026-09-02T04:06:00.000Z", flow_run_id: "r-1", flow_step: id, template_version: "first_w1" },
        },
        {},
      );
    const called = (await of("message")).map((line) => (line as { called?: string }).called);
    expect(called.toSorted()).toEqual(["Our own nudge", "Pick a new time"]);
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

  it("says which campaign link they were tagged to, and that the tag was taken off, by whom", async () => {
    const at = "2026-09-01T05:00:00.000Z";
    const link = { id: crypto.randomUUID(), name: "Green Park stall" };
    await writeRow(
      "campaign_links",
      {},
      {
        ...{ ...link, kind: "offer", slug: "green-park", code: "GREEN", created_by: NEHA, created_at: at },
        ...{ utm_source: "stall", utm_medium: "offline", utm_campaign: "green_park" },
      },
    );
    const change = (now: string) => ({
      ...{ personId: PERSON, linkId: link.id, reach: null, requestId: crypto.randomUUID() },
      ...{ now: new Date(now), actor: { kind: "staff" as const, id: NEHA } },
    });
    await tagToLink(env.DB, change("2026-09-02T05:00:00.000Z"));
    await removeLinkTag(env.DB, change("2026-09-03T05:00:00.000Z"));
    const by = { side: "staff", name: NEHA };
    expect(await of("stage")).toEqual([
      expect.objectContaining({ event: "untagged", campaign: link.name, by, at: "2026-09-03T05:00:00.000Z" }),
      expect.objectContaining({ event: "tagged", campaign: link.name, by, at: "2026-09-02T05:00:00.000Z" }),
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

  it("shows the tasks a call of the assistant's left, opened and closed, and nobody else's", async () => {
    await person(OTHER, "Kunal Shah", "+919810000002");
    const aCall = (id: string, personId: string) =>
      run(
        `INSERT INTO calls (id, person_id, flow_id, flow_step, flow_version, state, tries_most, due_at, created_at)
         VALUES (?1, ?2, 'credits', 'first', 1, 'due', 1, ?3, ?3)`,
        ...[id, personId, "2026-09-01T05:00:00.000Z"],
      );
    await aCall("asked", PERSON);
    await aCall("lost", PERSON);
    await aCall("another", OTHER);
    await span("s1", "asked_for_person", "asked", "2026-09-01T05:00:00.000Z", "2026-09-02T05:00:00.000Z");
    await span("s2", "call_not_known", "lost", "2026-09-03T05:00:00.000Z", null);
    await span("s3", "asked_for_person", "another", "2026-09-04T05:00:00.000Z", null);
    expect((await of("task")).map(({ event, group }) => [event, group])).toEqual([
      ["opened", "call_not_known"],
      ["closed", "asked_for_person"],
      ["opened", "asked_for_person"],
    ]);
  });

  it("says how each task closed and who cleared it, and neither for one that left before that was kept", async () => {
    const visit = await aVisit({ person_id: PERSON, first_seen_at: "2026-08-01T05:00:00.000Z" });
    const imran = await aTechnician({ name: "Imran Khan" });
    const exit = (id: string, group: string, subject: string, change: RowOf<"task_exits">) =>
      writeRow(
        "task_exits",
        { id, task_group: group, subject_id: subject, episode: "", person_id: PERSON, how: "other", closed_at: "" },
        change,
      );
    const subject = visit.id ?? "";
    await span("s1", "address_to_confirm", subject, "2026-09-01T05:00:00.000Z", "2026-09-02T05:00:00.000Z");
    await exit("e1", "address_to_confirm", subject, {
      ...{ how: "closed", reason: "Wrong number", closed_by: NEHA, closed_at: "2026-09-02T05:00:00.000Z" },
    });
    // The same task again later: the earlier exit is not this one's.
    await span("s2", "address_to_confirm", subject, "2026-09-05T05:00:00.000Z", "2026-09-06T05:00:00.000Z");
    await span("s3", "upi_due", subject, "2026-09-07T05:00:00.000Z", "2026-09-08T05:00:00.000Z");
    await exit("e3", "upi_due", subject, {
      how: "payment_recorded",
      closed_by: "client",
      closed_at: "2026-09-08T05:00:00.000Z",
    });
    await span("s4", "visit_left_open", subject, "2026-09-09T05:00:00.000Z", "2026-09-10T05:00:00.000Z");
    await exit("e4", "visit_left_open", subject, {
      ...{ how: "visit_done", closed_by: `technician:${imran.id ?? ""}`, closed_at: "2026-09-10T05:00:00.000Z" },
    });
    await span("s5", "recall_call", PERSON, "2026-09-11T05:00:00.000Z", "2026-09-12T05:00:00.000Z");
    await exit("e5", "recall_call", PERSON, { how: "lapsed", closed_at: "2026-09-11T06:00:00.000Z" });
    await run(
      `INSERT INTO grievances (id, person_id, text, state, resolved_by, resolved_at, created_at)
       VALUES ('g', ?1, 'The edge shows.', 'resolved', ?2, '2026-09-14T05:00:00.000Z', '2026-09-13T05:00:00.000Z')`,
      ...[PERSON, NEHA],
    );
    await exit("e6", "grievance", "g", { closed_by: NEHA, closed_at: "2026-09-14T05:00:00.000Z" });
    const closed = (await of("task")).filter((line) => line.event === "closed");
    expect(closed.map(({ group, how, reason, by }) => [group, how, reason, by])).toEqual([
      ["grievance", "other", null, { side: "staff", name: NEHA }],
      ["recall_call", "lapsed", null, { side: "nobody", name: null }],
      ["visit_left_open", "visit_done", null, { side: "technician", name: "Imran Khan" }],
      ["upi_due", "payment_recorded", null, { side: "client", name: null }],
      ["address_to_confirm", null, null, { side: "nobody", name: null }],
      ["address_to_confirm", "closed", "Wrong number", { side: "staff", name: NEHA }],
    ]);
    // An opened line says neither.
    expect((await of("task")).filter((line) => line.event === "opened").every((line) => line.how === null)).toBe(true);
  });

  it("gives an older close with no exit of its own neither how nor who, not a later close's", async () => {
    const visit = await aVisit({ person_id: PERSON, first_seen_at: "2026-08-01T05:00:00.000Z" });
    const subject = visit.id ?? "";
    await span("s1", "address_to_confirm", subject, "2026-09-01T05:00:00.000Z", "2026-09-02T05:00:00.000Z");
    await span("s2", "address_to_confirm", subject, "2026-09-05T05:00:00.000Z", "2026-09-06T05:00:00.000Z");
    await writeRow(
      "task_exits",
      {
        ...{ id: "e2", task_group: "address_to_confirm", subject_id: subject, episode: "", person_id: PERSON },
        ...{ how: "closed", reason: "Wrong number", closed_by: NEHA, closed_at: "2026-09-06T05:00:00.000Z" },
      },
      {},
    );
    const closed = (await of("task")).filter((line) => line.event === "closed");
    expect(closed.map(({ at, how, by }) => [at, how, by])).toEqual([
      ["2026-09-06T05:00:00.000Z", "closed", { side: "staff", name: NEHA }],
      ["2026-09-02T05:00:00.000Z", null, { side: "nobody", name: null }],
    ]);
  });

  it("shows the money owed on an add-on's own link as theirs, by the visit it was added at", async () => {
    const visit = await aVisit({ person_id: PERSON, first_seen_at: "2026-08-01T05:00:00.000Z" });
    await aPaymentLink({ id: "dye-link", add_on_appointment_id: visit.id ?? "", add_on: "dye" });
    await span("s1", "payment_owed", "dye-link", "2026-09-01T05:00:00.000Z", null);
    expect((await of("task")).map(({ event, group }) => [event, group])).toEqual([["opened", "payment_owed"]]);
  });

  it("shows a concern raised and answered, which has no span of its own", async () => {
    await run(
      `INSERT INTO grievances (id, person_id, text, state, resolved_by, resolved_at, created_at)
       VALUES ('g', ?1, 'The edge shows.', 'resolved', ?2, '2026-09-02T05:00:00.000Z', '2026-09-01T05:00:00.000Z')`,
      ...[PERSON, NEHA],
    );
    expect((await of("task")).map(({ event, group, at }) => [event, group, at])).toEqual([
      ["closed", "grievance", "2026-09-02T05:00:00.000Z"],
      ["opened", "grievance", "2026-09-01T05:00:00.000Z"],
    ]);
  });

  it("keeps the tasks opened on a record since merged into theirs", async () => {
    await person(OTHER, "Rohit M", "+919810000002");
    await run("UPDATE people SET merged_into = ?1, erased_at = ?3 WHERE id = ?2", PERSON, OTHER, NOW.toISOString());
    await run(
      `INSERT INTO number_change_requests (id, person_id, new_mobile_e164, state, created_at) VALUES ('asked', ?1, '+919810000003', 'withdrawn', ?2)`,
      ...[OTHER, NOW.toISOString()],
    );
    await span("s1", "lead_follow_up", OTHER, "2026-09-01T05:00:00.000Z", null);
    await span("s2", "number_change", "asked", "2026-09-02T05:00:00.000Z", null);
    expect((await of("task")).map(({ group }) => group)).toEqual(["number_change", "lead_follow_up"]);
  });

  it("shows a try-on made with their proved number, its look deleted since or not, and none without or with no look made", async () => {
    await aTryOn("proved", "2026-08-30T15:50:00.000Z");
    await aTryOn("not-proved", null);
    await aTryOn("failed", "2026-08-30T15:50:00.000Z", "failed", null);
    await aTryOn("rendering", "2026-08-30T15:50:00.000Z", "rendering", null);
    await aTryOn("left-at-the-gate", "2026-08-30T15:50:00.000Z", "expired", null);
    expect(await of("try_on")).toEqual([expect.objectContaining({ id: "proved", stage: "crown", colour: null })]);
    await run("UPDATE tryon_jobs SET state = 'expired' WHERE id = 'proved'");
    expect(await of("try_on")).toEqual([expect.objectContaining({ id: "proved" })]);
  });

  it("shows each consent given and taken back, and only the notes still on", async () => {
    await aConsent(PERSON, { purpose: "photos_marketing", granted: 1, created_at: "2026-09-01T05:00:00.000Z" });
    await aConsent(PERSON, { purpose: "photos_marketing", granted: 0, created_at: "2026-09-02T05:00:00.000Z" });
    await aNote("Old.", "2026-09-01T05:00:00.000Z", "2026-09-02T05:00:00.000Z");
    expect((await of("consent")).map(({ granted, state }) => [granted, state])).toEqual([
      [false, "withdrawn"],
      [true, "given"],
    ]);
    expect(await of("note")).toEqual([]);
  });

  it("calls a first no not given, and one after a yes withdrawn, however far back the yes, as the Consents tab does", async () => {
    const answer = async (granted: 0 | 1, day: string) => {
      await aConsent(PERSON, { purpose: "whatsapp_visits", granted, created_at: `2026-09-${day}T05:00:00.000Z` });
      const { consents } = await (
        await request(ops, `/api/clients/${PERSON}/consents`)
      ).json<{ consents: { purpose: string; state: string }[] }>();
      const [line] = await of("consent");
      return [line?.state, consents.find(({ purpose }) => purpose === "whatsapp_visits")?.state];
    };
    expect(await answer(0, "01")).toEqual(["not_given", "not_given"]);
    expect(await answer(0, "02")).toEqual(["not_given", "not_given"]);
    expect(await answer(1, "03")).toEqual(["given", "given"]);
    expect(await answer(0, "04")).toEqual(["withdrawn", "withdrawn"]);
    expect(await answer(0, "05")).toEqual(["withdrawn", "withdrawn"]);
  });

  it("calls a custom order by the name its hair patch is sold under, not its code", async () => {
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
    expect(await of("order")).toEqual([
      expect.objectContaining({ event: "placed", product: "Mane Man Essential", width_in: 8, length_in: 10 }),
    ]);
  });
});

// A task written for a department is seen by its people alone (docs/decisions/0302-tasks-written-by-hand.md).
describe("the tasks on a Timeline, once the Staff list is enforced", () => {
  const WORDS = { finance: "Ask about the disputed charge", customer_care: "Call about the lifted edge" };

  beforeEach(async () => {
    await aVisit({ person_id: PERSON, service_city: "Gurgaon", first_seen_at: "2026-08-01T05:00:00.000Z" });
    for (const [department, what] of Object.entries(WORDS)) {
      await run(
        `INSERT INTO staff_tasks (id, department, what, person_id, due_at, created_by, created_at)
         VALUES (?1, ?1, ?2, ?3, ?4, ?5, ?4)`,
        ...[department, what, PERSON, NOW.toISOString(), NEHA],
      );
      await span(department, `staff_task_${department}`, department, "2026-09-03T05:00:00.000Z", null);
    }
    await span("decide", "payment_to_refund", PERSON, "2026-09-04T05:00:00.000Z", null);
    await listStaff(NEHA, []);
    await enforce();
    ops = opsAs(staffPerson(NEHA));
  });

  const groups = async () => (await of("task")).map(({ group }) => group).sort();

  it.each(["care_agent", "growth"])("are not another department's, to a %s", async (role) => {
    await holdRole(NEHA, role);
    expect(await groups()).toEqual(["staff_task_customer_care"]);
    expect(JSON.stringify(await timeline())).not.toContain(WORDS.finance);
  });

  it("are Finance's too, to Finance, who read Care's as well", async () => {
    await holdRole(NEHA, "finance");
    expect(await groups()).toEqual(["payment_to_refund", "staff_task_customer_care", "staff_task_finance"]);
  });

  it("are a department's only in the cities it is held in", async () => {
    await holdRole(NEHA, "care_agent");
    await holdRole(NEHA, "finance", "city:Delhi");
    expect(await groups()).toEqual(["staff_task_customer_care"]);
  });
});

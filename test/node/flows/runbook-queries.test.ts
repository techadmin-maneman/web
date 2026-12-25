// The runbook's searches and mends of the flows' runs (docs/runbook/tryon-and-whatsapp.md) and of the assistant's calls
// (docs/runbook/calls.md), run as they are written there.

import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { isStopReply } from "../../../src/policy/consents.ts";
import { MOST_TRIES } from "../../../src/policy/calls.ts";
import { databaseThrough } from "../database/migrations.ts";

const RUNBOOK = ["tryon-and-whatsapp", "calls"]
  .map((page) => readFileSync(`docs/runbook/${page}.md`, "utf8").replaceAll("\r\n", "\n"))
  .join(";");
/** The one statement of the runbook that starts so. */
function statement(start: string): string {
  const [found, ...others] = RUNBOOK.split(/;|```sql/)
    .map((each) => each.trim())
    .filter((each) => each.startsWith(start));
  if (found === undefined || others.length > 0) throw new Error(`the runbook has not one statement of "${start}"`);
  return found;
}

let db: ReturnType<typeof databaseThrough>;
const runOf = (id: string, flow: string, person: string, subject: string) =>
  db
    .prepare(
      `INSERT INTO flow_runs (id, flow_id, version, person_id, subject_kind, subject_id, event, counted_from, moment_at,
         started_at, step) VALUES (?1, ?2, 1, ?3, 'person', ?4, 'credits_ending', ?1, '2026-01-01', '2026-01-01', 'week')`,
    )
    .run(id, flow, person, subject);

beforeEach(() => {
  db = databaseThrough();
  for (const [id, mobile] of [
    ["placed", "+919876500001"],
    ["not_placed", "+919876500002"],
  ] as const) {
    db.prepare("INSERT INTO people (id, name, mobile_e164, created_at) VALUES (?1, 'Arjun', ?2, '2026-01-01')").run(
      id,
      mobile,
    );
  }
});

describe("the runbook's searches", () => {
  it("leave out whoever has a run about their free visits, by any of the grants that end that day", () => {
    const grant = db.prepare(
      `INSERT INTO credit_ledger (id, person_id, kind, visits, source_kind, source_id, expires_at, created_at)
       VALUES (?1, ?2, 'grant', 1, 'ops', ?1, '2999-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
    );
    for (const [id, person] of [
      ["one", "placed"],
      ["two", "placed"],
      ["three", "not_placed"],
    ] as const)
      grant.run(id, person);
    runOf("r", "credits", "placed", "two");
    expect(db.prepare(statement("SELECT DISTINCT g.person_id")).all()).toMatchObject([{ person_id: "not_placed" }]);
  });

  it("find who was part-way on a version ops published through a rollback, and has been written nothing since", () => {
    db.prepare(
      `INSERT INTO flow_versions (flow_id, version, live_at, published_at, published_by, engine, definition)
       SELECT flow_id, 9, live_at, live_at, 'ops@example.com', 3, definition FROM flow_versions
       WHERE flow_id IN ('after', 'fit') AND version = 2`,
    ).run();
    // Written to since, on a release's own version, and ended before the rollback: none of them is found.
    runOf("lost", "after", "not_placed", "a");
    runOf("written", "after", "placed", "b");
    runOf("brought", "fit", "placed", "c");
    runOf("ended", "fit", "placed", "d");
    db.prepare("UPDATE flow_runs SET started_at = '2025-12-31T00:00:00.000Z'").run();
    db.prepare("UPDATE flow_runs SET on_version = 9 WHERE id <> 'brought'").run();
    db.prepare("UPDATE flow_runs SET ended_at = '2025-12-31T12:00:00.000Z', outcome = 'done' WHERE id = 'ended'").run();
    db.prepare(
      `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at, flow_run_id, flow_step)
       VALUES ('m', '2026-01-04T00:00:00.000Z', 'placed', 'fit_nudge', 'appointment', 'b', 'queued', '2026-01-04', 'written', 'nudge')`,
    ).run();
    const found = db.prepare(statement("SELECT part_way.person_id")).all();
    expect(found).toMatchObject([{ person_id: "not_placed", name: "After the demo" }]);
  });

  it("leave out whoever has a run about the welcome to a patch of their own", () => {
    for (const person of ["placed", "not_placed"]) {
      db.prepare(
        `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
         VALUES (?1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?1, 'own_patch_welcome', 'person', ?1, 'sent', '2026-01-01')`,
      ).run(person);
    }
    runOf("r", "own", "placed", "placed");
    expect(db.prepare(statement("SELECT DISTINCT w.person_id")).all()).toMatchObject([{ person_id: "not_placed" }]);
  });
});

describe("the runbook's look for a STOP with no row", () => {
  it("finds each reply that means stop, and nobody whose stop is kept or who only wrote the word", () => {
    const wrote = db.prepare(
      `INSERT INTO chat_messages (id, conversation_id, direction, author, text, sent_at, created_at)
       VALUES (?1, ?2, ?3, 'client', ?4, ?5, ?5)`,
    );
    const chat = db.prepare(
      `INSERT INTO conversations (id, person_id, mobile_e164, state, opened_at, last_message_at, created_at, updated_at)
       VALUES (?1, ?1, (SELECT mobile_e164 FROM people WHERE id = ?1), 'open', '2026-01-01', '2026-01-01', '2026-01-01', '2026-01-01')`,
    );
    for (const person of ["placed", "not_placed"]) chat.run(person);
    const found = () => db.prepare(statement("SELECT c.person_id, MAX(m.sent_at)")).all();
    wrote.run("asked", "not_placed", "in", "Stop calling at night", "2026-02-01");
    wrote.run("ours", "not_placed", "out", "STOP", "2026-02-01");
    expect(found()).toEqual([]);
    for (const [nth, words] of ["Stop.", "UNSUBSCRIBE", "stop all!", "बंद करें", "ये मैसेज बंद करें"].entries()) {
      expect(isStopReply(words)).toBe(true);
      db.exec("DELETE FROM chat_messages WHERE conversation_id = 'placed'");
      wrote.run(`m${String(nth)}`, "placed", "in", words, "2026-02-02");
      expect(found()).toMatchObject([{ person_id: "placed", at: "2026-02-02" }]);
    }
    db.exec("INSERT INTO call_stops (id, person_id, source, at) VALUES ('s', 'placed', 'whatsapp_stop', '2026-02-02')");
    expect(found()).toEqual([]);
  });
});

describe("the runbook's rolling back", () => {
  it("leaves nothing of a client erased meanwhile, and all of another's", () => {
    const people = ["placed", "not_placed"];
    for (const person of people) {
      runOf(person, "after", person, person);
      db.prepare(
        "INSERT INTO flow_steps_done (run_id, step, kind, state, result, at) VALUES (?1, 'nudge', 'message', 'done', 'sent', '2026-01-01')",
      ).run(person);
      db.prepare(
        `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at, flow_run_id, flow_step)
         VALUES (?1, '2026-01-01', ?1, 'fit_nudge', 'person', ?1, 'sent', '2026-01-01', ?1, 'nudge')`,
      ).run(person);
      db.prepare("INSERT INTO flow_events (id, person_id, event, at) VALUES (?1, ?1, 'visit', '2026-01-01')").run(
        person,
      );
    }
    db.exec("UPDATE people SET erased_at = '2026-01-02' WHERE id = 'placed'");
    for (const start of [
      "DELETE FROM flow_events",
      "UPDATE outbound_messages SET flow_run_id",
      "DELETE FROM flow_steps_done",
      "DELETE FROM flow_runs",
    ])
      db.prepare(statement(start)).run();
    expect(db.prepare("SELECT person_id FROM flow_events").all()).toMatchObject([{ person_id: "not_placed" }]);
    expect(db.prepare("SELECT run_id FROM flow_steps_done").all()).toMatchObject([{ run_id: "not_placed" }]);
    expect(db.prepare("SELECT id FROM flow_runs").all()).toMatchObject([{ id: "not_placed" }]);
    expect(db.prepare("SELECT id, flow_run_id, flow_step FROM outbound_messages ORDER BY id").all()).toMatchObject([
      { id: "not_placed", flow_run_id: "not_placed", flow_step: "nudge" },
      { id: "placed", flow_run_id: null, flow_step: null },
    ]);
  });

  it("moves the runs of a record merged meanwhile to the one kept, and never deletes them as an erased client's", () => {
    runOf("r", "after", "placed", "a");
    db.exec(`INSERT INTO flow_steps_done (run_id, step, kind, state, result, at)
      VALUES ('r', 'nudge', 'message', 'done', 'sent', '2026-01-01');
      INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at, flow_run_id, flow_step)
      VALUES ('m', '2026-01-01', 'placed', 'fit_nudge', 'person', 'placed', 'sent', '2026-01-01', 'r', 'nudge')`);
    // The record let go is marked erased too.
    db.exec("UPDATE people SET merged_into = 'not_placed', erased_at = '2026-01-02' WHERE id = 'placed'");
    for (const start of [
      "UPDATE outbound_messages SET flow_run_id",
      "DELETE FROM flow_steps_done",
      "DELETE FROM flow_runs",
    ])
      db.prepare(statement(start)).run();
    expect(db.prepare("SELECT flow_run_id FROM outbound_messages").all()).toMatchObject([{ flow_run_id: "r" }]);
    expect(db.prepare("SELECT run_id FROM flow_steps_done").all()).toMatchObject([{ run_id: "r" }]);
    db.prepare(statement("UPDATE flow_runs SET person_id")).run();
    expect(db.prepare("SELECT person_id FROM flow_runs").all()).toMatchObject([{ person_id: "not_placed" }]);
  });
});

describe("the runbook's calls", () => {
  it("name each try an erased person was called on, as an erasure does, and nobody else's", () => {
    const call = db.prepare(
      `INSERT INTO calls (id, person_id, flow_id, flow_step, flow_version, state, tries, tries_most, provider,
         provider_call_id, due_at, ended_at, result, created_at)
       VALUES (?1, ?2, 'after', 'call', 1, 'ended', ?3, ?3, ?4, ?5, '2026-01-01', '2026-01-01', 'no_answer', '2026-01-01')`,
    );
    call.run("all", "placed", MOST_TRIES, "bolna", "theirs");
    call.run("lost", "placed", 1, "bolna", null);
    call.run("other", "not_placed", 2, "bolna", "another's");
    db.exec("UPDATE people SET erased_at = '2026-01-02' WHERE id = 'placed'");
    const named = db.prepare(statement("SELECT c.provider")).all();
    const before = Array.from({ length: MOST_TRIES - 1 }, (_, at) => `all.${String(at + 1)}`);
    expect(named.map((row) => String(row.call)).toSorted()).toEqual([...before, "lost.1", "theirs"].toSorted());
  });

  it("keep the calls and the stop of a record merged meanwhile, on the one kept", () => {
    db.exec(`INSERT INTO calls (id, person_id, flow_id, flow_step, flow_version, state, tries, tries_most, provider,
        provider_call_id, due_at, ended_at, result, created_at)
      VALUES ('c', 'placed', 'after', 'call', 1, 'ended', 1, 1, 'bolna', 'theirs', '2026-01-01', '2026-01-01',
        'asked_not_to_be_called', '2026-01-01');
      INSERT INTO call_stops (id, person_id, source, at) VALUES ('s', 'placed', 'on_call', '2026-01-01');
      UPDATE people SET merged_into = 'not_placed', erased_at = '2026-01-02' WHERE id = 'placed'`);
    db.prepare(statement("UPDATE calls SET person_id")).run();
    db.prepare(statement("UPDATE call_stops SET person_id")).run();
    expect(db.prepare(statement("SELECT c.provider")).all()).toEqual([]);
    db.prepare(statement("DELETE FROM calls")).run();
    db.prepare(statement("DELETE FROM call_stops")).run();
    expect(db.prepare("SELECT id, person_id FROM calls").all()).toMatchObject([{ id: "c", person_id: "not_placed" }]);
    expect(db.prepare("SELECT id, person_id FROM call_stops").all()).toMatchObject([
      { id: "s", person_id: "not_placed" },
    ]);
  });

  it("give a stop, run again, to whoever asked since, dated at their last", () => {
    const says = db.prepare(
      `INSERT INTO consents (id, person_id, purpose, notice_version, granted, created_at, source)
       VALUES (?1, ?2, 'whatsapp_visits', 'v1', 0, ?3, ?4)`,
    );
    const stops = () => db.prepare("SELECT person_id, source, at FROM call_stops ORDER BY person_id").all();
    says.run("one", "placed", "2026-01-01", "whatsapp_stop");
    db.prepare(statement("INSERT INTO call_stops")).run();
    says.run("two", "placed", "2026-01-05", "told_staff");
    says.run("three", "not_placed", "2026-01-04", "whatsapp_stop");
    db.prepare(statement("INSERT INTO call_stops")).run();
    expect(stops()).toMatchObject([
      { person_id: "not_placed", source: "whatsapp_stop", at: "2026-01-04" },
      { person_id: "placed", source: "told_staff", at: "2026-01-05" },
    ]);
  });
});

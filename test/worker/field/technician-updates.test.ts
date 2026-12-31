// A technician's word to the client from the job card (src/routes/tech/jobs.updates.ts,
// src/domain/messages/technician-updates.ts; docs/decisions/0145-technician-presets.md): sent from our number once
// per event, kept unsent when it reaches us too late to help, and never refused in a way that stops the phone's queue.

import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { clientInboxOf } from "../../../src/domain/clients/app-alerts.ts";
import { composeTechnicianUpdate } from "../../../src/domain/messages/technician-updates.ts";
import { NO_VISITS_CONSENT } from "../../../src/domain/messages/visit-message-text.ts";
import { aConsent } from "../fixtures/index.ts";
import { NOW } from "../basics.ts";
import {
  IMRAN,
  messageQueue,
  PERSON,
  post,
  postAt,
  SAMEER,
  TODAY_JOB,
  TODAY_START,
  useFieldDay,
} from "./field-fixtures.ts";

useFieldDay();

/** A UUIDv7 event ID queued `minutes` before NOW, as the phone makes one. */
function eventAt(minutesBefore: number, tail: string): string {
  const hex = (NOW.getTime() - Math.round(minutesBefore * 60_000)).toString(16).padStart(12, "0");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-7000-8000-${tail.padStart(12, "0")}`;
}

const say = (body: unknown, eventId: string) => post(`/api/tech/jobs/${TODAY_JOB}/updates`, body, eventId);

const messages = async () =>
  (
    await env.DB.prepare(
      "SELECT kind, subject_kind, state FROM outbound_messages WHERE kind = 'technician_update' ORDER BY created_at",
    ).all()
  ).results;

describe("a word from the job card", () => {
  it("goes to the client from our number, once however often the phone sends it", async () => {
    const event = eventAt(2, "1");
    expect(await (await say({ preset: "on_the_way", minutes: 20 }, event)).json()).toEqual({ sent: true });
    // Its answer lost, the phone sends it again: the client has it.
    expect(await (await say({ preset: "on_the_way", minutes: 20 }, event)).json()).toEqual({ sent: true });
    expect(await messages()).toEqual([
      { kind: "technician_update", subject_kind: "technician_update", state: "queued" },
    ]);
    expect(messageQueue.sent).toHaveLength(1);
    // And once in the client's app, named as their visit names it (docs/decisions/0255-client-alerts-and-push.md).
    expect(await clientInboxOf(env.DB, PERSON, NOW)).toEqual([
      expect.objectContaining({
        kind: "technician_update",
        visit_id: TODAY_JOB,
        update: { kind: "on_the_way", minutes: 20 },
      }),
    ]);
  });

  it("reaches the client's app at the gate as the visit says it, at_the_gate", async () => {
    expect(await (await say({ preset: "at_gate", minutes: null }, eventAt(1, "9"))).json()).toEqual({ sent: true });
    expect((await clientInboxOf(env.DB, PERSON, NOW)).map((alert) => alert.update)).toEqual([
      { kind: "at_the_gate", minutes: null },
    ]);
  });

  it("goes once where the same word is tapped again a moment after, and again with other minutes", async () => {
    expect(await (await say({ preset: "on_the_way", minutes: 20 }, eventAt(4, "6"))).json()).toEqual({ sent: true });
    expect(await (await say({ preset: "on_the_way", minutes: 20 }, eventAt(3, "7"))).json()).toEqual({ sent: true });
    expect(await (await say({ preset: "on_the_way", minutes: 45 }, eventAt(2, "11"))).json()).toEqual({ sent: true });
    expect(await (await say({ preset: "running_late", minutes: 20 }, eventAt(1, "8"))).json()).toEqual({ sent: true });
    expect((await messages()).map(({ state }) => state)).toEqual(["queued", "skipped", "queued", "queued"]);
    expect(messageQueue.sent).toHaveLength(3);
  });

  it.each(["skipped", "failed"])("is not said to have gone, sent again, where its message was %s", async (state) => {
    const event = eventAt(2, "12");
    await say({ preset: "on_the_way", minutes: 20 }, event);
    await env.DB.prepare("UPDATE outbound_messages SET state = ?1 WHERE subject_id = ?2").bind(state, event).run();
    expect(await (await say({ preset: "on_the_way", minutes: 20 }, event)).json()).toEqual({ sent: false });
    expect(messageQueue.sent).toHaveLength(1);
  });

  it("is kept unsent when it reaches us too late to help", async () => {
    expect(await (await say({ preset: "at_gate", minutes: null }, eventAt(15, "2"))).json()).toEqual({ sent: false });
    expect(await messages()).toEqual([
      { kind: "technician_update", subject_kind: "technician_update", state: "skipped" },
    ]);
    // Nor written in the client's app, where it would be as stale.
    expect(await clientInboxOf(env.DB, PERSON, NOW)).toEqual([]);
  });

  it("takes minutes for on the way and running late, and none at the gate", async () => {
    expect((await say({ preset: "at_gate", minutes: 10 }, eventAt(1, "3"))).status).toBe(400);
    expect((await say({ preset: "running_late", minutes: null }, eventAt(1, "4"))).status).toBe(400);
  });

  it("says who is coming and how long, in the client's message", async () => {
    const event = eventAt(1, "5");
    await aConsent(PERSON);
    await say({ preset: "running_late", minutes: 15 }, event);
    expect(await composeTechnicianUpdate(env.DB, event, PERSON, NOW)).toEqual({
      template: "technician_running_late_v1",
      params: ["Rohit", "", "", "", "your technician", "", "", "", "15"],
      hindi: { 5: "आपके टेक्नीशियन" },
    });
    await env.DB.prepare("UPDATE appointments SET status = 'completed' WHERE id = ?1").bind(TODAY_JOB).run();
    expect(await composeTechnicianUpdate(env.DB, event, PERSON, NOW)).toEqual({ skip: "the visit has closed" });
  });

  // The card hides its presets from then on, but one loaded before, or offline, still offers them.
  it("is not sent to a client who stopped messages about their visits since the card loaded", async () => {
    const event = eventAt(1, "10");
    await aConsent(PERSON, { granted: 0 });
    await say({ preset: "on_the_way", minutes: 20 }, event);
    expect(await composeTechnicianUpdate(env.DB, event, PERSON, NOW)).toEqual({ skip: NO_VISITS_CONSENT });
  });
});

const PATH = `/api/tech/jobs/${TODAY_JOB}/updates`;
const twenty = { preset: "on_the_way", minutes: 20 };

/** What the API answers a word that names the visit's start, or none. */
const answered = async (body: unknown, eventId: string, startsAt?: string) => {
  const headers: Record<string, string> = startsAt === undefined ? {} : { "X-Job-Starts-At": startsAt };
  return (await postAt(NOW, PATH, body, eventId, headers, { MESSAGE_QUEUE: messageQueue })).json();
};

const setVisit = (column: "technician_id" | "status" | "window_start", value: string) =>
  env.DB.prepare(`UPDATE appointments SET ${column} = ?2 WHERE id = ?1`).bind(TODAY_JOB, value).run();

const LATER = "2026-09-22T07:30:00.000Z";
const after = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000).toISOString();

/** Ops' move of the visit, or the client's own, recorded a minute after NOW. */
async function moved(by: "ops" | "client"): Promise<void> {
  await setVisit("window_start", LATER);
  const was = TODAY_START.toISOString();
  await (
    by === "ops"
      ? env.DB.prepare(
          `INSERT INTO dispatch_moves (id, appointment_id, was_technician_id, now_technician_id, was_start, now_start,
           reason, actor, fsm_write_state, write_state, created_at, updated_at)
         VALUES ('move-1', ?1, ?2, ?2, ?3, ?4, 'client_asked', 'ops', 'written', 'written', ?5, ?5)`,
        ).bind(TODAY_JOB, IMRAN, was, LATER, after(1))
      : env.DB.prepare(
          `INSERT INTO visit_changes (id, appointment_id, person_id, kind, notice, was_start, now_start, kept_amount,
           created_at) VALUES ('change-1', ?1, ?2, 'moved', 'free', ?3, ?4, 0, ?5)`,
        ).bind(TODAY_JOB, PERSON, was, LATER, after(1))
  ).run();
}

const kept = async () => (await env.DB.prepare("SELECT id FROM technician_updates").all()).results.length;

describe("a word of a visit that is not as the technician had it", () => {
  it.each([
    ["is with another technician", () => setVisit("technician_id", SAMEER)],
    ["was cancelled", () => setVisit("status", "cancelled")],
    ["was closed as not done", () => setVisit("status", "terminated")],
    ["is done", () => setVisit("status", "completed")],
  ])("is answered as not sent, and kept nowhere, where the visit %s", async (_how, change) => {
    // A step of theirs on record, so the visit was theirs.
    await env.DB.prepare(
      `INSERT INTO job_events (id, appointment_id, event_id, technician_id, kind, body, occurred_at, received_at,
         superseded, updated_at) VALUES ('e1', ?1, 'e1', ?2, 'check_in', '{}', ?3, ?3, 0, ?3)`,
    )
      .bind(TODAY_JOB, IMRAN, NOW.toISOString())
      .run();
    await change();
    expect(await answered(twenty, eventAt(1, "21"))).toEqual({ sent: false });
    expect([await kept(), await messages()]).toEqual([0, []]);
  });

  it("goes only at the start the phone sent with it, where it sent one", async () => {
    expect(await answered(twenty, eventAt(3, "22"), LATER)).toEqual({ sent: false });
    expect(await kept()).toBe(0);
    expect(await answered(twenty, eventAt(2, "23"), TODAY_START.toISOString())).toEqual({ sent: true });
  });

  it("is still said to have gone, its answer lost, once the visit has gone to another", async () => {
    const event = eventAt(1, "24");
    expect(await answered(twenty, event)).toEqual({ sent: true });
    await setVisit("technician_id", SAMEER);
    expect(await answered(twenty, event)).toEqual({ sent: true });
    expect(messageQueue.sent).toHaveLength(1);
  });

  it.each(["ops", "client"] as const)("goes again with the same minutes once the %s moved the visit", async (by) => {
    expect(await answered(twenty, eventAt(4, "25"))).toEqual({ sent: true });
    await moved(by);
    expect(await answered(twenty, eventAt(1, "26"), LATER)).toEqual({ sent: true });
    expect(messageQueue.sent).toHaveLength(2);
  });

  it("goes again with the same minutes where another technician's word reached the client between", async () => {
    await answered(twenty, eventAt(4, "27"));
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO technician_updates (id, appointment_id, technician_id, preset, minutes, written_at, created_at)
         VALUES ('theirs', ?1, ?2, 'on_the_way', 45, ?3, ?3)`,
      ).bind(TODAY_JOB, SAMEER, after(1)),
      env.DB.prepare(
        `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
         VALUES ('m-theirs', ?1, ?2, 'technician_update', 'technician_update', 'theirs', 'sent', ?1)`,
      ).bind(after(1), PERSON),
    ]);
    expect(await answered(twenty, eventAt(1, "28"))).toEqual({ sent: true });
    expect(messageQueue.sent).toHaveLength(2);
  });

  it("says each change of minutes, the first again after the second", async () => {
    const minutes = [20, 45, 20];
    for (const [at, each] of minutes.entries())
      expect(await answered({ ...twenty, minutes: each }, eventAt(5 - at, String(30 + at)))).toEqual({ sent: true });
    expect((await messages()).map(({ state }) => state)).toEqual(["queued", "queued", "queued"]);
  });
});

it("goes after one from a phone whose clock ran fast, once that is put right", async () => {
  expect(await (await say({ preset: "on_the_way", minutes: 20 }, eventAt(-40, "51"))).json()).toEqual({ sent: true });
  expect(await (await say({ preset: "running_late", minutes: 20 }, eventAt(0, "52"))).json()).toEqual({ sent: true });
});

it("is still said to have gone where it repeated one that did, its answer lost and the visit called off since", async () => {
  await say({ preset: "on_the_way", minutes: 20 }, eventAt(4, "53"));
  const again = eventAt(1, "54");
  expect(await (await say({ preset: "on_the_way", minutes: 20 }, again)).json()).toEqual({ sent: true });
  await setVisit("status", "cancelled");
  expect(await (await say({ preset: "on_the_way", minutes: 20 }, again)).json()).toEqual({ sent: true });
  // One that repeated nothing, and never went, is not.
  expect(await (await say({ preset: "on_the_way", minutes: 45 }, eventAt(1, "55"))).json()).toEqual({ sent: false });
});

describe("a word waiting to go", () => {
  it.each([
    ["the visit is another technician's now", () => setVisit("technician_id", SAMEER)],
    ["the visit has moved to another time", () => moved("ops")],
    ["the visit has moved to another time", () => moved("client")],
    ["a later word went to the client first", () => answered({ ...twenty, minutes: 45 }, eventAt(1, "41"))],
  ])("is let go of as it is written out: %s", async (skip, change) => {
    const event = eventAt(3, "40");
    await aConsent(PERSON);
    await answered(twenty, event);
    expect(await composeTechnicianUpdate(env.DB, event, PERSON, NOW)).toHaveProperty("template");
    await change();
    expect(await composeTechnicianUpdate(env.DB, event, PERSON, NOW)).toEqual({ skip });
  });
});

it("tells a client who said no in their app alone, and the technician that it was not sent", async () => {
  await aConsent(PERSON, { granted: 0 });
  const event = eventAt(1, "50");
  expect(await answered(twenty, event)).toEqual({ sent: false });
  expect(await answered(twenty, event)).toEqual({ sent: false });
  expect(await clientInboxOf(env.DB, PERSON, NOW)).toHaveLength(1);
  // One that had gone before they said no is with them.
  await env.DB.prepare("UPDATE outbound_messages SET state = 'sent' WHERE subject_id = ?1").bind(event).run();
  expect(await answered(twenty, event)).toEqual({ sent: true });
});

describe("how many words of a visit its client is told", () => {
  const setMost = (most: number) =>
    env.DB.prepare(
      `INSERT OR REPLACE INTO ops_settings (name, value, set_by, set_at)
       VALUES ('technician_words', ?1, 'ops@localhost', ?2)`,
    )
      .bind(JSON.stringify(most), NOW.toISOString())
      .run();
  /** A word of so many minutes, pressed later the more it says, so none is overtaken by the one before. */
  const word = (minutes: number, startsAt?: string) =>
    answered({ ...twenty, minutes }, eventAt(3 - minutes / 60, String(600 + minutes)), startsAt);
  /** Words of 5, 10, 15 ... minutes, each new, with what each was answered. */
  const words = async (count: number) => {
    const said: unknown[] = [];
    for (let each = 1; each <= count; each++) said.push(await word(each * 5));
    return said;
  };
  const sent = { sent: true };
  const notSent = { sent: false };

  it("is twelve until ops say, and one past it is kept nowhere", async () => {
    expect(await words(12)).toEqual(Array.from({ length: 12 }, () => sent));
    expect(await word(65)).toEqual(notSent);
    expect([await kept(), (await messages()).length, messageQueue.sent.length]).toEqual([12, 12, 12]);
  });

  it("is what ops set, also where it is less than has gone", async () => {
    await words(4);
    await setMost(3);
    expect(await word(25)).toEqual(notSent);
    await setMost(5);
    expect(await word(25)).toEqual(sent);
  });

  it("still says the last word went, repeated or tried again after its answer was lost", async () => {
    await setMost(3);
    await words(3);
    expect(await word(15)).toEqual(sent);
    expect(await answered({ ...twenty, minutes: 15 }, eventAt(0, "700"))).toEqual(sent);
    expect(messageQueue.sent).toHaveLength(3);
  });

  it("gives the last place to one of two words at once, and to both tries of one", async () => {
    await setMost(3);
    await words(2);
    const both = await Promise.all([word(15), word(15)]);
    expect(both).toEqual([sent, sent]);
    await setMost(4);
    const two = (await Promise.all([word(40), word(50)])) as { sent: boolean }[];
    expect(two.filter((each) => each.sent)).toHaveLength(1);
    expect(await kept()).toBe(4);
  });

  it("counts none that came too late", async () => {
    await setMost(3);
    await answered(twenty, eventAt(45, "701"));
    expect([await word(20), await word(30), await word(40), await word(50)]).toEqual([sent, sent, sent, notSent]);
  });

  // Their app has told them of each as it was recorded, whatever became of its message.
  it.each([
    ["failed", "the number is not on WhatsApp"],
    ["skipped", "a later word went to the client first"],
    ["skipped", "messaging is off"],
  ])("counts one whose message then %s: %s", async (state, why) => {
    await setMost(3);
    for (const minutes of [10, 20, 30]) {
      await word(minutes);
      await env.DB.prepare("UPDATE outbound_messages SET state = ?1, last_error = ?2 WHERE state = 'queued'")
        .bind(state, why)
        .run();
    }
    expect(await word(40)).toEqual(notSent);
    expect([await kept(), (await clientInboxOf(env.DB, PERSON, NOW)).length]).toEqual([3, 3]);
  });

  it("begins again once the visit has moved, and goes on with the technician it is given to", async () => {
    await setMost(3);
    await words(3);
    await setVisit("technician_id", SAMEER);
    await setVisit("technician_id", IMRAN);
    expect(await word(40)).toEqual(notSent);
    await moved("ops");
    expect(await word(40, LATER)).toEqual(sent);
  });

  it("holds for a client who said no, whose app is told of each", async () => {
    await aConsent(PERSON, { granted: 0 });
    await setMost(3);
    // As the send leaves each: skipped for their no, or for the word after it.
    for (const [minutes, why] of [
      [10, "a later word went to the client first"],
      [20, NO_VISITS_CONSENT],
      [30, NO_VISITS_CONSENT],
    ] as const) {
      await word(minutes);
      await env.DB.prepare("UPDATE outbound_messages SET state = 'skipped', last_error = ?1 WHERE state = 'queued'")
        .bind(why)
        .run();
    }
    await word(40);
    expect(await kept()).toBe(3);
  });
});

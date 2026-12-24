// What the assistant's calls leave Care to do (src/domain/calls/call-tasks.ts).

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { ASKED_FOR_PERSON, CALLS_NOT_KNOWN } from "../../../src/domain/calls/call-tasks.ts";
import { callLines } from "../../../src/domain/timeline/call-lines.ts";
import { markDatabase } from "../basics.ts";
import { insertPerson } from "../tryon-fixtures.ts";

const PERSON = "55555555-5555-4555-8555-5555555555c7";
/** By the database's own clock, which the board reads. */
const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

const aCall = (state: string, hours: number, result: string | null = null, note: string | null = null, seconds = 0) =>
  env.DB.prepare(
    `INSERT INTO calls (id, person_id, flow_id, flow_step, flow_version, state, tries, tries_most, due_at, provider,
       placed_at, ended_at, result, note, seconds, created_at)
     VALUES ('call-1', ?1, 'credits', 'first', 1, ?2, 1, 2, ?3, 'ours', ?3, ?4, ?5, ?6, ?7, ?3)`,
  )
    .bind(PERSON, state, ago(hours), state === "ended" ? ago(hours) : null, result, note, seconds)
    .run();
const log = (id: string, outcome: string) =>
  env.DB.prepare(
    "INSERT INTO lead_contacts (id, person_id, way, outcome, logged_by, at) VALUES (?1, ?2, 'call', ?3, 'ops@maneman.in', ?4)",
  )
    .bind(id, PERSON, outcome, ago(1))
    .run();
const tasksOf = async (sql: string) =>
  (await env.DB.prepare(sql).all<{ id: string; facts: string }>()).results.map(({ id, facts }) => [id, facts]);

beforeEach(async () => {
  await markDatabase();
  await insertPerson(PERSON, "+919810000067", "Rohan Sethi");
});

it("asks Care to call someone who asked for a person, until a call to them is logged that reached them", async () => {
  await aCall("ended", 2, "asked_for_person", "Asks about the price.");
  const open = [["call-1", '{"note":"Asks about the price."}']];
  expect(await tasksOf(ASKED_FOR_PERSON)).toEqual(open);
  await log("l1", "no_answer");
  expect(await tasksOf(ASKED_FOR_PERSON)).toEqual(open);
  await log("l2", "spoke");
  expect(await tasksOf(ASKED_FOR_PERSON)).toEqual([]);
});

it("asks Care to call someone who answered and nobody can tell what they said, until they are reached", async () => {
  await aCall("ended", 2, "failed", null, 20);
  expect(await tasksOf(CALLS_NOT_KNOWN)).toEqual([["call-1", "{}"]]);
  await log("l1", "no_answer");
  expect(await tasksOf(CALLS_NOT_KNOWN)).toHaveLength(1);
  await log("l2", "spoke");
  expect(await tasksOf(CALLS_NOT_KNOWN)).toEqual([]);
});

it.each([
  ["a STOP", `INSERT INTO call_stops (id, person_id, source, at) VALUES ('s', ?1, 'whatsapp_stop', ?2)`],
  [
    "a word to staff",
    "INSERT INTO person_attribution (person_id, lost_no_contact, updated_at) SELECT ?1, 1, ?2 FROM people WHERE id = ?1",
  ],
])("asks for no call after %s", async (_what, stop) => {
  await aCall("ended", 2, "asked_for_person");
  expect(await tasksOf(ASKED_FOR_PERSON)).toHaveLength(1);
  await env.DB.prepare(stop).bind(PERSON, ago(1)).run();
  expect(await tasksOf(ASKED_FOR_PERSON)).toEqual([]);
  await env.DB.prepare("UPDATE calls SET result = 'failed', seconds = 20").run();
  expect(await tasksOf(CALLS_NOT_KNOWN)).toEqual([]);
});

it("asks for nothing after a call that failed with nobody on it", async () => {
  await aCall("ended", 2, "failed");
  expect(await tasksOf(CALLS_NOT_KNOWN)).toEqual([]);
});

it.each([
  ["placing", 0.4, 0, []],
  ["placing", 0.6, 1, ["not_confirmed"]],
  ["placed", 23, 0, []],
  ["placed", 25, 1, ["not_confirmed"]],
  ["ended", 25, 0, ["done"]],
] as const)("asks for a call %s for %d hours: %d, and their Timeline says %j", async (state, hours, tasks, told) => {
  await aCall(state, hours, state === "ended" ? "done" : null);
  expect(await tasksOf(CALLS_NOT_KNOWN)).toHaveLength(tasks);
  const lines = await callLines(env.DB, PERSON);
  expect(lines.map((line) => line.kind === "call" && line.result)).toEqual(told);
});

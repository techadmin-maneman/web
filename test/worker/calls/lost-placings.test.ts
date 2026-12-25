// A call that rang and whose placing was never answered (src/domain/calls/placing-calls.ts): found among the calls the
// provider has, so that a wish said on it stops us, and nobody is rung again meanwhile. Every call here ends with "Never
// call me again". Everyone is made up.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { chanceOf } from "./agents-by-chance.ts";
import { aKind, bringTo, OTHER_KIND, type World } from "./agent-table.ts";
import { approve } from "./made-up-agents.ts";
import { after, logged, run } from "./someone-to-call.ts";

let made: World;
beforeEach(async () => {
  made = await aKind();
  await bringTo("in step", made);
});

let more = 0;
/** One more call is due to somebody, by another run of theirs, at a step of the kind's flow. */
async function anotherDue(person: string, step = "first"): Promise<void> {
  more += 1;
  const [id, at] = [`more-${String(more)}`, after(0).toISOString()];
  await run(
    `INSERT INTO flow_runs (id, flow_id, version, on_version, person_id, subject_kind, subject_id, event, counted_from,
       moment_at, started_at, on_step) VALUES (?1, 'credits', 2, 3, ?2, 'person', ?1, 'number_left', ?3, ?3, ?3, ?4)`,
    ...[id, person, at, step],
  );
  await run(
    `INSERT INTO flow_steps_done (run_id, step, kind, state, made_id, at, due_at) VALUES (?1, ?4, 'call', 'waiting', ?1, ?2, ?3)`,
    ...[id, at, after(24 * 60).toISOString(), step],
  );
  await run(
    `INSERT INTO calls (id, person_id, flow_run_id, flow_id, flow_step, flow_version, state, tries_most, due_at, created_at)
     VALUES (?1, ?2, ?1, 'credits', ?4, 3, 'due', 2, ?3, ?3)`,
    ...[id, person, at, step],
  );
}
const minutes = async (...all: readonly number[]) => {
  for (const at of all) await made.minute(at);
};
const isStopped = async (person: string) =>
  (await env.DB.prepare("SELECT 1 FROM call_stops WHERE person_id = ?1").bind(person).first()) !== null;
const stateOf = (call: string) => env.DB.prepare("SELECT state FROM calls WHERE id = ?1").bind(call).first("state");
const isListing = (path: string) => path.startsWith("/v2/agent/");
const [LOST, ERROR] = ["lost", "error"] as const;

it.each([
  { how: LOST, isReferenceGiven: false },
  { how: ERROR, isReferenceGiven: false },
  { how: LOST, isReferenceGiven: true },
])("is found and read, and rings nobody again: $how, our reference given back $isReferenceGiven", async (row) => {
  const { person, call } = await made.callDue();
  Object.assign(made.placing, { answers: row.how, isReferenceGiven: row.isReferenceGiven });
  await minutes(0);
  expect(await stateOf(call)).toBe("placing");
  made.placing.answers = "placed";
  await minutes(3);
  expect([await stateOf(call), await isStopped(person)]).toEqual(["ended", true]);
  await anotherDue(person);
  await minutes(70, 130);
  expect(made.rung.size).toBe(1);
});

it("holds their next call for as long as the provider does not say, and is read once it does", async () => {
  const { person, call } = await made.callDue();
  made.placing.answers = LOST;
  await minutes(0);
  made.placing.answers = "placed";
  made.world.fails = (_method, path) => (isListing(path) ? "down" : null);
  await anotherDue(person);
  await minutes(3, 61, 125, 190);
  expect([made.rung.size, await stateOf(call), await isStopped(person)]).toEqual([1, "placing", false]);
  made.world.fails = () => null;
  await minutes(251);
  expect([made.rung.size, await stateOf(call), await isStopped(person)]).toEqual([1, "ended", true]);
});

it("holds their next call past an hour where it was placed and cannot be read", async () => {
  const { person } = await made.callDue();
  await minutes(0);
  made.world.fails = (_method, path) => (path.startsWith("/executions/") ? "down" : null);
  await anotherDue(person);
  await minutes(3, 61, 125);
  expect(made.rung.size).toBe(1);
});

it("holds their next call of another kind too, which goes to anybody else", async () => {
  await approve(OTHER_KIND);
  await made.keep();
  const { person } = await made.callDue();
  made.placing.answers = LOST;
  await minutes(0);
  made.placing.answers = "placed";
  made.world.fails = (_method, path) => (isListing(path) ? "down" : null);
  await anotherDue(person, "of-another");
  await minutes(3, 61, 125);
  expect(made.rung.size).toBe(1);
  await made.callDue(OTHER_KIND);
  await minutes(126);
  expect(made.rung.size).toBe(2);
});

it("is never placed again where the provider has none, and Care reaching them lets the next one go", async () => {
  const { person, call } = await made.callDue();
  made.world.fails = (_method, path) => (path === "/call" ? "down" : null);
  await minutes(0);
  made.world.fails = () => null;
  await anotherDue(person);
  await minutes(3, 61, 125);
  expect([made.rung.size, await stateOf(call)]).toEqual([0, "placing"]);
  await logged("l1", "spoke", 126, person);
  await minutes(127);
  expect([made.rung.size, await stateOf(call)]).toEqual([1, "placing"]);
});

it.each<readonly [string, (id: string) => void]>([
  ["two of its calls may be it", (id) => void made.rung.set("another", { ...theirs(id) })],
  [
    "it has more than it shows",
    (id) => {
      for (let nth = 0; nth < 60; nth += 1)
        made.rung.set(`more-${String(nth)}`, { ...theirs(id), to: "+919810009999" });
    },
  ],
  ["it was to another number", (id) => void made.rung.set(id, { ...theirs(id), to: "+919810009999" })],
  ["it gives another reference back", (id) => void made.rung.set(id, { ...theirs(id), reference: "another.1" })],
  ["it was made at another time", (id) => void made.rung.set(id, { ...theirs(id), at: after(-5) })],
])("is not guessed at where %s: it is left to Care, and no other goes", async (_what, does) => {
  const { person, call } = await made.callDue();
  made.placing.answers = LOST;
  await minutes(0);
  made.placing.answers = "placed";
  const [id = ""] = made.rung.keys();
  does(id);
  const before = made.rung.size;
  await anotherDue(person);
  await minutes(3, 70);
  expect([made.rung.size, await stateOf(call), await isStopped(person)]).toEqual([before, "placing", false]);
});
const theirs = (id: string) => {
  const call = made.rung.get(id);
  if (call === undefined) throw new Error("nobody was rung");
  return call;
};

it.each([1, 2, 3, 4, 5, 6])("rings nobody twice who asked us not to, whatever is lost: seed %i", async (seed) => {
  const chance = chanceOf(seed);
  const people = [await made.callDue(), await made.callDue(), await made.callDue()].map(({ person }) => person);
  let at = 0;
  for (let step = 0; step < 14; step += 1) {
    const how = chance();
    made.placing.answers = how < 0.35 ? LOST : how < 0.6 ? ERROR : "placed";
    made.placing.isReferenceGiven = chance() < 0.5;
    const isDown = chance() < 0.5;
    const isUnread = chance() < 0.4;
    made.world.fails = (_method, path) =>
      (isDown && isListing(path)) || (isUnread && path.startsWith("/executions/")) ? "down" : null;
    const person = people[Math.floor(chance() * people.length)];
    if (person !== undefined && chance() < 0.6) await anotherDue(person);
    await minutes(at);
    at += 1 + Math.floor(chance() * 25);
    const numbers = [...made.rung.values()].map(({ to }) => to);
    expect(new Set(numbers).size, `step ${String(step)}: ${numbers.join(" ")}`).toBe(numbers.length);
  }
  made.world.fails = () => null;
  made.placing.answers = "placed";
  await minutes(at + 61, at + 64);
  expect(made.rung.size).toBe(people.length);
  for (const person of people) expect(await isStopped(person)).toBe(true);
});

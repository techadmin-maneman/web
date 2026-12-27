// Tries by a seeded chance: rung, rung twice, answered late or never, read by two jobs at once, and the draft changed,
// approved, discarded, retired and sent to the provider meanwhile. What must always be so of a try's one state, and of an
// approval, is looked at after every step, and at rest once a day has gone by. Every word is made up.

import { env } from "cloudflare:workers";
import { saidHash } from "../../../src/domain/calls/kind-tries.ts";
import type { PlacedTry } from "../../../src/providers/calling/index.ts";
import { chanceOf } from "./agents-by-chance.ts";
import { aKindToTry, ARJUN, beforeItIsApproved, DEMO, kindNow, MOBILE, NEHA, staffed } from "./trying-a-kind.ts";

const ARJUNS = "+919810004418";
const PHONES: Readonly<Record<string, string>> = { [NEHA]: MOBILE, [ARJUN]: ARJUNS };
const OPEN = ["placing", "calling"];
const NEXT: Readonly<Record<string, readonly string[]>> = {
  placing: ["placing", "calling", "not_placed", "scored", "not_scored", "nobody", "not_known"],
  calling: ["calling", "scored", "not_scored", "nobody", "not_known"],
};
const DAY = 24 * 60;
const FAILS = ["unreachable", "lost", "refused", "busy", "key_refused"] as const;

interface Row {
  readonly id: string;
  readonly caller_id: string;
  readonly staff: string;
  readonly state: string;
  readonly said: string;
  readonly score: number | null;
  readonly placed_at: string;
  readonly provider_call_id: string | null;
}
const rowsNow = async () => (await env.DB.prepare("SELECT * FROM call_tries").all<Row>()).results;
/** All a row holds but its version at the provider, which is let go where that is gone. */
const heldIn = (row: Row) => JSON.stringify({ ...row, agent_version: null });

/** Every write to a try already ended, noted by the database as it is made: two at once show as one from outside. */
const NOTED = [
  "CREATE TABLE ends_written_over (id TEXT, was TEXT, state TEXT)",
  `CREATE TRIGGER note_an_end_written_over AFTER UPDATE ON call_tries
   WHEN OLD.state NOT IN ('placing', 'calling') AND NEW.agent_version IS OLD.agent_version
   BEGIN INSERT INTO ends_written_over VALUES (OLD.id, OLD.state, NEW.state); END`,
];
const NOTED_NO_MORE = ["DROP TRIGGER IF EXISTS note_an_end_written_over", "DROP TABLE IF EXISTS ends_written_over"];
const does = (statements: readonly string[]) => env.DB.batch(statements.map((each) => env.DB.prepare(each)));

/** The tries that count now, worked out apart from the code that is tested. */
async function countsNow(): Promise<string[]> {
  const { live, draft } = await kindNow();
  const versions = [live, draft].flatMap((version) => (version === null ? [] : [version.shape]));
  const said = new Set(await Promise.all(versions.map(saidHash)));
  const last = new Map<string, Row>();
  for (const row of (await rowsNow()).filter((each) => each.state === "scored" && said.has(each.said))) {
    const of = `${row.caller_id} ${row.said}`;
    const before = last.get(of);
    if (before === undefined || `${row.placed_at} ${row.id}` > `${before.placed_at} ${before.id}`) last.set(of, row);
  }
  return [...last.values()].map(({ id }) => id).toSorted();
}

/** What the worlds came to, by name: one that never gets there proves nothing. */
export const reached = new Map<string, number>();
const reaches = (what: string) => reached.set(what, (reached.get(what) ?? 0) + 1);

/** All that went wrong in the world of a seed. */
export async function wrongIn(seed: number, steps = 40): Promise<string[]> {
  const chance = chanceOf(seed);
  const pick = <Item>(of: readonly Item[]): Item => of[Math.floor(chance() * of.length)] as Item;
  const { world } = await aKindToTry();
  await staffed(ARJUN, ARJUNS);
  await does([...NOTED_NO_MORE, ...NOTED]);
  const wrong: string[] = [];
  let clock = 0;
  let pressed = 0;
  /** What rang, by what we called it: the phone that never rang is not in it. */
  const rang = new Map<string, string>();
  const ended = new Map<string, string>();
  let before = new Map<string, Row>();
  /** What whoever approves has open, read some steps ago. */
  let seen = await countsNow();

  world.answers = (): PlacedTry => {
    const reference = world.rung.at(-1)?.reference ?? "";
    const id = `call-${String(world.rung.length)}`;
    const state = pick([
      ...(["placed", "placed", "placed", "placed", "placed", "placed", "placed", "unknown", "unknown"] as const),
      ...(["refused", "gone", "key_refused"] as const),
    ]);
    if (state === "placed" || (state === "unknown" && chance() < 0.6)) rang.set(reference, id);
    if (state === "placed") return { state, id };
    return state === "refused" ? { state, code: "400" } : { state };
  };
  world.found = () => {
    const id = rang.get(world.looked.at(-1)?.replace("find ", "") ?? "");
    return pick([id === undefined ? [] : [id], id === undefined ? [] : [id], null, ["somebody", "else"]]);
  };
  world.line.fails = () => (chance() < 0.02 ? pick(FAILS) : null);

  const ring = (id: string) =>
    world.ring(id, clock, { to: pick([NEHA, ARJUN]), caller: `demo_booking_${String(pick([1, 2]))}` });
  const press = () => ring(`try-${String((pressed += 1))}`);
  const minute = (late = 0) => world.minute(clock + late, pick([60, 60, 60, 1, 0]));
  const end = () => {
    const open = [...rang].filter(([, id]) => !ended.has(id));
    if (open.length === 0) return;
    const [reference, id] = pick(open);
    const result = pick(["done", "done", "done", "no_answer", "voicemail", "asked_not_to_be_called"] as const);
    const facts = pick(["yes", "partly", "no", "not_known"] as const);
    const asked = facts === "not_known" ? "not_known" : pick(["yes", "no"] as const);
    ended.set(id, reference);
    world.ends(id, {
      result,
      reference: pick([reference, reference, null]),
      scored: { lines: { asked, facts }, broken: pick([[], [], [0]]) },
    });
  };
  const change = () => world.change({ brief: pick(["Ask once.", "Ask twice.", "Ask one thing."]) }, clock);
  /** Approves by what was read before, or read now, and maybe with a try ending between its read and its write. */
  const approve = async () => {
    if ((await kindNow()).draft === null) await change();
    const { draft } = await kindNow();
    const given = chance() < 0.5 ? seen : await countsNow();
    // What counts by the draft is asked before it becomes the version on calls.
    let counted = await countsNow();
    const ends = async () => (end(), await minute(), (counted = await countsNow()));
    const db = chance() < 0.5 ? beforeItIsApproved(ends) : env.DB;
    const { outcome } = await world.approve(given, clock, NEHA, db);
    reaches(`approval ${outcome}`);
    if (outcome === "done" && draft !== null && String(counted) !== String(given))
      wrong.push(`approved by ${String(given)} where ${String(counted)} counted`);
  };
  const retire = () =>
    env.DB.prepare(
      "UPDATE call_kinds SET retired_at = iif(retired_at IS NULL, 'x', NULL), retired_by = iif(retired_by IS NULL, 'x', NULL) WHERE id = ?1",
    )
      .bind(DEMO)
      .run();
  const acts: Readonly<Record<string, () => unknown>> = {
    press,
    "press again": press,
    "two press": () => Promise.all([press(), press()]),
    "the same press": () => ring(`try-${String(pressed)}`),
    "one ends": end,
    "another ends": end,
    minute: () => minute(),
    // One a minute late reads what the first read, and one a day late gives up what it does.
    "two jobs as one ends": () => (end(), Promise.all([minute(), minute(pick([1, 10, DAY]))])),
    "a job as one is pressed": () => Promise.all([minute(), press()]),
    "the sync as one is pressed": () => Promise.all([world.sync(clock), press()]),
    change,
    approve,
    "approve again": approve,
    discard: () => world.discard(clock),
    retire,
    "calls on or off": () => (world.isOn = !world.isOn),
    "one is rung and ends": async () => {
      await press();
      end();
    },
    "read the tries": async () => (seen = await countsNow()),
  };

  const look = async (step: string) => {
    const rows = await rowsNow();
    for (const row of rows) {
      const was = before.get(row.id);
      if (was !== undefined && !OPEN.includes(was.state) && heldIn(was) !== heldIn(row))
        wrong.push(`${step}: ${row.id} was ${was.state} and changed`);
      if (was !== undefined && OPEN.includes(was.state) && NEXT[was.state]?.includes(row.state) !== true)
        wrong.push(`${step}: ${row.id} went from ${was.state} to ${row.state}`);
      const isTold = ["scored", "not_scored", "nobody"].includes(row.state);
      if (isTold && ended.get(row.provider_call_id ?? "") !== `try:${row.id}`)
        wrong.push(`${step}: ${row.id} is ${row.state} by a call that is not its own`);
      if (row.state === "not_placed" && rang.has(`try:${row.id}`)) wrong.push(`${step}: ${row.id} rang and says not`);
    }
    const references = world.rung.map(({ reference }) => reference);
    if (new Set(references).size !== references.length) wrong.push(`${step}: one was rung twice`);
    for (const phone of Object.keys(PHONES)) {
      const placed = rows
        .filter(({ staff, state }) => staff === phone && OPEN.includes(state))
        .map(({ placed_at: at }) => Date.parse(at))
        .toSorted((one, other) => one - other);
      if (placed.some((at, nth) => nth > 0 && at - (placed[nth - 1] ?? 0) < 15 * 60_000))
        wrong.push(`${step}: one phone has two open`);
    }
    before = new Map(rows.map((row) => [row.id, row]));
  };

  for (let step = 0; step < steps; step += 1) {
    const [name, act] = pick(Object.entries(acts));
    clock += pick([0, 1, 3, 9, 16, 16]);
    // Calls off, or the kind retired, is soon over: nothing much happens meanwhile.
    if (!world.isOn && chance() < 0.5) world.isOn = true;
    if ((await kindNow()).retired !== null && chance() < 0.5) await retire();
    await act();
    await look(`${String(step)} ${name}`);
  }
  // At rest: each is given up in its time, whatever the provider says, and nothing is open.
  const [isOn, last] = [chance() < 0.5, clock];
  world.isOn = isOn;
  for (const wait of [DAY, DAY + 1, DAY + 2]) {
    clock = last + wait;
    await world.minute(clock);
    await look(`${String(wait)} at rest`);
  }
  const rows = await rowsNow();
  for (const { state } of rows) reaches(state);
  const open = rows.filter(({ state }) => OPEN.includes(state));
  const { results: over } = await env.DB.prepare("SELECT * FROM ends_written_over").all();
  if (over.length > 0) wrong.push(`ends written over: ${JSON.stringify(over)}`);
  await does(NOTED_NO_MORE);
  if (open.length > 0) wrong.push(`at rest ${String(open.length)} are open`);
  return wrong;
}

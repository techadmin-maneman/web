// Bringing each kind's agent in step (src/domain/calls/keeping-agents.ts), with a provider that fails at any step. Every
// word is made up, and the simulation's chance is seeded.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { checkAgents } from "../../../src/domain/calls/checking-agents.ts";
import { agentRows, hashOf, keepAgents, wantedAgents } from "../../../src/domain/calls/keeping-agents.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { captureLogs, markDatabase, NOW } from "../basics.ts";
import { aFileTooLong, approve, heldAs, madeUpAgents, TOO_LONG } from "./made-up-agents.ts";

const DEMO = "demo_booking";
const run = (sql: string, ...values: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...values)
    .run();
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

let line: ReturnType<typeof madeUpAgents>;

const keep = (now = NOW, calls = 40) => {
  const budget = createCallBudget(calls);
  return keepAgents({ db: env.DB, keeper: line.keeper, budget, now, log: createLogger() });
};
const rowOf = async (kind: string) => (await agentRows(env.DB, "sparrow")).get(kind);
/** Whether the agent calls of a kind go by carries all it should, and nothing it should not. */
async function isInStep(kind: string): Promise<boolean> {
  const wanted = (await wantedAgents(env.DB)).find((each) => each.kind.id === kind);
  const row = await rowOf(kind);
  const agent = line.agents.get(row?.agent_id ?? "");
  if (wanted?.made.state !== "made" || row === undefined || agent === undefined) return false;
  const { words, results } = heldAs(wanted.made.spec);
  const same = JSON.stringify([...agent.results].toSorted()) === JSON.stringify([...results].toSorted());
  return row.live_hash === (await hashOf(line.keeper, wanted.made.spec)) && agent.live === words && same;
}

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  line = madeUpAgents();
  await aFileTooLong();
});

describe("an agent kept in step", () => {
  it("is made for each approved kind, one a run, and then nothing more is sent", async () => {
    for (const kind of [DEMO, "service_due"]) await approve(kind);
    expect(await keep()).toMatchObject({ kind: DEMO, state: "in_step" });
    expect(line.agents.size).toBe(1);
    expect(await keep()).toMatchObject({ kind: "service_due", state: "in_step" });
    expect([await isInStep(DEMO), await isInStep("service_due")]).toEqual([true, true]);
    line.asked.length = 0;
    expect(await keep()).toBeNull();
    expect(line.asked).toEqual([]);
  });

  it("is sent nothing by an approval that changes nothing it carries, and keeps the version", async () => {
    await approve(DEMO);
    await keep();
    line.asked.length = 0;
    await approve(DEMO, { low_below: 30 });
    expect(await keep()).toMatchObject({ state: "in_step" });
    expect(line.asked).toEqual([]);
    expect(await rowOf(DEMO)).toMatchObject({ kind_version: 3 });
    expect(await keep()).toBeNull();
  });

  it("moves only the agents that use a file, as its text changes", async () => {
    await run(
      `INSERT INTO library_items (id, name, name_key, role, revision, added_by, added_at, checked_at)
       VALUES ('voice', 'Voice', 'voice', 'script', 'r', 'neha', ?1, ?1)`,
      NOW.toISOString(),
    );
    const text = (version: number, words: string) =>
      run(
        `INSERT INTO library_versions (id, item_id, version, role, text, text_hash, set_at) VALUES (?1, 'voice', ?2, 'script', ?3, ?1, ?4)`,
        `voice-${String(version)}`,
        version,
        words,
        NOW.toISOString(),
      );
    await text(1, "Short turns.");
    await approve(DEMO, { library: ["voice"] });
    await approve("service_due");
    await keep();
    await keep();
    await run("UPDATE library_versions SET replaced_at = ?1", NOW.toISOString());
    await text(2, "Shorter turns.");
    expect(await keep()).toMatchObject({ kind: DEMO, state: "in_step" });
    expect(await keep()).toBeNull();
    expect(await isInStep(DEMO)).toBe(true);
  });

  it("goes on from the step it stopped at, and calls keep the words before", async () => {
    await approve(DEMO);
    await keep();
    const before = line.agents.get("agent-1")?.live;
    await approve(DEMO, { brief: "Ask about the week.", finds: [{ key: "well", name: "All well", type: "yes_no" }] });
    line.fails = (step) => (step === "live" ? "unreachable" : null);
    expect(await keep()).toMatchObject({ state: "unreachable" });
    expect(line.agents.get("agent-1")?.live).toBe(before);
    expect(line.asked).not.toContain("drop");
    line.fails = () => null;
    line.asked.length = 0;
    expect(await keep(later(14))).toBeNull();
    expect(await keep(later(15))).toMatchObject({ state: "in_step" });
    expect(line.asked).not.toContain("save");
    expect(line.asked).not.toContain("make");
    expect(await isInStep(DEMO)).toBe(true);
  });

  it("uses the one already made where its answer was lost", async () => {
    await approve(DEMO);
    line.fails = (step) => (step === "make" ? "lost" : null);
    await keep();
    expect(await rowOf(DEMO)).toMatchObject({ agent_id: null, live_version: null });
    line.fails = () => null;
    await keep(later(15));
    expect(line.agents.size).toBe(1);
    expect(await isInStep(DEMO)).toBe(true);
  });

  it("is one job's alone: a second at once leaves it, and one that died gives it up", async () => {
    await approve(DEMO);
    const both = await Promise.all([keep(), keep()]);
    expect(both.filter((kept) => kept?.state === "in_step")).toHaveLength(1);
    expect(line.agents.size).toBe(1);
    await approve(DEMO, { brief: "Another." });
    await run("UPDATE call_agents SET held_by = 'dead', held_until = ?1", later(5).toISOString());
    expect(await keep()).toBeNull();
    expect(await keep(later(5))).toMatchObject({ state: "in_step" });
  });

  it("says since when the provider can't be reached, and is well once it can", async () => {
    await approve(DEMO);
    line.fails = () => "unreachable";
    for (const minutes of [0, 15, 60])
      expect(await keep(later(minutes))).toEqual({
        kind: DEMO,
        state: "unreachable",
        isAnswered: false,
        since: NOW.toISOString(),
        // None of its words was live yet.
        waits: true,
      });
    line.fails = () => null;
    expect(await keep(later(75))).toMatchObject({ state: "in_step", since: null });
    expect(await rowOf(DEMO)).toMatchObject({ fault: null, fault_since: null, try_at: null, held_by: null });
  });

  it("is not sent again once refused, until what it carries changes, and holds up no other kind", async () => {
    await approve(DEMO);
    await approve("service_due");
    line.fails = (step) => (step === "save" ? "refused" : null);
    expect(await keep()).toMatchObject({ kind: DEMO, state: "refused" });
    line.fails = () => null;
    expect(await keep(later(60))).toMatchObject({ kind: "service_due", state: "in_step" });
    expect(await keep(later(600))).toBeNull();
    await approve(DEMO, { brief: "Said another way." });
    expect(await keep(later(601))).toMatchObject({ kind: DEMO, state: "in_step" });
  });

  it("is not sent words that are too long, and says by how much", async () => {
    await approve(DEMO);
    await keep();
    const before = line.agents.get("agent-1")?.live;
    line.asked.length = 0;
    await approve(DEMO, TOO_LONG);
    expect(await keep()).toMatchObject({ state: "too_long" });
    expect(Number((await rowOf(DEMO))?.fault_detail)).toBeGreaterThan(0);
    expect(line.asked).toEqual([]);
    expect(line.agents.get("agent-1")?.live).toBe(before);
    expect(await keep()).toBeNull();
    await approve(DEMO, { brief: "Short." });
    expect(await keep()).toMatchObject({ state: "in_step" });
    expect(await rowOf(DEMO)).toMatchObject({ fault: null, fault_detail: null });
  });

  it("is made again where it was deleted there", async () => {
    await approve(DEMO);
    await keep();
    line.agents.clear();
    await approve(DEMO, { brief: "Another." });
    expect(await keep()).toMatchObject({ state: "gone" });
    expect(await keep()).toMatchObject({ state: "in_step" });
    expect(await isInStep(DEMO)).toBe(true);
  });

  it("stops where a minute's outside calls run out, and goes on in the next", async () => {
    await approve(DEMO);
    const states: (string | undefined)[] = [];
    while (states.at(-1) !== "in_step" && states.length < 20) states.push((await keep(NOW, 3))?.state);
    expect(states.length).toBeGreaterThan(2);
    expect(states.at(-1)).toBe("in_step");
    expect(line.agents.size).toBe(1);
    expect(await isInStep(DEMO)).toBe(true);
  });
});

describe("the daily look", () => {
  const check = async (now = NOW) => {
    const budget = createCallBudget(40);
    return (await checkAgents({ db: env.DB, keeper: line.keeper, budget, now, log: createLogger() })).found;
  };
  const edits = () => env.DB.prepare("SELECT kind_id, edits, parts, put_back_at FROM call_agent_edits").first();

  it("finds nothing where nobody touched them", async () => {
    await approve(DEMO);
    await keep();
    expect(await check()).toEqual([]);
    expect(await keep()).toBeNull();
  });

  it("puts back what was changed there, and keeps what it said to read", async () => {
    await approve(DEMO);
    await keep();
    const agent = line.agents.get("agent-1");
    if (agent !== undefined) agent.live = "Said by somebody else";
    agent?.results.set("extra", "somebody's");
    expect(await check()).toEqual([{ kind: DEMO, found: "edited" }]);
    expect(await edits()).toEqual({
      kind_id: DEMO,
      edits: JSON.stringify([
        { part: "words", now: "Said by somebody else" },
        { part: "extra", now: "" },
      ]),
      parts: JSON.stringify([{ part: "other", now: "" }]),
      put_back_at: expect.any(String) as string,
    });
    expect([agent?.live, agent?.results.size]).not.toContain("Said by somebody else");
    expect(agent?.results.has("extra")).toBe(false);
    expect(await keep(later(5))).toBeNull();
    expect(await isInStep(DEMO)).toBe(true);
    expect(await check()).toEqual([]);
  });

  it("keeps nothing of a change where the agent could not be marked, and finds it again", async () => {
    await approve(DEMO);
    await keep();
    const agent = line.agents.get("agent-1");
    if (agent !== undefined) agent.live = "Said by somebody else";
    await run("UPDATE call_agents SET held_by = 'a-job', held_until = ?1", later(10).toISOString());
    expect(await check()).toEqual([]);
    expect(await edits()).toBeNull();
    expect(await check(later(11))).toEqual([{ kind: DEMO, found: "edited" }]);
  });

  it("does not take one still to be updated for one changed there", async () => {
    await approve(DEMO);
    await keep();
    await approve(DEMO, { brief: "Another." });
    expect(await check()).toEqual([]);
    expect(await edits()).toBeNull();
  });

  it("has one deleted there made again, its calls waiting till then", async () => {
    await approve(DEMO);
    await keep();
    line.agents.clear();
    expect(await check()).toEqual([{ kind: DEMO, found: "gone" }]);
    expect(await rowOf(DEMO)).toMatchObject({ agent_id: null, live_version: null });
    await keep();
    expect(await isInStep(DEMO)).toBe(true);
  });

  it("deletes a second of ours, and never one of a kind that is not ours", async () => {
    await approve(DEMO);
    await keep();
    const other = { live: "", versions: new Map<string, string>(), results: new Map<string, string>() };
    line.agents.set("second", { ...other, kind: DEMO });
    line.agents.set("stranger", { ...other, kind: "somebody_elses" });
    expect(await check()).toEqual([{ kind: DEMO, found: "twice" }]);
    expect([...line.agents.keys()]).toEqual(["agent-1", "stranger"]);
  });

  it("keeps a retired kind's agent 30 days, used again if it comes back, then deletes it", async () => {
    await approve(DEMO);
    await keep();
    const day = 24 * 60;
    await run("UPDATE call_kinds SET retired_by = 'neha', retired_at = ?2 WHERE id = ?1", DEMO, NOW.toISOString());
    await check(later(29 * day));
    expect(line.agents.size).toBe(1);
    await check(later(30 * day));
    expect(line.agents.size).toBe(0);
    await run("UPDATE call_kinds SET retired_by = NULL, retired_at = NULL WHERE id = ?1", DEMO);
    expect(await keep(later(31 * day))).toMatchObject({ state: "in_step" });
    expect(await isInStep(DEMO)).toBe(true);
  });
});

describe("a minute's outside calls", () => {
  it("is well under them for one kind's whole change, and leaves the rest to the calls", async () => {
    // As many answers and lines as the fullest of the five kinds has.
    const finds = ["a", "b", "c", "d", "e"].map((key) => ({ key, name: key, type: "yes_no" }));
    await approve(DEMO, { finds });
    await approve("service_due", { finds });
    const budget = createCallBudget(40);
    await keepAgents({ db: env.DB, keeper: line.keeper, budget, now: NOW, log: createLogger() });
    expect(line.agents.size).toBe(1);
    // List, make, save, look, five answers and live: its scorecard, one reading each, is up to eight more at the provider.
    expect(budget.left()).toBe(30);
  });
});

/** The same chances each time for a seed. */
function chanceOf(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 2 ** 32;
  };
}

it.each([1, 2, 3, 4, 5, 6])(
  "ends in step whatever failed on the way, with nothing half changed (seed %i)",
  async (seed) => {
    const chance = chanceOf(seed);
    const kinds = [DEMO, "service_due"];
    for (const kind of kinds) await approve(kind);
    const approved = new Set<string>();
    const note = async () => {
      for (const { made } of await wantedAgents(env.DB))
        if (made.state === "made") approved.add(heldAs(made.spec).words);
    };
    await note();
    const failures = ["unreachable", "lost", "busy"] as const;
    line.fails = () => (chance() < 0.25 ? (failures[Math.floor(chance() * 3)] ?? null) : null);
    let minute = 0;
    for (let step = 0; step < 40; step += 1) {
      minute += 1 + Math.floor(chance() * 20);
      if (chance() < 0.2) {
        const finds = [{ key: `find_${String(step % 3)}`, name: "Made up", type: "yes_no" }];
        await approve(kinds[Math.floor(chance() * 2)] ?? DEMO, { brief: `Brief ${String(step)}`, finds });
        await note();
      }
      await Promise.all(chance() < 0.3 ? [keep(later(minute)), keep(later(minute))] : [keep(later(minute), 6)]);
      // No call ever goes by words nobody approved.
      for (const { live } of line.agents.values()) expect(approved).toContain(live);
    }
    line.fails = () => null;
    for (let step = 0; step < 6; step += 1) await keep(later(minute + 20 * (step + 1)));
    for (const kind of kinds) expect(await isInStep(kind)).toBe(true);
  },
);

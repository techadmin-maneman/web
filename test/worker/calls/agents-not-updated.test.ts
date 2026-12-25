// The daily look at the agent of a kind whose newest words were refused, or are too long: its calls go by the words
// before, so what somebody did to those at the provider is found and put right all the same. Our real adapter, against the
// provider as its documentation has it (./documented-bolna.ts). Everyone and every word in it is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { agentStandings, changedOutside, tryAgentAgain } from "../../../src/domain/calls/agent-standing.ts";
import { listCallKinds } from "../../../src/domain/calls/call-kinds.ts";
import { checkAgents } from "../../../src/domain/calls/checking-agents.ts";
import { agentRows, keepAgents } from "../../../src/domain/calls/keeping-agents.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { AGENT_WORDS_AT_MOST } from "../../../src/policy/call-agents.ts";
import { CALL_AGENT_JOBS } from "../../../src/scheduled/call-agent-jobs.ts";
import type { CronContext } from "../../../src/scheduled/cron.ts";
import { captureLogs, markDatabase, NOW } from "../basics.ts";
import { documentedBolna, type DocumentedBolna } from "./documented-bolna.ts";
import { aFileTooLong, approve, TOO_LONG } from "./made-up-agents.ts";

const DEMO = "demo_booking";
const DAY = 24 * 60;
const FIRST = "First words.";
let world: DocumentedBolna;
let clock = 0;
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const run = (sql: string, ...values: (string | number)[]) =>
  env.DB.prepare(sql)
    .bind(...values)
    .run();

const keeping = (calls = 40) => ({
  db: env.DB,
  keeper: world.keeper,
  budget: createCallBudget(calls),
  now: later(clock),
  log: createLogger(),
});
const keep = (minutes = 5) => {
  clock += minutes;
  return keepAgents(keeping());
};
const check = (minutes = DAY, calls = 40) => {
  clock += minutes;
  return checkAgents(keeping(calls));
};
const row = async () => (await agentRows(env.DB, "bolna")).get(DEMO);
const standing = async () => (await agentStandings(env.DB, world.keeper)).get(DEMO);
const outside = async () =>
  (await changedOutside(env.DB, { provider: "bolna", kinds: await listCallKinds(env.DB), now: later(clock) })).get(
    DEMO,
  );
const agent = () => {
  const [first] = world.agents.values();
  if (first === undefined) throw new Error("there is no agent");
  return first;
};
/** What a call of the version we keep as live is told. */
const saidOnCalls = async () => JSON.stringify(agent().versions.get((await row())?.live_version ?? ""));
const asked = (category: string) => agent().categories.find(({ name }) => name === category)?.questions ?? [];
const drop = (category: string) => {
  agent().categories = agent().categories.filter(({ name }) => name !== category);
};
const edited = { found: [{ kind: DEMO, found: "edited" }], left: null };

type Why = "refused" | "too_long";
/** A kind in step on its first words, whose next ones the provider would not have, or are too long. */
async function waiting(why: Why, first: Readonly<Record<string, unknown>> = {}): Promise<void> {
  await approve(DEMO, { brief: FIRST, ...first });
  await keep(0);
  await approve(DEMO, why === "too_long" ? TOO_LONG : { brief: "Second words." }, later(clock));
  world.fails = (_method, path) => (path.endsWith("/versions") ? "refused" : null);
  expect(await keep()).toMatchObject({ state: why });
  world.fails = () => null;
}

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  clock = 0;
  world = documentedBolna();
  await aFileTooLong();
});

describe.each<Why>(["refused", "too_long"])("an agent whose newest words are %s", (why) => {
  it("is asked again of a wish not to be called, once somebody took that out", async () => {
    await waiting(why);
    drop("result");
    expect(await check()).toEqual(edited);
    expect(asked("result").map(({ name }) => name)).toEqual(["result"]);
    expect(await standing()).toMatchObject({ state: "not_updated", fault: { why } });
    expect(await check()).toEqual({ found: [], left: null });
  });

  it("has its words before put back, told of, and waits as it did", async () => {
    await waiting(why);
    world.liveOf(agent()).agent_config.agent_welcome_message = "By hand";
    expect(await check()).toEqual(edited);
    expect(await saidOnCalls()).not.toContain("By hand");
    expect(await saidOnCalls()).toContain(FIRST);
    expect(agent().current).toBe((await row())?.live_version);
    expect(await outside()).toMatchObject({
      put_back: later(clock).toISOString(),
      parts: [{ part: "opening_hi", now: "By hand" }],
    });
    expect(await standing()).toMatchObject({ state: "not_updated", fault: { why } });
    expect(await keep()).toBeNull();
    expect(await check()).toEqual({ found: [], left: null });
  });

  it("has nothing sent where nobody changed it", async () => {
    await waiting(why, { never: ["Said a price"] });
    world.asked.length = 0;
    expect(await check()).toEqual({ found: [], left: null });
    expect(world.asked.filter((each) => !each.startsWith("GET"))).toEqual([`PATCH /v3/agent/${agent().id}`]);
  });

  it("has its version sent again where that alone was deleted, and its calls go on", async () => {
    await waiting(why);
    await run("UPDATE call_agents SET live_version = NULL");
    expect(await check()).toEqual({ found: [{ kind: DEMO, found: "gone" }], left: null });
    expect(await saidOnCalls()).toContain(FIRST);
  });

  it("goes on where putting it back stopped half way, and keeps what was changed once", async () => {
    await waiting(why);
    drop("result");
    world.liveOf(agent()).agent_config.agent_welcome_message = "By hand";
    world.fails = (_method, path) => (path.endsWith("set_current") ? "down" : null);
    expect(await check()).toEqual({ ...edited, left: "unreachable" });
    // The question that hears a wish is back first, and calls name the version, so they are on ours.
    expect(asked("result")).toHaveLength(1);
    expect(await saidOnCalls()).not.toContain("By hand");
    world.fails = () => null;
    expect(await check(60)).toEqual(edited);
    expect(agent().current).toBe((await row())?.live_version);
    const { results } = await env.DB.prepare("SELECT put_back_at FROM call_agent_edits").all();
    expect(results).toEqual([{ put_back_at: later(clock).toISOString() }]);
  });

  it("has its questions put back, and its words left, where we can't tell what they were", async () => {
    await waiting(why);
    await run("UPDATE call_agents SET live_hash = 'of a release before'");
    drop("result");
    world.liveOf(agent()).agent_config.agent_welcome_message = "By hand";
    expect(await check()).toEqual(edited);
    expect(asked("result")).toHaveLength(1);
    expect(await saidOnCalls()).toContain("By hand");
  });

  it("is brought in step by the words that mend it", async () => {
    await waiting(why);
    world.liveOf(agent()).agent_config.agent_welcome_message = "By hand";
    await check();
    await approve(DEMO, { brief: "Third words." }, later(clock));
    expect(await keep()).toMatchObject({ state: "in_step" });
    expect(await saidOnCalls()).toContain("Third words.");
    expect(await check()).toEqual({ found: [], left: null });
  });
});

it("knows the words before by the files as they were, though one was replaced since", async () => {
  const at = NOW.toISOString();
  await run(
    `INSERT INTO library_items (id, name, name_key, role, revision, added_by, added_at, checked_at)
     VALUES ('tone', 'tone', 'tone', 'tone', 'r', 'neha', ?1, ?1)`,
    at,
  );
  const text = (version: number, words: string, set: string) =>
    run(
      `INSERT INTO library_versions (id, item_id, version, role, text, text_hash, set_at) VALUES (?1, 'tone', ?2, 'tone', ?3, ?1, ?4)`,
      ...[`tone-${String(version)}`, version, words, set],
    );
  await text(1, "Short turns.", at);
  await approve(DEMO, { brief: FIRST, library: ["tone"] });
  await keep(0);
  const since = later(3).toISOString();
  await run("UPDATE library_versions SET replaced_at = ?1", since);
  await text(2, "a".repeat(AGENT_WORDS_AT_MOST), since);
  expect(await keep()).toMatchObject({ state: "too_long" });
  world.liveOf(agent()).agent_config.agent_welcome_message = "By hand";
  expect(await check()).toEqual(edited);
  expect(await saidOnCalls()).toContain("Short turns.");
  expect(await saidOnCalls()).not.toContain("By hand");
});

it("sends the newest words afresh on Try again, though somebody changed the version saved for them", async () => {
  await approve(DEMO, { brief: FIRST });
  await keep(0);
  await approve(DEMO, { brief: "Second words.", never: ["Sold them something"] }, later(clock));
  world.fails = (_method, path) => (path === "/dispositions/" ? "refused" : null);
  expect(await keep()).toMatchObject({ state: "refused" });
  world.fails = () => null;
  for (const body of agent().versions.values()) body.agent_config.agent_welcome_message = "By hand";
  expect(await check()).toEqual(edited);
  const again = { actor: { kind: "staff", id: "neha" }, requestId: "again", now: later(clock) };
  await tryAgentAgain(env.DB, { id: DEMO, team: "growth", provider: "bolna" }, again as never);
  expect(await keep()).toMatchObject({ state: "in_step" });
  expect(await saidOnCalls()).toContain("Second words.");
  expect(await saidOnCalls()).not.toContain("By hand");
});

it("is up to date where only the questions of the words before could not be taken out, and is held against its newest", async () => {
  await approve(DEMO, { brief: FIRST, never: ["Said a price"] });
  await keep(0);
  await approve(DEMO, { brief: "Second words.", never: [] }, later(clock));
  world.fails = (method) => (method === "DELETE" ? "refused" : null);
  expect(await keep()).toMatchObject({ state: "in_step", isAnswered: false });
  expect(await standing()).toMatchObject({ state: "up_to_date", fault: null });
  world.fails = () => null;
  expect(await check()).toEqual({ found: [], left: null });
  world.liveOf(agent()).agent_config.agent_welcome_message = "By hand";
  expect(await check()).toEqual(edited);
  expect(await saidOnCalls()).toContain("Second words.");
  expect(await saidOnCalls()).not.toContain("By hand");
});

it("tells of words changed outside until ours are back, though the kind is changed meanwhile", async () => {
  await approve(DEMO, { brief: FIRST });
  await keep(0);
  world.liveOf(agent()).agent_config.agent_welcome_message = "By hand";
  world.fails = (_method, path) => (path.endsWith("/versions") ? "refused" : null);
  expect(await check()).toMatchObject({ found: [{ found: "edited" }, { found: "refused" }], left: null });
  await approve(DEMO, TOO_LONG, later(clock));
  expect(await keep()).toMatchObject({ state: "too_long" });
  clock += 8 * DAY;
  expect(await outside()).toMatchObject({ put_back: null });
  world.fails = () => null;
  await approve(DEMO, { brief: "Second words." }, later(clock));
  expect(await keep()).toMatchObject({ state: "in_step" });
  expect(await outside()).toBeUndefined();
});

describe("a step of the look the provider refuses", () => {
  const alertOnce = vi.fn((_alert: { readonly key: string }) => Promise.resolve());
  const morning = () => {
    clock += DAY;
    const context = {
      env,
      deps: { callAgents: world.keeper, now: () => later(clock), alertOnce, resolveAlert: () => Promise.resolve() },
      log: createLogger(),
      budget: createCallBudget(40),
      slot: { start: later(clock - 90) },
    };
    return CALL_AGENT_JOBS.find(({ name }) => name === "call_agents_check")?.run(context as unknown as CronContext);
  };
  beforeEach(() => {
    alertOnce.mockClear();
  });

  it.each<readonly [string, string, RegExp]>([
    ["its webhook cleared", "PATCH", /^\/v3\/agent\//],
    ["the agent read", "GET", /^\/v3\/agent\//],
    ["its questions read", "GET", /extraction-categories$/],
  ])("is told of as refused and not as an outage, and the look is done: %s", async (_what, method, path) => {
    await approve(DEMO, { brief: FIRST });
    await keep(0);
    world.fails = (by, at) => (by === method && path.test(at) ? "refused" : null);
    expect(await morning()).toBeUndefined();
    expect(alertOnce.mock.calls.map(([{ key }]) => key)).toEqual([`call_agent_look_refused:${DEMO}`]);
    expect((await row())?.looked_at).toBe(later(clock).toISOString());
  });

  it("is told of beside what was found, where the words before are not taken back", async () => {
    await waiting("too_long");
    world.liveOf(agent()).agent_config.agent_welcome_message = "By hand";
    world.fails = (_method, path) => (path.endsWith("/versions") ? "refused" : null);
    expect(await morning()).toBeUndefined();
    expect(alertOnce.mock.calls.map(([{ key }]) => key)).toEqual([
      `call_agent_found:${DEMO}`,
      `call_agent_look_refused:${DEMO}`,
    ]);
    expect(await outside()).toMatchObject({ put_back: null });
  });
});

it("takes no change of ours for somebody's, where the job that makes it stops as the agent is read", async () => {
  await approve(DEMO, { brief: FIRST });
  await keep(0);
  const { keeper } = world;
  const read = keeper.edited.bind(keeper);
  keeper.edited = async (id, spec) => {
    keeper.edited = read;
    await approve(DEMO, { brief: "Second words." }, later(clock));
    // Its words are live, and then the provider is busy.
    let isLive = false;
    world.fails = (_method, path) => {
      if (path.endsWith("set_current")) {
        isLive = true;
        return "lost";
      }
      return isLive ? "busy" : null;
    };
    await keep(0);
    world.fails = () => null;
    return read(id, spec);
  };
  expect(await check()).toEqual({ found: [], left: "later" });
  expect((await env.DB.prepare("SELECT id FROM call_agent_edits").all()).results).toEqual([]);
  expect(await keep(20)).toMatchObject({ state: "in_step" });
});

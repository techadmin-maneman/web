// What goes wrong with an agent at the provider, and how it is put right: our real adapter, against the provider as its
// documentation has it (./documented-bolna.ts). Everyone and every word in it is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { agentStandings, changedOutside, tryAgentAgain } from "../../../src/domain/calls/agent-standing.ts";
import { listCallKinds } from "../../../src/domain/calls/call-kinds.ts";
import { checkAgents } from "../../../src/domain/calls/checking-agents.ts";
import { agentRows, keepAgents } from "../../../src/domain/calls/keeping-agents.ts";
import { createCallBudget, type CallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { AGENT_WORDS_AT_MOST } from "../../../src/policy/call-agents.ts";
import { kindRefusal } from "../../../src/policy/call-kind-words.ts";
import { CALL_AGENT_JOBS } from "../../../src/scheduled/call-agent-jobs.ts";
import type { CronContext } from "../../../src/scheduled/cron.ts";
import { STILL_RUNNING } from "../../../src/scheduled/schedule.ts";
import { captureLogs, markDatabase, NOW } from "../basics.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { documentedBolna, type DocumentedBolna } from "./documented-bolna.ts";
import { approve } from "./made-up-agents.ts";

const DEMO = "demo_booking";
const DAY = 24 * 60;
const TOO_LONG = "a".repeat(AGENT_WORDS_AT_MOST);
let world: DocumentedBolna;
let clock = 0;
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const run = (sql: string, ...values: (string | number)[]) =>
  env.DB.prepare(sql)
    .bind(...values)
    .run();

const alertOnce = vi.fn((_alert: { readonly key: string }) => Promise.resolve());
const resolveAlert = vi.fn((..._keys: string[]) => Promise.resolve());
const told = () => alertOnce.mock.calls.map(([{ key }]) => key);

const keeping = (calls = 40) => ({
  db: env.DB,
  keeper: world.keeper,
  budget: createCallBudget(calls),
  now: later(clock),
  log: createLogger(),
});
const keep = (minutes = 0) => {
  clock += minutes;
  return keepAgents(keeping());
};
const check = (minutes = 0, calls = 40, since: Date | null = null) => {
  clock += minutes;
  return checkAgents(keeping(calls), since);
};
/** A run of the job that brings agents in step, or of the daily one, whose slot began so many minutes before. */
const job = (
  name: "call_agents" | "call_agents_check",
  minutes = 0,
  { begun = 52, budget = createCallBudget(40) }: { begun?: number; budget?: CallBudget } = {},
) => {
  clock += minutes;
  const deps = { calling: null, callAgents: world.keeper, now: () => later(clock), alertOnce, resolveAlert };
  const context = {
    env,
    deps,
    log: createLogger(),
    budget,
    slot: { start: later(clock - begun) },
  };
  return CALL_AGENT_JOBS.find((each) => each.name === name)?.run(context as unknown as CronContext);
};
const row = async (kind = DEMO) => (await agentRows(env.DB, "bolna")).get(kind);
const standing = async () => (await agentStandings(env.DB, world.keeper)).get(DEMO);
const agent = () => {
  const [first] = world.agents.values();
  if (first === undefined) throw new Error("there is no agent");
  return first;
};
const live = () => world.liveOf(agent());
/** What a call of the version kept as live is told. */
const saidOnCalls = async () =>
  JSON.stringify(agent().versions.get((await row())?.live_version ?? "")?.composition_by_language);
const questions = () => agent().categories.flatMap(({ questions: all }) => all.map(({ question }) => question));
const tryAgain = () =>
  tryAgentAgain(env.DB, { id: DEMO, team: "growth", provider: "bolna" }, {
    actor: { kind: "staff", id: "neha" },
    requestId: "again",
    now: later(clock),
  } as never);

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  clock = 0;
  vi.clearAllMocks();
  world = documentedBolna();
});

it("is in step after one run, and quiet from then on", async () => {
  await approve(DEMO);
  expect(await keep()).toMatchObject({ state: "in_step" });
  world.asked.length = 0;
  expect(await keep()).toBeNull();
  expect(world.asked).toEqual([]);
  expect(await check()).toEqual({ found: [], left: null });
});

it("has the first name in a brief as what each call brings, and reads it back as we write it", async () => {
  const brief = "Greet {{1}} by name, then ask about the week.";
  expect(kindRefusal({ brief })).toBeNull();
  await approve(DEMO, { brief });
  await keep();
  const said = JSON.stringify(live().composition_by_language.en);
  expect(said).toContain(
    'Greet "},{"type":"variable","scope":"execution","name":"first_name"},{"type":"text","text":" by',
  );
  for (const blocks of Object.values(live().composition_by_language))
    for (const block of blocks) if (block.text !== undefined) block.text = block.text.replace("the week", "the month");
  await check(DAY);
  const changed = await changedOutside(env.DB, {
    provider: "bolna",
    kinds: await listCallKinds(env.DB),
    now: later(clock),
  });
  expect(changed.get(DEMO)?.parts).toEqual([{ part: "brief", now: "Greet {{1}} by name, then ask about the month." }]);
});

describe("one deleted at the provider", () => {
  it.each(["refused", "too_long"])("is told of and made again while its last change is %s", async (why) => {
    await approve(DEMO);
    await keep();
    await approve(DEMO, { brief: why === "too_long" ? TOO_LONG : "Refused." });
    world.fails = (_method, path) => (path.endsWith("/versions") ? "refused" : null);
    expect(await keep(5)).toMatchObject({ state: why });
    world.agents.clear();
    world.fails = () => null;
    await job("call_agents_check", DAY);
    expect(told()).toEqual([`call_agent_found:${DEMO}`]);
    expect(await row()).toMatchObject({ agent_id: null, live_version: null });
    await approve(DEMO, { brief: "Said another way." });
    expect(await keep(5)).toMatchObject({ state: "in_step" });
    expect(await standing()).toMatchObject({ state: "up_to_date" });
  });

  it("is known for gone where a change is half made, though what it answers reads as a refusal", async () => {
    await approve(DEMO);
    await keep();
    await approve(DEMO, { brief: "Second." });
    world.fails = (_method, path) => (path.endsWith("set_current") ? "down" : null);
    await keep(5);
    world.fails = () => null;
    world.agents.clear();
    expect(await keep(20)).toMatchObject({ state: "gone" });
    expect(await keep(5)).toMatchObject({ state: "in_step" });
    expect(await saidOnCalls()).toContain("Second.");
  });

  it("is a refusal still where the agent is there, and Try again sends it", async () => {
    await approve(DEMO);
    world.fails = (_method, path) => (path === "/dispositions/" ? "refused" : null);
    expect(await keep()).toMatchObject({ state: "refused" });
    world.fails = () => null;
    expect(await tryAgain()).toEqual({ outcome: "done" });
    expect(await keep(5)).toMatchObject({ state: "in_step" });
  });

  it("has the version calls go by sent again where that alone was deleted", async () => {
    await approve(DEMO);
    await keep();
    await run("UPDATE call_agents SET live_version = NULL");
    expect(await standing()).toMatchObject({ state: "getting_ready", waits: true });
    expect(await keep(5)).toBeNull();
    expect(await check(DAY)).toEqual({ found: [{ kind: DEMO, found: "gone" }], left: null });
    expect(await keep(5)).toMatchObject({ state: "in_step" });
    expect([(await row())?.live_version, world.agents.size]).toEqual([agent().current, 1]);
  });

  it("is quietly forgotten of a retired kind, and made again only if that comes back", async () => {
    await approve(DEMO);
    await keep();
    await run("UPDATE call_kinds SET retired_by = 'neha', retired_at = ?2 WHERE id = ?1", DEMO, later(0).toISOString());
    world.agents.clear();
    expect(await check(DAY)).toEqual({ found: [], left: null });
    expect(await row()).toMatchObject({ agent_id: null });
    await run("UPDATE call_kinds SET retired_by = NULL, retired_at = NULL WHERE id = ?1", DEMO);
    expect(await keep(5)).toMatchObject({ state: "in_step" });
  });

  it("leaves none behind of a kind retired before the one whose answer was lost was found", async () => {
    await approve(DEMO);
    world.fails = (method, path) => (method === "POST" && path === "/v3/agent" ? "lost" : null);
    await keep();
    world.fails = () => null;
    await run("UPDATE call_kinds SET retired_by = 'neha', retired_at = ?2 WHERE id = ?1", DEMO, later(0).toISOString());
    await check(29 * DAY);
    expect(world.agents.size).toBe(1);
    expect(await check(DAY)).toEqual({ found: [], left: null });
    expect(world.agents.size).toBe(0);
  });
});

describe("what is added at the provider, that we never sent", () => {
  const RULES = { min_duration_s: 60, skip_voicemail: true, parent_disposition_id: "another", match_mode: "in" };
  const config = () => live().agent_config;
  const tools = () => {
    const [task] = config().tasks;
    if (task === undefined) throw new Error("it has no task");
    return task.tools_config;
  };
  const result = () => agent().categories.find(({ name }) => name === "result");

  it.each<readonly [string, () => unknown]>([
    ["a tool it may use", () => (tools().api_tools = { tools: [{ name: "transfer_call" }], tools_params: {} })],
    ["another way to talk", () => (tools().s2s = { provider: "openai" })],
    ["where it looks people up", () => (config().ingest_source_config = { source_type: "api", source_url: "x" })],
    ["a third language to speak", () => (tools().multilingual_config.languages.ta = { welcome_message: "Said" })],
    ["a prompt in a third language", () => (live().composition_by_language.ta = [{ type: "text", text: "Said" }])],
    ...Object.entries(RULES).map(
      ([rule, set]) =>
        [`a rule that skips calls, ${rule}`, () => Object.assign(result()?.rules ?? {}, { [rule]: set })] as const,
    ),
  ])("is seen, and taken out: %s", async (_what, add) => {
    await approve(DEMO);
    await keep();
    add();
    expect(await check(DAY)).toEqual({ found: [{ kind: DEMO, found: "edited" }], left: null });
    expect(await keep(5)).toMatchObject({ state: "in_step" });
    expect(await check(DAY)).toEqual({ found: [], left: null });
  });

  it("is not one that is there and empty", async () => {
    await approve(DEMO);
    await keep();
    Object.assign(tools(), { api_tools: { tools: [], tools_params: {} } });
    config().ingest_source_config = { source_type: null };
    expect(await check(DAY)).toEqual({ found: [], left: null });
  });
});

describe("the questions of the words before", () => {
  const PERSON = "55555555-5555-4555-8555-5555555555c9";
  const BEFORE = { never: ["Said a price", "Claimed a cure"] };
  const AFTER = { never: ["Claimed to be a person", "Claimed a cure"] };
  /** A call that rings, on the version of the kind live now. */
  async function rings() {
    await insertPerson(PERSON, "+919810000077", "Karan Bhatia");
    await run(
      `INSERT INTO calls (id, person_id, flow_id, flow_step, flow_version, state, tries, tries_most, due_at, placed_at,
         provider, provider_call_id, kind_id, kind_version, created_at)
       SELECT 'rings', ?1, 'credits', 'first', 1, 'placed', 1, 2, ?2, ?2, 'bolna', 'exec-1', ?3, kind_version, ?2
       FROM call_agents`,
      PERSON,
      later(clock).toISOString(),
      DEMO,
    );
  }
  const asks = (rule: string) => questions().filter((question) => question.includes(rule)).length;

  it("stay beside the new until no call that went on them is open, and are then taken out", async () => {
    await approve(DEMO, BEFORE);
    await keep();
    await rings();
    await approve(DEMO, AFTER);
    expect(await keep(5)).toMatchObject({ state: "in_step" });
    expect([asks("Said a price"), asks("Claimed to be a person"), asks("Claimed a cure")]).toEqual([1, 1, 1]);
    expect(await standing()).toMatchObject({ state: "up_to_date" });
    // Nobody changed anything there, and nothing is sent for them while the call is open.
    expect(await check()).toEqual({ found: [], left: null });
    world.asked.length = 0;
    expect(await keep(5)).toBeNull();
    expect(world.asked).toEqual([]);
    await run("UPDATE calls SET state = 'ended', result = 'done'");
    world.fails = (method) => (method === "DELETE" ? "refused" : null);
    await keep(5);
    // Its words are in step, so this is no fault to tell of, and it is tried again later.
    expect(await standing()).toMatchObject({ state: "up_to_date", fault: null });
    world.fails = () => null;
    expect(await keep(5)).toBeNull();
    expect(await keep(10)).toMatchObject({ state: "in_step" });
    expect([asks("Said a price"), asks("Claimed to be a person"), asks("Claimed a cure")]).toEqual([0, 1, 1]);
    expect(await keep(20)).toBeNull();
  });

  it("leave an outage told of open, where taking them out fails or nothing was asked of the provider", async () => {
    await approve(DEMO, BEFORE);
    await keep();
    await rings();
    await approve(DEMO, AFTER);
    await keep(5);
    await run("UPDATE calls SET state = 'ended', result = 'done'");
    world.fails = () => "down";
    await job("call_agents", 5);
    expect(resolveAlert).toHaveBeenLastCalledWith(`call_agent_not_updated:${DEMO}`);
    await approve(DEMO, AFTER);
    await job("call_agents", 5);
    expect(resolveAlert).toHaveBeenLastCalledWith(`call_agent_not_updated:${DEMO}`);
    world.fails = () => null;
    await job("call_agents", 15);
    expect(resolveAlert).toHaveBeenLastCalledWith(
      `call_agent_not_updated:${DEMO}`,
      "call_agents_unreachable",
      "call_agents_key",
    );
  });

  it("stay while the new words cannot be made live, as every call goes by the words before", async () => {
    await approve(DEMO, BEFORE);
    await keep();
    await approve(DEMO, AFTER);
    world.fails = (_method, path) => (path.endsWith("set_current") ? "down" : null);
    await keep(5);
    expect([asks("Said a price"), asks("Claimed to be a person")]).toEqual([1, 1]);
  });

  it("are taken out at once where no call is open, and do not wait past three days for one never told of", async () => {
    await approve(DEMO, BEFORE);
    await keep();
    await rings();
    await approve(DEMO, AFTER);
    await keep(5);
    expect(await keep(3 * DAY)).toMatchObject({ state: "in_step" });
    expect(asks("Said a price")).toBe(0);
    await approve(DEMO, BEFORE);
    await keep(5);
    expect([asks("Said a price"), asks("Claimed to be a person")]).toEqual([1, 0]);
  });
});

it("does not say a brief with headings of its own was changed where another thing was, and reads one whole", async () => {
  const brief =
    "Say who you are.\n\n# If they are busy\n\nAsk when to call.\n\n# If they want a demo\n\nAsk for the day.";
  expect(kindRefusal({ brief })).toBeNull();
  await approve(DEMO, { brief });
  await keep();
  const parts = async (from: string, to: string) => {
    for (const blocks of Object.values(live().composition_by_language))
      for (const block of blocks) if (block.text !== undefined) block.text = block.text.replace(from, to);
    expect(await check(DAY)).toEqual({ found: [{ kind: DEMO, found: "edited" }], left: null });
    await keep(5);
    const kinds = await listCallKinds(env.DB);
    return (await changedOutside(env.DB, { provider: "bolna", kinds, now: later(clock) })).get(DEMO)?.parts;
  };
  expect(await parts("say sorry, say we won't", "say nothing")).toEqual([{ part: "other", now: "" }]);
  expect(await parts("Ask for the day.", "Ask for nothing.")).toEqual([
    { part: "brief", now: brief.replace("Ask for the day.", "Ask for nothing.") },
  ]);
});

describe("a change given up half way", () => {
  it("is not taken for the words before, once those are approved again", async () => {
    const first = { brief: "First words.", finds: [{ key: "gone", name: "Gone", type: "words" }] };
    await approve(DEMO, first);
    await keep();
    // The second goes live, and its last step fails.
    await approve(DEMO, { brief: "Second words.", finds: [] });
    world.fails = (method) => (method === "DELETE" ? "down" : null);
    expect(await keep(5)).toMatchObject({ state: "unreachable" });
    world.fails = () => null;
    await approve(DEMO, { brief: TOO_LONG, finds: [] });
    expect(await keep(5)).toMatchObject({ state: "too_long" });
    await approve(DEMO, first);
    expect(await standing()).toMatchObject({ state: "updating" });
    expect(await keep(5)).toMatchObject({ state: "in_step" });
    expect(await standing()).toMatchObject({ state: "up_to_date" });
    expect(await saidOnCalls()).toContain("First words.");
  });

  it("is not taken for somebody's change the next morning", async () => {
    await approve(DEMO, { brief: "First words." });
    await keep();
    await approve(DEMO, { brief: "Second words." });
    world.fails = (_method, path) => (path.endsWith("set_current") ? "lost" : null);
    await keep(5);
    world.fails = () => null;
    await approve(DEMO, { brief: TOO_LONG });
    await keep(5);
    await approve(DEMO, { brief: "First words." });
    await keep(5);
    expect(await check(DAY)).toEqual({ found: [], left: null });
  });
});

describe("a daily look that cannot be finished", () => {
  beforeEach(async () => {
    await approve(DEMO);
    await job("call_agents");
    vi.clearAllMocks();
  });

  it("stays due, and is told of once the provider has not answered for an hour", async () => {
    world.fails = () => "down";
    expect(await job("call_agents_check", DAY)).toBe(STILL_RUNNING);
    expect(told()).toEqual([]);
    expect(await job("call_agents_check", 60, { begun: 112 })).toBe(STILL_RUNNING);
    expect(told()).toEqual(["call_agents_unreachable"]);
    world.fails = () => null;
    expect(await job("call_agents_check", 60, { begun: 172 })).toBeUndefined();
    expect(resolveAlert).toHaveBeenCalledWith("call_agents_unreachable", "call_agents_key");
  });

  it("stays due where the provider answers its list and not an agent", async () => {
    world.fails = (_method, path) => (path.startsWith("/v3/agent/") ? "busy" : null);
    expect(await job("call_agents_check", DAY)).toBe(STILL_RUNNING);
  });

  it("tells of a key no longer taken as the key, at once, though there is nothing to update", async () => {
    world.fails = () => "key";
    expect(await job("call_agents_check", DAY)).toBe(STILL_RUNNING);
    expect(told()).toEqual(["call_agents_key"]);
  });

  it("goes on with the agents not looked at, where the run's outside calls end first", async () => {
    await approve("service_due");
    await keep();
    const slot = later(clock);
    const looks = () => world.asked.filter((each) => each.startsWith("GET /v3/agent/"));
    world.asked.length = 0;
    expect(await check(5, 3, slot)).toEqual({ found: [], left: "later" });
    expect(await check(60, 3, slot)).toEqual({ found: [], left: null });
    expect(new Set(looks()).size).toBe(2);
    expect(looks()).toHaveLength(2);
  });
});

it("leaves the other jobs of its minute their outside calls, however much there is to send", async () => {
  const finds = Array.from({ length: 30 }, (_, at) => ({
    key: `q${String(at)}`,
    name: "Asked",
    type: "yes_no" as const,
  }));
  await approve(DEMO, { finds });
  const budget = createCallBudget(40);
  await job("call_agents", 0, { budget });
  expect(budget.left()).toBe(15);
  expect(await standing()).toMatchObject({ state: "getting_ready", fault: null });
  await job("call_agents", 5);
  expect(await standing()).toMatchObject({ state: "up_to_date" });
});

it("tells of a key no longer taken as the key, and never as the words", async () => {
  await approve(DEMO);
  world.fails = () => "key";
  await job("call_agents");
  expect(told()).toEqual(["call_agents_key"]);
  expect(await standing()).toMatchObject({ state: "getting_ready", fault: { why: "unreachable" } });
  world.fails = () => null;
  await job("call_agents", 15);
  expect(resolveAlert).toHaveBeenCalledWith(
    `call_agent_not_updated:${DEMO}`,
    "call_agents_unreachable",
    "call_agents_key",
  );
});

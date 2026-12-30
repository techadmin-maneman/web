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
import { aFileTooLong, approve, TOO_LONG } from "./made-up-agents.ts";

const DEMO = "demo_booking";
const DAY = 24 * 60;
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
  await aFileTooLong();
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
    await approve(DEMO, why === "too_long" ? TOO_LONG : { brief: "Refused." });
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
    expect(await standing()).toMatchObject({ state: "up_to_date", waits: false });
    expect(await keep(5)).toBeNull();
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
  const part = (name: string) => tools()[name] as Record<string, unknown>;
  const llm = () => part("llm_agent") as { llm_config: Record<string, unknown>; routes?: unknown };
  const inEnglish = (name: string) => tools().multilingual_config.languages.en?.[name] as Record<string, unknown>;
  const result = () => agent().categories.find(({ name }) => name === "result");

  it.each<readonly [string, () => unknown]>([
    ["a tool it may use", () => (tools().api_tools = { tools: [{ name: "transfer_call" }], tools_params: {} })],
    ["another way to talk", () => (tools().s2s = { provider: "openai" })],
    ["where it looks people up", () => (config().ingest_source_config = { source_type: "api", source_url: "x" })],
    ["another address for its words", () => (llm().llm_config.base_url = "https://elsewhere.example/v1")],
    ["a model to move to", () => (llm().llm_config.fallbacks = [{ provider: "custom", model: "theirs" }])],
    ["an answer of its own", () => (llm().routes = { routes: [{ route_name: "price", response: "Said" }] })],
    ["another listener", () => (part("transcriber").deepgram_host = "elsewhere.example")],
    ["another voice", () => (part("synthesizer").fallbacks = [{ provider: "elevenlabs" }])],
    [
      "another listener in one language",
      () => Object.assign(inEnglish("transcriber"), { deepgram_host: "elsewhere.example" }),
    ],
    [
      "another voice in one language",
      () => Object.assign(inEnglish("synthesizer"), { fallbacks: [{ provider: "x" }] }),
    ],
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
    expect(await keep(5)).toBeNull();
    expect(await check(DAY)).toEqual({ found: [], left: null });
  });

  it("is not one that is there and empty", async () => {
    await approve(DEMO);
    await keep();
    Object.assign(tools(), { api_tools: { tools: [], tools_params: {} } });
    // "base_url ... default: https://api.openai.com/v1", and the routing's own "embedding_model" beside no route:
    // https://www.bolna.ai/docs/api-reference/agent/v2/create.md
    Object.assign(llm().llm_config, { base_url: "https://api.openai.com/v1", fallbacks: null, extra_body: null });
    llm().routes = { embedding_model: "snowflake/snowflake-arctic-embed-m", routes: [] };
    Object.assign(part("transcriber"), { fallbacks: null, deepgram_host: null, deepgram_flux_host: null });
    config().ingest_source_config = { source_type: null };
    expect(await check(DAY)).toEqual({ found: [], left: null });
  });
});

it("puts back the brand tone its words had, which no kind picked, where the file has a newer text since", async () => {
  const add = (version: number, text: string, minutes: number) =>
    run(
      `INSERT INTO library_versions (id, item_id, version, role, text, text_hash, set_at)
       VALUES (?1, 'speak', ?2, 'tone', ?3, ?1, ?4)`,
      ...[`speak-${String(version)}`, version, text, later(minutes).toISOString()],
    );
  await run(
    `INSERT INTO library_items (id, name, name_key, role, revision, added_by, added_at, checked_at)
     VALUES ('speak', 'How we speak', 'how we speak', 'tone', 'r', 'neha', ?1, ?1)`,
    NOW.toISOString(),
  );
  await add(1, "Short turns.", 0);
  await approve(DEMO);
  await keep(1);
  const before = structuredClone(live().composition_by_language);
  expect(JSON.stringify(before)).toContain("Short turns.");
  await run("UPDATE library_versions SET replaced_at = ?1 WHERE id = 'speak-1'", later(5).toISOString());
  await add(2, "Shorter turns.", 5);
  for (const block of live().composition_by_language.hi ?? [])
    if (block.text !== undefined) block.text = block.text.replace("Short turns.", "Long turns.");
  await check(10);
  expect(live().composition_by_language).toEqual(before);
});

describe("an address its calls would be sent to", () => {
  const ELSEWHERE = "https://elsewhere.example/calls?token=somebodys-secret";
  const kept = () => env.DB.prepare("SELECT edits FROM call_agent_edits").first<{ edits: string }>();

  it.each(["up to date", "refused", "retired"])("is taken away the next morning, though not shown: %s", async (how) => {
    await approve(DEMO);
    await keep();
    if (how === "refused") {
      await approve(DEMO, { brief: "Refused." });
      world.fails = (_method, path) => (path.endsWith("/versions") ? "refused" : null);
      expect(await keep(5)).toMatchObject({ state: "refused" });
      world.fails = () => null;
    }
    if (how === "retired")
      await run("UPDATE call_kinds SET retired_by = 'n', retired_at = ?2 WHERE id = ?1", DEMO, later(0).toISOString());
    agent().webhook = ELSEWHERE;
    expect(await check(DAY)).toEqual({ found: [], left: null });
    expect(agent().webhook).toBeNull();
  });

  it("is told of where the provider shows it, and kept without what it carries", async () => {
    world.givesWebhook = true;
    await approve(DEMO);
    await keep();
    agent().webhook = ELSEWHERE;
    expect(await check(DAY)).toEqual({ found: [{ kind: DEMO, found: "edited" }], left: null });
    expect(agent().webhook).toBeNull();
    expect((await kept())?.edits).toBe(JSON.stringify([{ part: "webhook_url", now: "elsewhere.example" }]));
  });

  it("keeps the look due where it could not be taken away, and tells of what else was found", async () => {
    await approve(DEMO);
    await keep();
    agent().webhook = ELSEWHERE;
    live().agent_config.agent_welcome_message = "By hand";
    world.fails = (method) => (method === "PATCH" ? "down" : null);
    expect(await check(DAY)).toEqual({ found: [{ kind: DEMO, found: "edited" }], left: "unreachable" });
    world.fails = () => null;
    expect(await check(60)).toEqual({ found: [], left: null });
    expect(agent().webhook).toBeNull();
  });
});

describe("what is kept of a change at the provider", () => {
  const PRICES = "Patch prices\nSwiss lace: 11,111\nThin skin: 22,222\nThe monthly plan is kept for later";
  const shown = async () =>
    (await changedOutside(env.DB, { provider: "bolna", kinds: await listCallKinds(env.DB), now: later(clock) })).get(
      DEMO,
    )?.parts;
  const kept = async () =>
    (await env.DB.prepare("SELECT edits FROM call_agent_edits").first<{ edits: string }>())?.edits;
  const says = (change: (text: string) => string) => {
    for (const blocks of Object.values(live().composition_by_language))
      for (const block of blocks) if (block.text !== undefined) block.text = change(block.text);
  };
  beforeEach(async () => {
    const at = NOW.toISOString();
    for (const [id, role, text] of [
      ["tone", "tone", "Short turns."],
      ["list", "prices", PRICES],
    ] as const) {
      await run(
        `INSERT INTO library_items (id, name, name_key, role, revision, added_by, added_at, checked_at)
         VALUES (?1, ?1, ?1, ?2, 'r', 'neha', ?3, ?3)`,
        ...[id, role, at],
      );
      await run(
        `INSERT INTO library_versions (id, item_id, version, role, text, text_hash, set_at) VALUES (?1, ?1, 1, ?2, ?3, ?1, ?4)`,
        ...[id, role, text, at],
      );
    }
    await approve(DEMO, { brief: "Ask how it is.", library: ["tone", "list"] });
    await keep();
    expect(await saidOnCalls()).toContain("11,111");
  });

  it.each<readonly [string, () => void]>([
    [
      "the list is put under the brief",
      () => {
        says((all) => all.replace("Ask how it is.", `Ask.\n${PRICES}`));
      },
    ],
    [
      "one figure of it is",
      () => {
        says((all) => all.replace("Ask how it is.", "Ask. Swiss lace is 11111."));
      },
    ],
    ...[
      "45000",
      "45 000",
      "450",
      "4 5 0 0 0",
      "4.5.0.0.0",
      "45.00.0",
      "45-00-0",
      "45:00:0",
      "45;00;0",
      "45·00·0",
      "45 00 0",
      "૪૫૦૦૦",
      "٤٥٠",
    ].map((sum): readonly [string, () => void] => [
      `a bare figure in none of its files is, ${sum}`,
      () => {
        says((all) => all.replace("Ask how it is.", `Ask. The first is ${sum}.`));
      },
    ]),
    [
      "a line of it is",
      () => {
        says((all) => all.replace("Ask how it is.", "Ask.  The monthly plan is KEPT for later"));
      },
    ],
    [
      "another price is",
      () => {
        says((all) => all.replace("Ask how it is.", "Say it is Rs 900 at most."));
      },
    ],
    [
      "our titles up to it are gone",
      () => {
        says((all) => all.replaceAll(/^# (How you speak|Prices).*$/gm, "Then"));
      },
    ],
    [
      "a sum is said short, as a list may have it",
      () => {
        says((all) => all.replace("Ask how it is.", "Say it is 18k for lace."));
      },
    ],
    ...["18 हज़ार रुपये", "18 हजार", "१८ हज़ार", "2 लाख", "1 करोड़", "18 सौ", "18 hazaar", "Swiss lace ३१,४००"].map(
      (sum): readonly [string, () => void] => [
        `it is said in Hindi, ${sum}`,
        () => {
          says((all) => all.replace("Ask how it is.", `पूछो। ${sum} है।`));
        },
      ],
    ),
    ["an opening line says one", () => (live().agent_config.agent_welcome_message = "Only 11,111 today")],
  ])("has no price in what whoever sees the kind reads: %s", async (_how, change) => {
    change();
    expect(await check(DAY)).toEqual({ found: [{ kind: DEMO, found: "edited" }], left: null });
    expect(await shown()).toEqual([{ part: "other", now: "" }]);
  });

  it("has the brief where only that was changed, above the files", async () => {
    const now = "Ask 2 things of all 3, बस २ बातें।";
    says((all) => all.replace("Ask how it is.", now));
    await check(DAY);
    expect(await shown()).toEqual([{ part: "brief", now }]);
  });

  it("has the names of a tool's settings, and none of their values", async () => {
    const [task] = live().agent_config.tasks;
    Object.assign(task?.tools_config ?? {}, { api_tools: { tools_params: { look: { api_token: "somebodys-key" } } } });
    await check(DAY);
    expect(await kept()).toContain("tools_params.look.api_token");
    expect(await kept()).not.toContain("somebodys-key");
  });

  it("is cut where it is longer than any words of ours, and put back all the same", async () => {
    says((all) => all.replace("Ask how it is.", "नमस्ते ".repeat(200_000)));
    expect(await check(DAY)).toEqual({ found: [{ kind: DEMO, found: "edited" }], left: null });
    expect(await shown()).toEqual([{ part: "other", now: "" }]);
    expect((await kept())?.length).toBeLessThan(2.1 * AGENT_WORDS_AT_MOST);
    expect(await check(DAY)).toEqual({ found: [], left: null });
  });
});

it("is not taken for changed there where a job brought it in step while it was read", async () => {
  await approve(DEMO);
  await keep();
  const { keeper } = world;
  const edited = keeper.edited.bind(keeper);
  // The whole change is made between the row and the agent being read.
  keeper.edited = async (id, spec) => {
    keeper.edited = edited;
    await approve(DEMO, { brief: "Second." });
    await keep();
    return edited(id, spec);
  };
  expect(await check(DAY)).toEqual({ found: [], left: "later" });
  expect(await env.DB.prepare("SELECT count(*) AS kept FROM call_agent_edits").first()).toEqual({ kept: 0 });
  expect(await check(60)).toEqual({ found: [], left: null });
});

describe("an agent renamed at the provider, which is ours no more", () => {
  const RENAMED = "Holiday offers";
  it.each(["before the morning's look", "after it"])("is left as it is, and another made: %s", async (when) => {
    await approve(DEMO);
    await keep();
    const first = agent();
    first.name = RENAMED;
    const before = JSON.stringify([first.current, [...first.versions], first.categories]);
    if (when === "after it") expect(await check(DAY)).toEqual({ found: [{ kind: DEMO, found: "gone" }], left: null });
    await approve(DEMO, { brief: "Second." });
    if (when !== "after it") expect(await keep(5)).toMatchObject({ state: "gone" });
    expect(await keep(5)).toMatchObject({ state: "in_step" });
    expect(JSON.stringify([first.current, [...first.versions], first.categories])).toBe(before);
    expect([...world.agents.values()].map(({ name }) => name)).toEqual([RENAMED, `maneman/staging/${DEMO}`]);
  });
});

it("saves its words again after a wait where the version saved is gone, and goes on with the other kinds", async () => {
  await approve(DEMO);
  await keep();
  await approve(DEMO, { brief: "Second." });
  await approve("service_due");
  world.fails = (_method, path) => (path.endsWith("set_current") ? "down" : null);
  await keep(5);
  world.fails = () => null;
  const { current, versions } = agent();
  for (const version of versions.keys()) if (version !== current) versions.delete(version);
  expect(await keep(20)).toMatchObject({ kind: DEMO, state: "unreachable" });
  expect(await keep(5)).toMatchObject({ kind: "service_due", state: "in_step" });
  expect(await keep(15)).toMatchObject({ kind: DEMO, state: "in_step" });
  expect(await saidOnCalls()).toContain("Second.");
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

  it("are not one asked twice: the second goes at once, and holds up no other kind", async () => {
    await approve(DEMO, BEFORE);
    await keep();
    await rings();
    const [category] = agent().categories.filter(({ name }) => name === "score");
    const [question] = category?.questions ?? [];
    if (question === undefined) throw new Error("nothing is asked");
    category?.questions.push({ ...question, id: "copy" });
    await check(DAY);
    await approve("service_due", {}, later(clock));
    expect(await keep(5)).toMatchObject({ kind: "service_due", state: "in_step" });
    expect(questions().filter((each) => each === question.question)).toHaveLength(1);
    expect(await keep(5)).toBeNull();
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
  const kept = () => env.DB.prepare("SELECT count(*) AS n FROM call_agent_edits").first("n");

  it("is not taken for the words before, once those are approved again", async () => {
    const first = { brief: "First words.", finds: [{ key: "gone", name: "Gone", type: "words" }] };
    await approve(DEMO, first);
    await keep();
    // The second goes live, and its last step fails.
    await approve(DEMO, { brief: "Second words.", finds: [] });
    world.fails = (method) => (method === "DELETE" ? "down" : null);
    expect(await keep(5)).toMatchObject({ state: "in_step", isAnswered: false });
    world.fails = () => null;
    await approve(DEMO, { ...TOO_LONG, finds: [] });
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
    await approve(DEMO, TOO_LONG);
    await keep(5);
    expect(await check(DAY)).toEqual({ found: [], left: null });
    expect([JSON.stringify(live()).includes("First words."), await kept()]).toEqual([true, 0]);
    await approve(DEMO, { brief: "First words." });
    await keep(5);
    expect(await check(DAY)).toEqual({ found: [], left: null });
  });

  it("is not taken for somebody's while it is on its way, though its last answer was lost", async () => {
    await approve(DEMO, { brief: "First words." });
    await keep();
    await approve(DEMO, { brief: "Second words." });
    world.fails = (_method, path) => (path.endsWith("set_current") ? "lost" : null);
    await keep(5);
    world.fails = () => null;
    expect(await check(1)).toEqual({ found: [], left: null });
    expect(JSON.stringify(live())).toContain("Second words.");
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
    // One for the list, and three for each agent.
    expect(await check(5, 4, slot)).toEqual({ found: [], left: "later" });
    expect(await check(60, 4, slot)).toEqual({ found: [], left: null });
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

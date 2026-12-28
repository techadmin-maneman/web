// Worlds by a seeded chance: approvals, files, kinds retired and brought back, calls and tries that ring and end, failures
// at any outside call, two jobs at once, and agents changed, renamed, deleted and copied at the provider. What must always be so is
// looked at after every step, and at rest once the provider is well. Every word is made up.

import { env } from "cloudflare:workers";
import { agentStandings, tryAgentAgain } from "../../../src/domain/calls/agent-standing.ts";
import { agentsInUse } from "../../../src/domain/calls/call-agents.ts";
import { asKept, callKind, newestOf } from "../../../src/domain/calls/call-kinds.ts";
import { agentRows, hashOf, wantedAgents } from "../../../src/domain/calls/keeping-agents.ts";
import { ringTry } from "../../../src/domain/calls/ringing-tries.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { agentOf, type AgentSpec } from "../../../src/policy/call-agents.ts";
import type { CallKindShape } from "../../../src/policy/call-kinds.ts";
import { CALL_RULES } from "../../../src/policy/call-rules.ts";
import type { AgentVersion, CallingProvider } from "../../../src/providers/calling/index.ts";
import { CALL_AGENT_JOBS } from "../../../src/scheduled/call-agent-jobs.ts";
import type { CronContext } from "../../../src/scheduled/cron.ts";
import { NOW } from "../basics.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { documentedBolna, strangers, type Fail, type HeldAgent } from "./documented-bolna.ts";
import { aFileTooLong, approve, TOO_LONG } from "./made-up-agents.ts";

const TEAMS = { demo_booking: "growth", service_due: "care", visit_reminder: "care" } as const;
type Kind = keyof typeof TEAMS;
const KINDS = Object.keys(TEAMS) as Kind[];
const PERSON = "55555555-5555-4555-8555-5555555555d1";
const NOT_OURS = ["Holiday offers", "maneman/production/demo_booking", "maneman/staging/somebody_elses"];
const FAILS: readonly Fail[] = ["down", "lost", "busy", "down", "lost", "busy", "refused", "key"];

/** The same chances each time for a seed (mulberry32). */
export function chanceOf(seed: number): () => number {
  let state = Math.imul(seed, 2_654_435_761) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const run = (sql: string, ...values: (string | number)[]) =>
  env.DB.prepare(sql)
    .bind(...values)
    .run();

/** A library file's text in use: made, or replaced. */
async function file(id: string, version: number, text: string, at = NOW.toISOString()): Promise<void> {
  await run(
    `INSERT OR IGNORE INTO library_items (id, name, name_key, role, revision, added_by, added_at, checked_at)
     VALUES (?1, ?1, ?1, ?1, 'r', 'neha', ?2, ?2)`,
    id,
    at,
  );
  await run("UPDATE library_versions SET replaced_at = ?2 WHERE item_id = ?1 AND replaced_at IS NULL", id, at);
  await run(
    `INSERT INTO library_versions (id, item_id, version, role, text, text_hash, set_at) VALUES (?1, ?2, ?3, ?2, ?4, ?1, ?5)`,
    `${id}-${String(version)}`,
    id,
    version,
    text,
    at,
  );
}
/** Retires what is in use, and brings back what is retired. */
const turn = (table: "library_items" | "call_kinds", id: string, at: string) =>
  run(
    `UPDATE ${table} SET retired_at = iif(retired_at IS NULL, ?2, NULL), retired_by = iif(retired_by IS NULL, 'x', NULL)
     WHERE id = ?1`,
    id,
    at,
  );

interface Now {
  readonly body: string;
  readonly spec: AgentSpec;
}

/** All that went wrong in the world of a seed. */
export async function wrongIn(seed: number, steps = 24): Promise<string[]> {
  const chance = chanceOf(seed);
  const pick = <Item>(of: readonly Item[]): Item => of[Math.floor(chance() * of.length)] as Item;
  const world = documentedBolna();
  const wrong: string[] = [];
  const alerts = new Set<string>();
  let clock = 0;
  /** The kinds somebody touched since the last look that was finished: until one is, their words may be anybody's. */
  let touched = new Set<string>();
  const everTouched = new Set<string>();
  /** The agent each call went on. */
  const rangOn = new Map<string, HeldAgent>();
  /** Whether the last daily look was finished. */
  const last = { isLooked: false };
  const others = strangers(world, NOT_OURS);
  const theirs = () =>
    JSON.stringify(
      others.map(({ id, current, versions, categories, webhook }) => [id, current, [...versions], categories, webhook]),
    );
  let theirsBefore = theirs();
  const ofKind = (kind: string) => [...world.agents.values()].filter(({ name }) => name === `maneman/staging/${kind}`);

  const job = async (name: "call_agents" | "call_agents_check", calls = 40) => {
    const deps = {
      calling: null,
      callAgents: world.keeper,
      now: () => later(clock),
      alertOnce: ({ key }: { readonly key: string }) => Promise.resolve(void alerts.add(key)),
      resolveAlert: (...keys: string[]) => {
        for (const key of keys) alerts.delete(key);
        return Promise.resolve();
      },
    };
    const context = { env, deps, log: createLogger(), budget: createCallBudget(calls) };
    const ran = await CALL_AGENT_JOBS.find((each) => each.name === name)?.run(context as unknown as CronContext);
    if (name === "call_agents_check") last.isLooked = ran === undefined;
    return ran;
  };
  const tryAgain = (kind: Kind) =>
    tryAgentAgain(env.DB, { id: kind, team: TEAMS[kind], provider: "bolna" }, {
      actor: { kind: "staff", id: "x" },
      requestId: "r",
      now: later(clock),
    } as never);

  const bodyOf = (body: { agent_config: unknown; composition_by_language: unknown }) =>
    JSON.stringify([body.agent_config, body.composition_by_language]);
  /** Every body there ever was a yes to. */
  const approved = new Set<string>();
  const wantedNow = async () => {
    const wanted = new Map<string, Now>();
    for (const { kind, made } of await wantedAgents(env.DB)) {
      if (made.state !== "made") continue;
      const [sent] = JSON.parse(world.keeper.carries(made.spec)) as [Parameters<typeof bodyOf>[0]];
      wanted.set(kind.id, { body: bodyOf(sent), spec: made.spec });
      approved.add(bodyOf(sent));
    }
    return wanted;
  };

  /** Whether the calls that ring have every question of the version they went on. */
  const lookAtCalls = async (when: string) => {
    const { results } = await env.DB.prepare(
      `SELECT c.id, c.kind_id AS kind, v.shape FROM calls c JOIN call_kind_versions v ON v.kind_id = c.kind_id AND v.version = c.kind_version
       WHERE c.state = 'placed'
       UNION ALL SELECT id, kind_id, shape FROM call_tries WHERE state = 'calling'`,
    ).all<{ id: string; kind: string; shape: string }>();
    for (const { id, kind, shape } of results) {
      // One deleted, or taken for somebody's own, as a call of it rang is not there to be read by.
      const agent = rangOn.get(id);
      if (agent === undefined || !ofKind(kind).includes(agent)) continue;
      const there = new Set(
        agent.categories.flatMap(({ name, questions }) => questions.map((q) => `${name}/${q.name}`)),
      );
      // Of one taken out by hand while calls ring, those on the words before get none back, but the one of every version.
      const asks = world.keeper.asks(JSON.parse(shape) as AgentSpec);
      const missing = asks.filter((name) => !there.has(name) && (name === "result/result" || !everTouched.has(kind)));
      if (touched.has(kind)) continue;
      if (missing.length > 0)
        wrong.push(`${when}: a call of ${kind} rings without its questions: ${missing.join(", ")}`);
    }
  };

  const look = async (when: string) => {
    const wanted = await wantedNow();
    const inUse = new Map((await agentsInUse(env.DB, "bolna")).map((each) => [each.kind, each]));
    for (const { kind, id, version } of inUse.values()) {
      const agent = world.agents.get(id);
      const body = agent?.versions.get(version);
      if (agent?.name !== `maneman/staging/${kind}` && touched.has(kind)) continue;
      if (agent?.name !== `maneman/staging/${kind}`) wrong.push(`${when}: ${kind} is on no agent of its own`);
      else if (!touched.has(kind) && (body === undefined || !approved.has(bodyOf(body))))
        wrong.push(`${when}: ${kind} rings on no approved words`);
    }
    for (const [kind, { state }] of await agentStandings(env.DB, world.keeper)) {
      const want = wanted.get(kind);
      const used = inUse.get(kind);
      if (state !== "up_to_date" || touched.has(kind)) continue;
      const agent = world.agents.get(used?.id ?? "");
      const body = agent?.versions.get(used?.version ?? "");
      if (body === undefined || bodyOf(body) !== want?.body)
        wrong.push(`${when}: ${kind} says up to date, on other words`);
      const there = new Set(
        agent?.categories.flatMap(({ name, questions }) => questions.map((q) => `${name}/${q.name}`)),
      );
      if (want !== undefined && world.keeper.asks(want.spec).some((name) => !there.has(name)))
        wrong.push(`${when}: ${kind} says up to date, without its questions`);
    }
    await lookAtCalls(when);
    if (theirs() !== theirsBefore || others.some(({ id }) => !world.agents.has(id)))
      wrong.push(`${when}: an agent that is not ours was touched`);
  };

  let files = 1;
  await file("tone", files, "Short turns.");
  await file("prices", files, "Prices one.");
  await insertPerson(PERSON, "+919810000088", "Karan Bhatia");
  await aFileTooLong();
  const change = () => ({
    brief: pick(["One.", "Two {{1}}.", "Three.\n\n# Then\n\nStop."]),
    finds: ["a", "b", "c"]
      .filter(() => chance() < 0.4)
      .map((key) => ({ key, name: pick(["This", "That"]), type: pick(["yes_no", "words", "day"]) })),
    never: ["Said a price", "Claimed a cure", "Sold"].slice(Math.floor(chance() * 3)),
    library: [...["tone", "prices"].filter(() => chance() < 0.5), ...(chance() < 0.12 ? TOO_LONG.library : [])],
  });

  /** Somebody's hand at the provider. */
  const touch = (kind: Kind, step: number) => {
    const [agent] = ofKind(kind);
    if (agent === undefined) return;
    const how = chance();
    if (how < 0.1) {
      world.addAgent(agent.name, structuredClone(world.liveOf(agent)));
      return;
    }
    if (how < 0.2) {
      agent.webhook = "https://elsewhere.example/calls";
      return;
    }
    if (how < 0.35) {
      // One question there twice: every call that rings has all of its own still.
      const [category] = agent.categories.slice(-1);
      const [question] = category?.questions ?? [];
      if (question !== undefined) category?.questions.push({ ...question, id: `copy-${String(step)}` });
      return;
    }
    touched.add(kind);
    everTouched.add(kind);
    if (how < 0.45) {
      // One that bears our name no more is not ours, and is never changed again.
      agent.name = `Renamed ${String(step)}`;
      others.push(agent);
      theirsBefore = theirs();
    } else if (how < 0.55) world.agents.delete(agent.id);
    else if (how < 0.7) {
      // In the version calls go by, or in another made current.
      const body = how < 0.62 ? world.liveOf(agent) : structuredClone(world.liveOf(agent));
      body.agent_config.agent_welcome_message = "By hand";
      if (how >= 0.62) agent.current = `by-hand-${String(step)}`;
      agent.versions.set(agent.current, body);
    } else if (how < 0.85) agent.categories.splice(0, 1);
    else if (how < 0.93)
      for (const category of agent.categories) category.rules = { ...category.rules, min_duration_s: 60 };
    else
      for (const question of agent.categories.flatMap(({ questions }) => questions))
        if (Array.isArray(question.objective_options)) question.objective_options = question.objective_options.slice(1);
  };
  const ring = async (step: number, kind: Kind) => {
    const { agent_id: id } = (await agentRows(env.DB, "bolna")).get(kind) ?? {};
    const agent = world.agents.get(id ?? "");
    if (agent !== undefined) rangOn.set(`call-${String(step)}`, agent);
    await run(
      `INSERT INTO calls (id, person_id, flow_id, flow_step, flow_version, state, tries, tries_most, due_at, placed_at,
         provider, provider_call_id, kind_id, kind_version, created_at)
       SELECT ?1, ?2, 'credits', 'first', 1, 'placed', 1, 1, ?3, ?3, 'bolna', ?1, kind_id, kind_version, ?3 FROM call_agents
       WHERE kind_id = ?4 AND live_version IS NOT NULL`,
      `call-${String(step)}`,
      PERSON,
      later(clock).toISOString(),
      kind,
    );
  };

  /** Rings one of us by words nobody approved, whatever else goes on at the provider meanwhile. */
  const tries = async (id: string, kind: Kind) => {
    const found = await callKind(env.DB, kind);
    if (found?.retired !== null) return;
    const shape = { ...newestOf(found).shape, ...change(), library: [], brief: `Tried, ${id}.` } as CallKindShape;
    const made = agentOf(kind, { ...shape, opening_en: "Hi", opening_hi: "Hi", voice: "asha" }, [], CALL_RULES);
    if (made.state !== "made") return;
    const now = later(clock);
    await run(
      `INSERT INTO call_tries (id, kind_id, caller_id, staff, language, shape, said, sent_hash, provider, state, placed_at)
       VALUES (?1, ?2, ?2 || '_1', 'neha@example.com', 'en', ?3, ?1, ?4, 'bolna', 'placing', ?5)`,
      ...[id, kind, asKept(shape).shape, await hashOf(world.keeper, made.spec), now.toISOString()],
    );
    const [sent] = JSON.parse(world.keeper.carries(made.spec)) as [Parameters<typeof bodyOf>[0]];
    const provider = {
      placeTry: (_call: unknown, by: AgentVersion) => {
        const agent = world.agents.get(by.id);
        const body = agent?.versions.get(by.version);
        if (agent === undefined || body === undefined) return Promise.resolve({ state: "gone" });
        if (bodyOf(body) !== bodyOf(sent)) wrong.push(`${id}: ${kind} was tried on other words`);
        if (agent.current === by.version) wrong.push(`${id}: ${kind} has words live that nobody approved`);
        rangOn.set(id, agent);
        return Promise.resolve({ state: "placed", id });
      },
    } as unknown as CallingProvider;
    const keeping = { db: env.DB, keeper: world.keeper, budget: createCallBudget(60), now, log: createLogger() };
    const pause = () => new Promise<void>((done) => setTimeout(done, 1));
    const call = {
      firstName: null,
      mobileE164: "+919810000077",
      language: "en",
      script: "",
      asks: [],
      about: "",
    } as const;
    await ringTry(
      { ...keeping, provider, pause },
      { id, spec: made.spec, call, mayStill: () => Promise.resolve(true) },
    );
  };
  const triesEnd = () => run("UPDATE call_tries SET state = 'nobody', ended_at = placed_at WHERE state = 'calling'");

  for (const kind of KINDS) if (chance() < 0.8) await approve(kind, change());
  await wantedNow();
  const failing = pick([0, 0.05, 0.2, 0.5]);
  world.fails = () => (chance() < failing ? pick(FAILS) : null);

  for (let step = 0; step < steps; step += 1) {
    clock += 5 + 5 * Math.floor(chance() * 6);
    const at = later(clock);
    const kind = pick(KINDS);
    const what = chance();
    if (what < 0.25) await approve(kind, change(), at);
    else if (what < 0.32) await file("tone", (files += 1), `Turns ${String(step % 3)}.`, at.toISOString());
    else if (what < 0.36) await turn("library_items", "prices", at.toISOString());
    else if (what < 0.42) await turn("call_kinds", kind, at.toISOString());
    else if (what < 0.54) touch(kind, step);
    else if (what < 0.58) await tryAgain(kind);
    else if (what < 0.72) await ring(step, kind);
    else if (what < 0.8) await run("UPDATE calls SET state = 'ended', result = 'done' WHERE state = 'placed'");
    else if (what < 0.84) await triesEnd();
    await wantedNow();
    const tried = chance() < 0.3 ? tries(`try-${String(step)}`, pick(KINDS)) : null;
    // Sometimes rung before anything else goes on, and sometimes beside it.
    if (chance() < 0.5) await tried;
    const how = chance();
    if (how < 0.2) await Promise.all([job("call_agents"), job("call_agents")]);
    else if (how < 0.28) await Promise.all([job("call_agents"), job("call_agents_check")]);
    else if (how < 0.42) await job("call_agents_check");
    else await job("call_agents", chance() < 0.3 ? 4 : 40);
    await tried;
    // Whatever state each is in, and before anybody presses anything: once a look is finished all are as they should be.
    if (how >= 0.28 && how < 0.42 && last.isLooked) touched = new Set();
    await look(`step ${String(step)}`);
  }

  // The first morning the provider is well, with nobody at the console: one that waits for somebody is on the words before.
  world.fails = () => null;
  const waits = pick(KINDS);
  await approve(waits, TOO_LONG, later((clock += 5)));
  for (const calls of KINDS.map(() => 40)) await job("call_agents", calls);
  for (const agent of ofKind(waits)) {
    agent.categories.splice(Math.floor(chance() * agent.categories.length), 1);
    if (chance() < 0.5) world.liveOf(agent).agent_config.agent_welcome_message = "By hand";
  }
  for (let looks = 0; looks < 6; looks += 1) if ((await job("call_agents_check")) === undefined) break;
  const versions = new Map((await agentsInUse(env.DB, "bolna")).map((each) => [each.kind, each]));
  for (const [kind, { state }] of await agentStandings(env.DB, world.keeper)) {
    const used = versions.get(kind);
    if (state !== "not_updated" || used === undefined) continue;
    const agent = world.agents.get(used.id);
    const shape = await env.DB.prepare("SELECT shape FROM call_kind_versions WHERE kind_id = ?1 AND version = ?2")
      .bind(kind, used.kindVersion)
      .first<string>("shape");
    const there = new Set(
      agent?.categories.flatMap(({ name, questions }) => questions.map((q) => `${name}/${q.name}`)),
    );
    if (world.keeper.asks(JSON.parse(shape ?? "{}") as AgentSpec).some((name) => !there.has(name)))
      wrong.push(`the first morning: ${kind} waits, and its calls are not read for all they were`);
    const body = agent?.versions.get(used.version);
    const isKnown = (await agentRows(env.DB, "bolna")).get(kind)?.live_hash !== null;
    if (isKnown && (body === undefined || !approved.has(bodyOf(body))))
      wrong.push(`the first morning: ${kind} waits, on words nobody approved`);
  }

  await approve(waits, change(), later((clock += 5)));

  // At rest: the provider well, the calls over, three days of runs, and somebody who presses Try again.
  world.fails = () => null;
  await run("UPDATE calls SET state = 'ended', result = 'done' WHERE state = 'placed'");
  await triesEnd();
  await run("UPDATE call_tries SET state = 'not_known', ended_at = placed_at WHERE state = 'placing'");
  for (let day = 0; day < 3; day += 1) {
    for (let turns = 0; turns < 6; turns += 1) {
      clock += 20;
      await job("call_agents");
    }
    clock += 20 * 60;
    await job("call_agents_check");
    if (last.isLooked) touched = new Set();
    await look(`day ${String(day)}`);
    for (const kind of KINDS) await tryAgain(kind);
    for (let turns = 0; turns < 4; turns += 1) {
      clock += 20;
      await job("call_agents");
    }
  }
  await look("at rest");
  const wanted = await wantedNow();
  const rows = await agentRows(env.DB, "bolna");
  for (const [kind, { state, fault }] of await agentStandings(env.DB, world.keeper)) {
    if (state !== "up_to_date" && fault?.why !== "too_long") wrong.push(`at rest: ${kind} is ${state}`);
    if (state !== "up_to_date" && !alerts.has(`call_agent_not_updated:${kind}`))
      wrong.push(`at rest: nobody told of ${kind}`);
    if (state !== "up_to_date") continue;
    if (ofKind(kind).some(({ webhook }) => webhook !== null)) wrong.push(`at rest: ${kind} sends its calls elsewhere`);
    if (ofKind(kind).length !== 1) wrong.push(`at rest: ${kind} has ${String(ofKind(kind).length)} agents`);
    const spec = wanted.get(kind)?.spec;
    const left = spec === undefined ? null : await world.keeper.resultChanges(rows.get(kind)?.agent_id ?? "", spec);
    if (left?.state !== "done" || left.value.length > 0) wrong.push(`at rest: ${kind} is read for other things`);
  }
  world.asked.length = 0;
  clock += 20;
  await job("call_agents");
  if (world.asked.length > 0) wrong.push("at rest: something is still sent");
  for (const key of ["call_agents_key", "call_agents_unreachable"])
    if (alerts.has(key)) wrong.push(`at rest: ${key} stands`);
  return wrong;
}

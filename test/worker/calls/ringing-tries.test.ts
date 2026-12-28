// Ringing one of the team by words that are not live (src/domain/calls/ringing-tries.ts), with a provider that fails at any
// step. Every word is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { agentsInUse } from "../../../src/domain/calls/call-agents.ts";
import { asKept, callKind, newestOf } from "../../../src/domain/calls/call-kinds.ts";
import { checkAgents } from "../../../src/domain/calls/checking-agents.ts";
import { agentRows, hashOf, hold, keepAgents, type Keeping } from "../../../src/domain/calls/keeping-agents.ts";
import { ringTry } from "../../../src/domain/calls/ringing-tries.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { agentOf } from "../../../src/policy/call-agents.ts";
import type { CallKindShape } from "../../../src/policy/call-kinds.ts";
import { CALL_RULES } from "../../../src/policy/call-rules.ts";
import type { AgentVersion, CallingProvider, PlacedTry } from "../../../src/providers/calling/index.ts";
import { captureLogs, markDatabase, NOW } from "../basics.ts";
import { approve, madeUpAgents } from "./made-up-agents.ts";

const DEMO = "demo_booking";
const CALL = {
  ...{ firstName: "Neha", mobileE164: "+919810000077", language: "hi" as const },
  ...{ script: "Hello Neha", asks: [], about: "" },
};
const find = (key: string) => ({ key, name: key, type: "words" as const });
const NEW = { brief: "Ask once.", finds: [find("day"), find("time")] };

let line: ReturnType<typeof madeUpAgents>;
/** What each try was rung by, in turn. */
let rung: AgentVersion[];
let answers: (agent: AgentVersion) => PlacedTry;

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  line = madeUpAgents();
  rung = [];
  answers = () => ({ state: "placed", id: `call-${String(rung.length)}` });
});

const provider = {
  placeTry: (_call: unknown, agent: AgentVersion) => {
    rung.push(agent);
    return Promise.resolve(answers(agent));
  },
} as CallingProvider;
const keeping = (minutes = 0): Keeping => ({
  ...{ db: env.DB, keeper: line.keeper, budget: createCallBudget(60) },
  ...{ now: new Date(NOW.getTime() + minutes * 60_000), log: createLogger() },
});
const rowOf = async (kind = DEMO) => (await agentRows(env.DB, "sparrow")).get(kind);
const liveOf = async () => {
  const row = await rowOf();
  return [row?.agent_id, row?.live_version, row?.live_hash, row?.kind_version, row?.fault];
};
const trial = (id: string) => env.DB.prepare("SELECT * FROM call_tries WHERE id = ?1").bind(id).first();
const names = () => [...([...line.agents.values()][0]?.results.values() ?? [])].toSorted();

/** Rings by a kind's words with these changes, its row written first as the console's request writes it. */
async function rings(
  id: string,
  {
    minutes = 0,
    pause = () => Promise.resolve(),
    mayStill = () => Promise.resolve(true),
    ...changes
  }: Partial<CallKindShape> & {
    readonly minutes?: number;
    readonly pause?: (ms: number) => Promise<void>;
    readonly mayStill?: () => Promise<boolean>;
  } = {},
) {
  const kind = await callKind(env.DB, DEMO);
  if (kind === null) throw new Error("no such kind");
  const written = { opening_en: "Hello {{1}}", opening_hi: "नमस्ते {{1}}", voice: "asha" as const, library: [] };
  const shape: CallKindShape = { ...newestOf(kind).shape, ...written, ...NEW, ...changes };
  const made = agentOf(DEMO, shape, [], CALL_RULES);
  if (made.state !== "made") throw new Error(made.state);
  const { shape: kept, worked } = asKept(shape);
  const now = keeping(minutes);
  await env.DB.prepare(
    `INSERT INTO call_tries (id, kind_id, caller_id, staff, language, shape, worked, said, sent_hash, provider, state, placed_at)
     VALUES (?1, ?2, 'demo_booking_1', 'neha@example.com', 'hi', ?3, ?4, 's', ?5, 'sparrow', 'placing', ?6)`,
  )
    .bind(id, DEMO, kept, worked, await hashOf(line.keeper, made.spec), now.now.toISOString())
    .run();
  return ringTry({ ...now, provider, pause }, { id, spec: made.spec, call: CALL, mayStill });
}
const ends = (id: string) =>
  env.DB.prepare("UPDATE call_tries SET state = 'nobody', ended_at = ?2 WHERE id = ?1")
    .bind(id, NOW.toISOString())
    .run();
const isLive = async () => {
  await approve(DEMO, { finds: [find("day"), find("area")] });
  await keepAgents(keeping());
  line.asked.length = 0;
};

describe("a try", () => {
  it("of a first version has an agent made, by which no client can be rung", async () => {
    expect(await rings("one")).toBe("calling");
    const [[agent]] = [[...line.agents.keys()]];
    expect(rung).toEqual([{ id: agent, version: expect.any(String) as string }]);
    expect(await agentsInUse(env.DB, "sparrow")).toEqual([]);
    expect(await rowOf()).toMatchObject({ agent_id: agent, live_version: null, kind_version: null, held_by: null });
    expect(await trial("one")).toMatchObject({ state: "calling", provider_call_id: "call-1", agent_id: agent });
  });

  it("finds the agent made before whose answer was lost", async () => {
    line.fails = (step) => (step === "make" ? "lost" : null);
    expect(await rings("one")).toBe("not_placed");
    line.fails = () => null;
    expect(await rings("two")).toBe("calling");
    expect(line.agents.size).toBe(1);
  });

  it("leaves what calls go by as it was, and its questions beside theirs until it is over", async () => {
    await isLive();
    const [before, words] = [await liveOf(), [...line.agents.values()][0]?.live];
    expect(await rings("one")).toBe("calling");
    expect(await liveOf()).toEqual(before);
    expect([...line.agents.values()][0]?.live).toBe(words);
    expect(rung[0]?.version).not.toBe(before[1]);
    expect(line.asked).not.toContain("live");
    expect(names()).toEqual(["area", "day", "time"]);
    // The daily look takes none for somebody's own, and the job takes none out while the phone may ring.
    expect((await checkAgents(keeping(5))).found).toEqual([]);
    expect(await keepAgents(keeping(6))).toBeNull();
    expect(names()).toEqual(["area", "day", "time"]);
    await ends("one");
    await keepAgents(keeping(7));
    expect(names()).toEqual(["area", "day"]);
  });

  it("goes by the version one before it saved, while all that is sent is the same", async () => {
    await isLive();
    await rings("one");
    await rings("two", { minutes: 1 });
    expect(rung[1]).toEqual(rung[0]);
    await rings("three", { minutes: 2, brief: "Ask twice." });
    expect(rung[2]?.version).not.toBe(rung[0]?.version);
    expect(line.asked.filter((step) => step === "save")).toHaveLength(2);
  });

  it("whose version is gone is not placed, and the next has it saved again", async () => {
    await isLive();
    answers = () => ({ state: "gone" });
    expect(await rings("one")).toBe("not_placed");
    expect(await trial("one")).toMatchObject({ state: "not_placed", ended_at: NOW.toISOString() });
    answers = () => ({ state: "placed", id: "call-9" });
    expect(await rings("two", { minutes: 1 })).toBe("calling");
    expect(rung[1]?.version).not.toBe(rung[0]?.version);
  });

  it("whose ring was not answered may be ringing, so it stays as it is", async () => {
    answers = () => ({ state: "unknown" });
    expect(await rings("one")).toBe("placing");
    expect(await trial("one")).toMatchObject({ state: "placing", ended_at: null, agent_version: rung[0]?.version });
  });
});

describe("a try at a provider that fails", () => {
  it.each(
    ["list", "save", "results", "result"].flatMap((step) =>
      (["refused", "unreachable", "busy", "key_refused"] as const).map((how) => [step, how] as const),
    ),
  )("at %s, %s, rings nobody and leaves no fault", async (at, how) => {
    await isLive();
    const before = await liveOf();
    line.fails = (step) => (step === at ? how : null);
    expect(await rings("one")).toBe("not_placed");
    expect(rung).toEqual([]);
    expect(await liveOf()).toEqual(before);
    expect(await rowOf()).toMatchObject({ fault: null, held_by: null, held_until: null });
    expect(names()).toEqual(expect.arrayContaining(["area", "day"]));
  });

  it("half way through its questions leaves those of clients' calls, and the next goes on", async () => {
    await isLive();
    let added = 0;
    line.fails = (step) => (step === "result" && (added += 1) > 1 ? "unreachable" : null);
    const more = { finds: [find("day"), find("time"), find("street")] };
    expect(await rings("one", more)).toBe("not_placed");
    expect(names()).toEqual(["area", "day", "time"]);
    expect((await checkAgents(keeping(5))).found).toEqual([]);
    line.fails = () => null;
    expect(await rings("two", { ...more, minutes: 6 })).toBe("calling");
    expect(names()).toEqual(["area", "day", "street", "time"]);
    expect(line.asked.filter((step) => step === "save")).toHaveLength(1);
  });
});

describe("a try while its kind is held", () => {
  it("is not placed where what it asks before the ring fails, which is still told, and keeps no phone taken", async () => {
    await isLive();
    const mayStill = () => Promise.reject(new Error("the database was busy"));
    await expect(rings("one", { mayStill })).rejects.toThrow("the database was busy");
    expect(await trial("one")).toMatchObject({ state: "not_placed" });
    expect([rung, (await rowOf())?.held_by]).toEqual([[], null]);
  });

  it("waits for another try, and goes by the version that one saved", async () => {
    await isLive();
    await hold(keeping(), DEMO, "try:another");
    const letGo = () => env.DB.prepare("UPDATE call_agents SET held_by = NULL, held_until = NULL").run();
    let waited = 0;
    const pause = async () => {
      waited += 1;
      if (waited === 3) await letGo();
    };
    expect(await rings("one", { pause })).toBe("calling");
    expect(waited).toBe(3);
  });

  it("is rung beside one pressed with it, both by one version", async () => {
    await isLive();
    const pause = () => new Promise<void>((done) => setTimeout(done, 20));
    expect(await Promise.all([rings("one", { pause }), rings("two", { pause })])).toEqual(["calling", "calling"]);
    expect(rung[1]).toEqual(rung[0]);
    expect(line.asked.filter((step) => step === "save")).toHaveLength(1);
  });

  it("is not placed where the job that keeps the agents has it, and waits for nothing", async () => {
    await isLive();
    await hold(keeping(), DEMO, crypto.randomUUID());
    const pause = () => Promise.reject(new Error("it waited"));
    const logs = captureLogs();
    expect(await rings("one", { pause })).toBe("held");
    // Its row says only that nobody was rung: the runbook reads why from here.
    expect(logs.lines()).toMatchObject([{ event: "call_try_held", kind: DEMO }]);
    expect([rung, line.asked]).toEqual([[], []]);
    expect(await trial("one")).toMatchObject({ state: "not_placed", agent_version: null });
  });

  it("is not placed once it has waited half a minute", async () => {
    await isLive();
    await hold(keeping(), DEMO, "try:another");
    let waited = 0;
    expect(await rings("one", { pause: (ms) => Promise.resolve(void (waited += ms)) })).toBe("held");
    expect(waited).toBe(30_000);
    expect(await rowOf()).toMatchObject({ held_by: "try:another" });
  });
});

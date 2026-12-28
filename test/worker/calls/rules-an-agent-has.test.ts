// The rules ops set, as the agent that answers our line has them (src/domain/calls/keeping-agents.ts): kept on its row once
// they are live, in doubt while they go live, and held against it by the daily look. Every number and word is made up.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { canPassToCare } from "../../../src/domain/calls/call-rules.ts";
import { callKind, newestOf } from "../../../src/domain/calls/call-kinds.ts";
import { checkAgents } from "../../../src/domain/calls/checking-agents.ts";
import { agentRows, keepAgents } from "../../../src/domain/calls/keeping-agents.ts";
import { tryKind } from "../../../src/domain/calls/placing-tries.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { CALL_RULES } from "../../../src/policy/call-rules.ts";
import { createStubCalling } from "../../../src/providers/calling/stub.ts";
import { captureLogs, markDatabase, NOW } from "../basics.ts";
import { approve, madeUpAgents } from "./made-up-agents.ts";
import { LINES, MOBILE, NEHA, staffed } from "./trying-a-kind.ts";

const TO_US = "calls_to_us";
const CARE = "+919810000081";
const OTHER = "+919810000084";
const { away_en, away_hi } = CALL_RULES;

let line: ReturnType<typeof madeUpAgents>;
const keeping = (minutes: number) => ({
  ...{ db: env.DB, keeper: line.keeper, budget: createCallBudget(40), log: createLogger() },
  now: new Date(NOW.getTime() + minutes * 60_000),
});
const keep = (minutes = 0) => keepAgents(keeping(minutes));
const sent = async (kind = TO_US): Promise<unknown> => {
  const kept = (await agentRows(env.DB, "sparrow")).get(kind)?.rules_sent ?? null;
  return kept === null ? null : JSON.parse(kept);
};
const sets = (number: string) =>
  env.DB.prepare(
    `INSERT INTO call_rules (key, value, set_by, set_at) VALUES ('care_number', ?1, 'neha', ?2)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
  )
    .bind(number, NOW.toISOString())
    .run();

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  line = madeUpAgents();
  await approve(TO_US);
  await sets(CARE);
  await keep();
});

it("are on its row once they are live, and on no other kind's", async () => {
  expect(await sent()).toEqual({ care_number: CARE, away_en, away_hi });
  await approve("service_due");
  await keep();
  expect(await sent("service_due")).toBeNull();
});

it("have a caller passed on only while the number set is the one it has", async () => {
  expect(await canPassToCare(env.DB, "sparrow")).toBe(true);
  await sets(OTHER);
  expect(await canPassToCare(env.DB, "sparrow")).toBe(false);
  await sets(CARE);
  expect(await canPassToCare(env.DB, "sparrow")).toBe(true);
  await sets(OTHER);
  await keep(5);
  expect([await canPassToCare(env.DB, "sparrow"), await sent()]).toMatchObject([true, { care_number: OTHER }]);
});

it("have nobody passed on by the rules another provider's agent, or another kind's, was sent", async () => {
  expect(await canPassToCare(env.DB, "finch")).toBe(false);
  await env.DB.prepare("UPDATE call_agents SET kind_id = 'service_due'").run();
  expect(await canPassToCare(env.DB, "sparrow")).toBe(false);
});

it("are in doubt where the answer to their going live is lost, whatever is set meanwhile", async () => {
  await sets(OTHER);
  line.fails = (step) => (step === "live" ? "lost" : null);
  await keep(5);
  expect(await sent()).toBeNull();
  await sets(CARE);
  expect(await canPassToCare(env.DB, "sparrow")).toBe(false);
  line.fails = () => null;
  await keep(25);
  expect(await canPassToCare(env.DB, "sparrow")).toBe(true);
});

it("go with the agent where it was deleted at the provider", async () => {
  line.agents.clear();
  expect((await checkAgents(keeping(24 * 60), null)).found).toEqual([{ kind: TO_US, found: "gone" }]);
  expect(await sent()).toBeNull();
});

it("go with it too where it is found deleted as other rules are sent", async () => {
  await sets(OTHER);
  line.agents.clear();
  await keep(5);
  expect(await sent()).toBeNull();
});

it("are what the daily look holds it against, where they changed since and it was not sent again", async () => {
  await sets(OTHER);
  expect((await checkAgents(keeping(5), null)).found).toEqual([]);
  const [agent] = line.agents.values();
  if (agent === undefined) throw new Error("there is no agent");
  agent.live = "somebody else's words";
  expect((await checkAgents(keeping(24 * 60), null)).found).toEqual([{ kind: TO_US, found: "edited" }]);
});

it("are what a test call of the kind is made with, told of its person as a call to us is", async () => {
  await staffed(NEHA, MOBILE);
  await sets(OTHER);
  const words = { opening_en: "Hello.", opening_hi: "नमस्ते।", brief: "Ask one thing.", voice: "asha" } as const;
  await approve(TO_US, { ...words, scorecard: LINES, never: ["Say a price"], told: ["first_name"] });
  // The draft it came with is behind the one approved now.
  await env.DB.prepare("DELETE FROM call_kind_versions WHERE kind_id = ?1 AND approved_at IS NULL").bind(TO_US).run();
  const kind = await callKind(env.DB, TO_US);
  if (kind === null) throw new Error("no such kind");
  const told: string[] = [];
  const provider = {
    ...{ ...createStubCalling(), name: "sparrow" },
    placeTry: ({ about }: { readonly about: string }) => {
      told.push(about);
      return Promise.resolve({ state: "placed", id: "call-1" } as const);
    },
  };
  const asked = { id: "one", kind: TO_US, team: kind.team, revision: newestOf(kind).revision };
  const rung = await tryKind(
    {
      ...{ db: env.DB, provider, keeper: line.keeper, settings: { allowlist: [] }, log: createLogger() },
      ...{ times: { opens: 0, closes: 24 * 60 }, pause: () => Promise.resolve(), clock: () => NOW },
    },
    { ...asked, caller: "calls_to_us_1", to: NEHA, language: "en" },
    { actor: { kind: "staff", id: NEHA }, requestId: "made-up", now: NOW },
  );
  expect(rung).toEqual({ state: "calling" });
  expect(told[0]).toMatch(/^We know who is calling/);
  const saved = [...line.agents.values()].flatMap(({ versions }) => [...versions.values()]);
  expect(JSON.stringify(saved)).toContain(OTHER);
  expect(await sent()).toMatchObject({ care_number: CARE });
});

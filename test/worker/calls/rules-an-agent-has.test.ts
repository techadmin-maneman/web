// The rules ops set, as the agent that answers our line has them (src/domain/calls/keeping-agents.ts): kept on its row once
// they are live, in doubt while they go live, and held against it by the daily look. Every number and word is made up.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { canPassToCare } from "../../../src/domain/calls/call-rules.ts";
import { checkAgents } from "../../../src/domain/calls/checking-agents.ts";
import { agentRows, keepAgents } from "../../../src/domain/calls/keeping-agents.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { CALL_RULES } from "../../../src/policy/call-rules.ts";
import { captureLogs, markDatabase, NOW } from "../basics.ts";
import { approve, madeUpAgents } from "./made-up-agents.ts";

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

it("are what the daily look holds it against, where they changed since and it was not sent again", async () => {
  await sets(OTHER);
  expect((await checkAgents(keeping(5), null)).found).toEqual([]);
  const [agent] = line.agents.values();
  if (agent === undefined) throw new Error("there is no agent");
  agent.live = "somebody else's words";
  expect((await checkAgents(keeping(24 * 60), null)).found).toEqual([{ kind: TO_US, found: "edited" }]);
});

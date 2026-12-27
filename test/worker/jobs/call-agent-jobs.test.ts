// The cron's part in the agents of the kinds of call (src/scheduled/call-agent-jobs.ts). Every word is made up.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it, vi } from "vitest";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { CALL_AGENT_JOBS } from "../../../src/scheduled/call-agent-jobs.ts";
import type { CronContext } from "../../../src/scheduled/cron.ts";
import { captureLogs, markDatabase, NOW } from "../basics.ts";
import { madeUpAgents } from "../calls/made-up-agents.ts";

const keep = CALL_AGENT_JOBS.find(({ name }) => name === "call_agents");
let line: ReturnType<typeof madeUpAgents>;
const alertOnce = vi.fn(() => Promise.resolve());
const resolveAlert = vi.fn(() => Promise.resolve());

/** One run with calls off, so many minutes on. */
const run = (minutes: number, callAgents: unknown = line.keeper) => {
  const now = () => new Date(NOW.getTime() + minutes * 60_000);
  const deps = { calling: null, callAgents, now, alertOnce, resolveAlert };
  return keep?.run({ env, deps, log: createLogger(), budget: createCallBudget(40) } as unknown as CronContext);
};

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  vi.clearAllMocks();
  line = madeUpAgents();
  await env.DB.prepare(
    `UPDATE call_kind_versions SET approved_by = 'neha', approved_at = ?1, shape = json_set(shape, '$.brief', 'Ask.',
       '$.opening_en', 'Hello', '$.opening_hi', 'नमस्ते', '$.voice', 'asha') WHERE kind_id = 'demo_booking'`,
  )
    .bind(NOW.toISOString())
    .run();
});

it("keeps the agents while calls are off, and does nothing where no provider is set up", async () => {
  await run(0, null);
  expect(line.asked).toEqual([]);
  await run(0);
  expect(line.agents.size).toBe(1);
  expect(alertOnce).not.toHaveBeenCalled();
});

it("tells of a provider that can't be reached only after an hour, and closes it once it can", async () => {
  line.fails = () => "unreachable";
  for (const minutes of [0, 15, 30, 45]) await run(minutes);
  expect(alertOnce).not.toHaveBeenCalled();
  await run(60);
  expect(alertOnce).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ key: "call_agents_unreachable" }));
  line.fails = () => null;
  await run(75);
  expect(resolveAlert).toHaveBeenCalledWith(
    "call_agent_not_updated:demo_booking",
    "call_agents_unreachable",
    "call_agents_key",
  );
});

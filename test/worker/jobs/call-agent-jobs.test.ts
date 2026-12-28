// The cron's part in the agents of the kinds of call (src/scheduled/call-agent-jobs.ts). Every word is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { CALL_AGENT_JOBS } from "../../../src/scheduled/call-agent-jobs.ts";
import type { CronContext } from "../../../src/scheduled/cron.ts";
import { captureLogs, markDatabase, NOW } from "../basics.ts";
import { madeUpAgents } from "../calls/made-up-agents.ts";

const keep = CALL_AGENT_JOBS.find(({ name }) => name === "call_agents");
let line: ReturnType<typeof madeUpAgents>;
let logs: ReturnType<typeof captureLogs>;
const alertOnce = vi.fn(() => Promise.resolve());
const resolveAlert = vi.fn(() => Promise.resolve());

/** One run so many minutes on, with calls off where nobody is given to place them. */
const run = (minutes: number, callAgents: unknown = line.keeper, calling: unknown = null) => {
  const now = () => new Date(NOW.getTime() + minutes * 60_000);
  const deps = { calling, callAgents, now, alertOnce, resolveAlert };
  return keep?.run({ env, deps, log: createLogger(), budget: createCallBudget(40) } as unknown as CronContext);
};

beforeEach(async () => {
  logs = captureLogs();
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

describe("the number ops set", () => {
  const LINE = "+919810000082";
  const answeredBy = () => line.numbers.get("n-1")?.agent;
  const isOn = (minutes: number) => run(minutes, line.keeper, {});
  const told = () => expect.objectContaining({ key: "call_line" }) as unknown;

  beforeEach(async () => {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO call_agents (kind_id, provider, agent_id, live_version, kind_version)
         VALUES ('calls_to_us', 'sparrow', 'our-agent', 'live', 1)`,
      ),
      env.DB.prepare("INSERT INTO call_rules (key, value, set_by, set_at) VALUES ('line_number', ?1, 'neha', ?2)").bind(
        LINE,
        NOW.toISOString(),
      ),
    ]);
    line.numbers.set("n-1", { id: "n-1", number: LINE, agent: null });
  });

  it("is answered while calls are on, and by nobody once they are off, whether or not an agent could be brought in step", async () => {
    await run(0);
    expect(answeredBy()).toBeNull();
    line.fails = (step) => (step === "list" ? "unreachable" : null);
    await isOn(5);
    expect(answeredBy()).toBe("our-agent");
    expect(resolveAlert).toHaveBeenCalledWith("call_line", "call_line_held");
    await run(10);
    expect(answeredBy()).toBeNull();
    expect(alertOnce).not.toHaveBeenCalled();
  });

  it("is answered though the work on the agents broke off", async () => {
    line.fails = (step) => {
      if (step === "list") throw new Error("broke off");
      return null;
    };
    await expect(isOn(0)).rejects.toThrow("broke off");
    expect(answeredBy()).toBe("our-agent");
  });

  it.each([
    [
      "is not on the account",
      () => {
        line.numbers.clear();
      },
      "no such number",
    ],
    [
      "is another agent's",
      () => {
        line.others.add("somebody-elses");
        line.numbers.set("n-1", { id: "n-1", number: LINE, agent: "somebody-elses" });
      },
      "Another agent",
    ],
    ["is refused", () => void (line.fails = (step) => (step === "link" ? "refused" : null)), "would not link it"],
  ])("is told of where it %s, with why and without the number", async (_, make, why) => {
    make();
    await isOn(0);
    expect(alertOnce).toHaveBeenCalledExactlyOnceWith(told());
    const said = JSON.stringify(alertOnce.mock.calls);
    expect(said).toContain(why);
    expect(said).not.toContain(LINE.slice(1));
    expect(resolveAlert).not.toHaveBeenCalledWith("call_line");
  });

  it("is told of as still answered, and not as unanswered, where the provider will not let it go", async () => {
    await isOn(0);
    line.fails = (step) => (step === "unlink" ? "refused" : null);
    resolveAlert.mockClear();
    await run(5);
    expect(answeredBy()).toBe("our-agent");
    expect(alertOnce).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ key: "call_line_held" }));
    const said = JSON.stringify(alertOnce.mock.calls);
    expect(said).toContain("still answers");
    expect(said).not.toContain(LINE.slice(1));
    expect(resolveAlert.mock.calls.flat()).toContain("call_line");
    expect(resolveAlert.mock.calls.flat()).not.toContain("call_line_held");
    line.fails = () => null;
    await run(10);
    expect(answeredBy()).toBeNull();
    expect(resolveAlert.mock.calls.flat()).toContain("call_line_held");
  });

  it("is left to the next look, with nobody told, where the provider does not answer", async () => {
    line.fails = (step) => (step === "link" ? "unreachable" : null);
    await isOn(0);
    expect(alertOnce).not.toHaveBeenCalledWith(told());
    expect(resolveAlert).not.toHaveBeenCalledWith("call_line");
    expect(JSON.stringify(logs.lines())).toContain("call_line_not_kept");
  });
});

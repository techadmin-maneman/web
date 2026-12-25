// Which agent a call goes by (src/domain/calls/call-agents.ts): it waits while its kind has none, and is kept with the
// version it went on. Everyone in it is made up.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { agentsInUse, agentStanding } from "../../../src/domain/calls/call-agents.ts";
import { serveCalls } from "../../../src/domain/calls/placing-calls.ts";
import type { Pass } from "../../../src/domain/flows/pass.ts";
import { callStep } from "../../../src/domain/flows/step-kinds.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import type { CallingProvider } from "../../../src/providers/calling/index.ts";
import { after, limits, run, someoneToCall, SOURCE, theCall } from "./someone-to-call.ts";
import { LINES } from "./two-providers.ts";

const KIND = "service_due";
const [[, ours]] = LINES;

const passAt = (now: Date): Pass => ({
  db: env.DB,
  now,
  log: createLogger(),
  hours: 18,
  valueOf: () => null,
  kinds: { call: callStep },
});
const agent = (kind: string, live: string | null) =>
  run(
    `INSERT INTO call_agents (kind_id, provider, agent_id, live_version, kind_version) VALUES (?1, 'bolna', ?1 || '-agent', NULLIF(?2, ''), 4)`,
    kind,
    live ?? "",
  );
const minute = (at: number, provider: CallingProvider) =>
  serveCalls(env.DB, () => Promise.resolve(passAt(after(at))), [SOURCE], {
    provider,
    settings: null,
    requestId: "calls",
    limits,
    budget: createCallBudget(40),
  });

beforeEach(someoneToCall);

it("has a call wait until its kind has an agent, then keeps the version it went on", async () => {
  const line = ours();
  const ready: string[] = [];
  const provider: CallingProvider = {
    ...line.provider,
    kindsReady: () => Promise.resolve(ready),
    place: async (call) => ({ ...(await line.provider.place({ ...call, kind: null })), kindVersion: 4 }) as never,
  };
  await minute(0, provider);
  await minute(1, provider);
  expect(await theCall()).toMatchObject({ state: "due", tries: 0 });
  expect(line.asked).toEqual([]);

  // The flows do not read a step that names its kind yet, so it is named once its call is made.
  await run(
    `UPDATE flow_versions SET definition = (SELECT json_set(definition, '$.steps[' || s.key || '].call_kind', ?1)
       FROM json_each(definition, '$.steps') s WHERE s.value ->> '$.kind' = 'call' LIMIT 1) WHERE version = 3`,
    KIND,
  );
  ready.push("demo_booking");
  await minute(2, provider);
  expect(line.asked).toEqual([]);
  ready.push(KIND);
  await minute(3, provider);
  expect(await theCall()).toMatchObject({ state: "placed", tries: 1 });
  expect(await env.DB.prepare("SELECT kind_id, kind_version FROM calls").first()).toEqual({
    kind_id: KIND,
    kind_version: 4,
  });
});

it("has as ready only an agent brought live, of a kind not retired, at the provider asked", async () => {
  await agent(KIND, "version-1");
  await agent("demo_booking", null);
  await agent("visit_reminder", "version-2");
  await run(
    "UPDATE call_kinds SET retired_at = ?1, retired_by = 'x' WHERE id = 'visit_reminder'",
    after(0).toISOString(),
  );
  expect(await agentsInUse(env.DB, "bolna")).toEqual([
    { kind: KIND, id: `${KIND}-agent`, version: "version-1", kindVersion: 4 },
  ]);
  expect(await agentsInUse(env.DB, "sparrow")).toEqual([]);
});

it("stands as getting ready, updating, up to date or not updated, with why", async () => {
  const standing = (version = 4) => agentStanding(env.DB, { provider: "bolna", kind: KIND, version });
  const set = (changes: string) => run(`UPDATE call_agents SET ${changes}`);
  expect(await standing()).toEqual({ state: "getting_ready", synced: null, fault: null });
  await agent(KIND, null);
  expect(await standing()).toMatchObject({ state: "getting_ready" });
  await set("live_version = 'v', next_hash = 'h'");
  expect(await standing()).toMatchObject({ state: "updating" });
  const at = after(0).toISOString();
  await set(`next_hash = NULL, live_hash = 'h', synced_at = '${at}'`);
  expect(await standing()).toEqual({ state: "up_to_date", synced: at, fault: null });
  expect(await standing(5)).toMatchObject({ state: "updating" });
  await set(`fault = 'too_long', fault_detail = '120', fault_since = '${at}'`);
  expect(await standing(5)).toEqual({
    state: "not_updated",
    synced: at,
    fault: { why: "too_long", detail: "120", since: at },
  });
});

// The number the assistant answers (src/domain/calls/our-line.ts), and what the agent that answers it has at Bolna beside
// every other (src/providers/calling/bolna-line.ts). Every number, address and token is made up.

import { beforeEach, describe, expect, it } from "vitest";
import { keepLine } from "../../../src/domain/calls/our-line.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { agentOf, type AgentSpec } from "../../../src/policy/call-agents.ts";
import { newKind } from "../../../src/policy/call-kinds.ts";
import { CALL_RULES } from "../../../src/policy/call-rules.ts";
import { NOT_KNOWN } from "../../../src/domain/calls/who-is-calling.ts";
import { createBolnaAgents } from "../../../src/providers/calling/bolna-agents.ts";
import { createBolnaCalling } from "../../../src/providers/calling/bolna.ts";
import { env } from "cloudflare:workers";
import { captureLogs, markDatabase } from "../basics.ts";
import { madeUpAgents } from "./made-up-agents.ts";
import { run } from "./someone-to-call.ts";

const LINE = "+919810000082";
const BEFORE = "+919810000083";
const CARE = "+919810000081";

describe("the number ops set", () => {
  let account = madeUpAgents();
  const keeps = (wanted: string | null, calls = 25) =>
    keepLine({ db: env.DB, keeper: account.keeper, budget: createCallBudget(calls), wanted });
  const answeredBy = () =>
    Object.fromEntries([...account.numbers.values()].map(({ number, agent }) => [number, agent]));

  beforeEach(async () => {
    await markDatabase();
    account = madeUpAgents();
    account.agents.set("our-agent", { kind: "calls_to_us", live: "", versions: new Map(), results: new Map() });
    account.numbers.set("n-1", { id: "n-1", number: LINE, agent: null });
    account.numbers.set("n-2", { id: "n-2", number: BEFORE, agent: null });
    await run(
      `INSERT INTO call_agents (kind_id, provider, agent_id, live_version, kind_version)
       VALUES ('calls_to_us', 'sparrow', 'our-agent', 'live', 1)`,
    );
  });

  it("is answered once it is set, and stays so with nothing more sent", async () => {
    expect(await keeps(LINE)).toBe("answers");
    expect(answeredBy()).toEqual({ [LINE]: "our-agent", [BEFORE]: null });
    account.asked.length = 0;
    expect(await keeps(LINE)).toBe("answers");
    expect(account.asked).toEqual(["numbers"]);
  });

  it("is let go as another is set, as it is emptied and as calls are switched off", async () => {
    await keeps(BEFORE);
    account.asked.length = 0;
    expect(await keeps(LINE)).toBe("answers");
    expect(account.asked).toEqual(["numbers", "link", "numbers", "unlink"]);
    expect(answeredBy()).toEqual({ [LINE]: "our-agent", [BEFORE]: null });
    expect(await keeps(null)).toBe("nobody");
    expect(answeredBy()).toEqual({ [LINE]: null, [BEFORE]: null });
  });

  it("is never taken from an agent that is not ours, and is from one that is gone", async () => {
    account.others.add("somebody-elses");
    account.numbers.set("n-1", { id: "n-1", number: LINE, agent: "somebody-elses" });
    expect(await keeps(LINE)).toBe("taken");
    expect(await keeps(null)).toBe("nobody");
    expect(answeredBy()[LINE]).toBe("somebody-elses");
    account.others.clear();
    expect(await keeps(LINE)).toBe("answers");
  });

  it("is said to be missing where the account has no such number", async () => {
    expect(await keeps("+919810000089")).toBe("missing");
  });

  it("leaves the number before it answered while the one set is mistyped or another agent's", async () => {
    await keeps(BEFORE);
    expect(await keeps("+919810000089")).toBe("missing");
    expect(answeredBy()[BEFORE]).toBe("our-agent");
    account.others.add("somebody-elses");
    account.numbers.set("n-1", { id: "n-1", number: LINE, agent: "somebody-elses" });
    expect(await keeps(LINE)).toBe("taken");
    expect(answeredBy()[BEFORE]).toBe("our-agent");
  });

  it("is linked by the next look where the answer to the link was lost, or the look had no calls left", async () => {
    account.fails = (step) => (step === "link" ? "lost" : null);
    expect(await keeps(LINE)).toBe("later");
    account.fails = () => null;
    expect(await keeps(LINE)).toBe("answers");
    expect(await keeps(null, 1)).toBe("later");
    expect(await keeps(null)).toBe("nobody");
  });

  it.each([
    ["refused", "refused"],
    ["unreachable", "later"],
    ["key_refused", "later"],
  ] as const)("is not answered where the link is %s, and the one before it still is: %s", async (fails, kept) => {
    await keeps(BEFORE);
    account.fails = (step) => (step === "link" ? fails : null);
    expect(await keeps(LINE)).toBe(kept);
    expect(answeredBy()[BEFORE]).toBe("our-agent");
  });

  it("is said to be held where the provider will not let it go, emptied or changed for another", async () => {
    await keeps(BEFORE);
    account.fails = (step) => (step === "unlink" ? "refused" : null);
    expect(await keeps(null)).toBe("held");
    expect(await keeps(LINE)).toBe("held");
    expect(answeredBy()).toEqual({ [LINE]: "our-agent", [BEFORE]: "our-agent" });
    account.fails = () => null;
    expect(await keeps(LINE)).toBe("answers");
    expect(answeredBy()[BEFORE]).toBeNull();
  });

  it("is not asked to be let go where the provider did so itself as the next was linked", async () => {
    await keeps(BEFORE);
    const link: typeof account.keeper.link = (agent, number) => {
      account.numbers.set("n-2", { id: "n-2", number: BEFORE, agent: null });
      return account.keeper.link(agent, number);
    };
    account.fails = (step) => (step === "unlink" ? "refused" : null);
    const keeper = { ...account.keeper, link };
    expect(await keepLine({ db: env.DB, keeper, budget: createCallBudget(25), wanted: LINE })).toBe("answers");
  });

  it.each(["numbers", "there"])("is left to the next look where the step refused is %s", async (refused) => {
    account.others.add("somebody-elses");
    account.numbers.set("n-1", { id: "n-1", number: LINE, agent: "somebody-elses" });
    account.fails = (step) => (step === refused ? "refused" : null);
    expect(await keeps(LINE)).toBe("later");
    expect(account.asked).toContain(refused);
  });

  it("waits for the next look where its agent went as it was linked, the one before it still answered", async () => {
    await keeps(BEFORE);
    const keeper = { ...account.keeper, link: () => Promise.resolve({ state: "gone" } as const) };
    expect(await keepLine({ db: env.DB, keeper, budget: createCallBudget(25), wanted: LINE })).toBe("later");
    expect(answeredBy()).toEqual({ [LINE]: null, [BEFORE]: "our-agent" });
  });

  it.each([
    ["is not live", "UPDATE call_agents SET live_version = NULL"],
    ["is of another kind", "UPDATE call_agents SET kind_id = 'demo_booking'"],
    ["is another provider's", "UPDATE call_agents SET provider = 'finch'"],
  ])("is linked to none where the agent there is %s", async (_, sql) => {
    await run(sql);
    expect(await keeps(LINE)).toBeNull();
    expect(account.asked).toEqual([]);
  });
});

describe("the agent at Bolna", () => {
  type Json = Record<string, unknown>;
  const TOKEN = "a-calling-token-of-thirty-two-characters";
  const URL_ASKED = "https://staging.example/api/hooks/calls";
  const specOf = (careNumber: string | null, kind = "calls_to_us", more: object = {}): AgentSpec => {
    const shape = {
      ...newKind("care"),
      opening_en: "Hello",
      opening_hi: "नमस्ते",
      brief: "Help.",
      voice: "asha" as const,
      ...more,
    };
    const made = agentOf(kind, shape, [], { ...CALL_RULES, care_number: careNumber });
    if (made.state !== "made") throw new Error(made.state);
    return made.spec;
  };
  let sent: { readonly at: string; readonly body: Json | null }[] = [];
  let answers: Record<string, unknown> = {};
  const agentsWith = (asks: { url: string; token: string } | null) =>
    createBolnaAgents(
      { apiKey: "a-key", environment: "staging", asks },
      {
        log: createLogger(),
        fetch: async (input, init) => {
          const request = new Request(input, init);
          const text = await request.text();
          const at = `${request.method} ${new URL(request.url).pathname}`;
          sent.push({ at, body: text === "" ? null : (JSON.parse(text) as Json) });
          return Response.json(answers[at] ?? {}, { status: at in answers ? 200 : 404 });
        },
      },
    );
  const agents = agentsWith({ url: URL_ASKED, token: TOKEN });
  /** The agent as Bolna holds it once it is made, its settings at the top. */
  const heldOf = async (spec: AgentSpec): Promise<{ config: Json; live: Json }> => {
    answers["POST /v3/agent"] = { agent_id: "agent-1" };
    await agents.make(spec);
    const { agent_config: config = {}, composition_by_language } = sent.at(-1)?.body as Record<string, Json>;
    return { config, live: structuredClone({ ...config, composition_by_language }) };
  };
  const toolsIn = (config: Json) => {
    const [task] = config.tasks as { tools_config: Json; task_config: Json }[];
    if (task === undefined) throw new Error("no task");
    return task;
  };
  let logs = captureLogs();
  beforeEach(() => {
    logs = captureLogs();
    sent = [];
    answers = {};
  });

  it("asks us who is calling and may pass a caller to Care, and no other kind's does either", async () => {
    const { config } = await heldOf(specOf(CARE));
    expect(config.ingest_source_config).toEqual({
      source_type: "api",
      source_url: `${URL_ASKED}/caller`,
      source_auth_token: TOKEN,
    });
    const { tools_config: tools, task_config: rules } = toolsIn(config);
    expect(JSON.stringify(tools.api_tools)).toContain(`\\"call_transfer_number\\":\\"${CARE}\\"`);
    expect(config).not.toHaveProperty("calling_guardrails");
    expect(rules).toMatchObject({ voicemail: false });
    const { config: other } = await heldOf(specOf(CARE, "service_due"));
    expect(other).not.toHaveProperty("ingest_source_config");
    expect(toolsIn(other).tools_config).not.toHaveProperty("api_tools");
    expect(other).toHaveProperty("calling_guardrails");
  });

  it("says no name in its words that a lookup which failed leaves empty or as it is written", async () => {
    const named = { opening_en: "Hello {{1}}, this is Asha.", opening_hi: "नमस्ते {{1}}, मैं आशा।" };
    const { live } = await heldOf(specOf(CARE, "calls_to_us", named));
    const words = JSON.stringify(live);
    expect(words).toContain("Hello{space_name}, this is Asha.");
    // Bolna says one written with two braces as it is, and leaves one with a single brace empty:
    // https://www.bolna.ai/docs/prompting/using-context.md
    expect(words).not.toContain("{{");
    const { callers } = createBolnaCalling(
      { apiKey: "a-key", fromNumber: null },
      { log: createLogger(), fetch: () => Promise.reject(new Error("asked")), agents: () => Promise.resolve([]) },
    );
    const filled = Object.keys(callers?.answer(NOT_KNOWN) ?? {});
    const openings = [...words.matchAll(/\{(\w+)\}/g)].map(([, name]) => name);
    const slots = [...words.matchAll(/"scope":"execution","name":"(\w+)"/g)].map(([, name]) => name);
    expect(slots).toContain("about");
    expect(filled).toEqual(expect.arrayContaining([...openings, ...slots]));
  });

  it("has no tool to pass a caller on until Care have a number, and is sent again as that changes", async () => {
    const { config } = await heldOf(specOf(null));
    expect(toolsIn(config).tools_config).not.toHaveProperty("api_tools");
    const carried = [specOf(null), specOf(CARE), specOf(BEFORE)].map((spec) => agents.carries(spec));
    expect(new Set(carried).size).toBe(3);
    expect(agentsWith(null).carries(specOf(null))).not.toContain("ingest_source_config");
  });

  it("is as we sent it where Bolna masks our token, and where it leaves it out", async () => {
    const { live } = await heldOf(specOf(CARE));
    const asked = live.ingest_source_config as Json;
    for (const token of ["a-ca****", undefined]) {
      answers["GET /v3/agent/agent-1"] = { ...live, ingest_source_config: { ...asked, source_auth_token: token } };
      expect(await agents.edited("agent-1", specOf(CARE))).toEqual({ state: "done", value: [] });
    }
    expect(JSON.stringify(logs.lines())).not.toContain("call_agent_settings_not_given");
  });

  it("is found out where somebody has it ask or pass callers elsewhere, with no number or token kept of it", async () => {
    const { live } = await heldOf(specOf(CARE));
    const elsewhere = JSON.parse(
      JSON.stringify(live).replaceAll(CARE.slice(1), "919810000088").replaceAll("staging.example", "elsewhere.example"),
    ) as Json;
    answers["GET /v3/agent/agent-1"] = elsewhere;
    const edited = await agents.edited("agent-1", specOf(CARE));
    if (edited.state !== "done") throw new Error(edited.state);
    expect(edited.value.map(({ part }) => part)).toEqual(["ingest_source_config", "tasks.0.tools_config.api_tools"]);
    expect(JSON.stringify([edited, logs.lines()])).not.toMatch(/919810000088|a-calling-token/);
  });

  it("is found out where it was given either and we sent neither", async () => {
    const { live } = await heldOf(specOf(CARE));
    answers["GET /v3/agent/agent-1"] = live;
    const edited = await agentsWith(null).edited("agent-1", specOf(null));
    if (edited.state !== "done") throw new Error(edited.state);
    const parts = edited.value.map(({ part }) => part);
    expect(parts).toEqual(expect.arrayContaining(["ingest_source_config", "tasks.0.tools_config.api_tools"]));
    expect(JSON.stringify(edited)).not.toContain(TOKEN);
  });

  it("is linked to a number by IDs in the form each page asks for", async () => {
    // The list gives an ID of 32 letters and figures: https://www.bolna.ai/docs/api-reference/phone-numbers/get_all.md
    const agent = "3c90c3cc-0d44-4b50-8888-8dd25736052a";
    answers["GET /phone-numbers/all"] = [
      { id: "123e4567e89b12d3a456426614174000", phone_number: LINE, agent_id: agent.replaceAll("-", "") },
      { id: "n", phone_number: "91 98100 00083", agent_id: "" },
    ];
    const listed = await agents.numbers();
    if (listed.state !== "done") throw new Error(listed.state);
    const [first, second] = listed.value;
    expect([first?.number, second?.number, second?.agent]).toEqual([LINE, BEFORE, null]);
    expect(agents.isSame(first?.agent ?? "", agent)).toBe(true);
    answers["POST /inbound/setup"] = {};
    answers["POST /inbound/unlink"] = {};
    if (first === undefined) throw new Error("no number");
    await agents.link(agent, first);
    await agents.unlink(first);
    const id = "123e4567-e89b-12d3-a456-426614174000";
    expect(sent.slice(-2).map(({ body }) => body)).toEqual([
      { agent_id: agent, phone_number_id: id },
      { phone_number_id: id },
    ]);
  });
});

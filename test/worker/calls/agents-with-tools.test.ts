// The tools an agent has at Bolna to ask us for free times, book a demo and move a visit
// (src/providers/calling/bolna-tools.ts), as its documentation has a tool. Everything here is made up.

import { beforeEach, expect, it } from "vitest";
import { createLogger } from "../../../src/log.ts";
import { agentOf, type AgentSpec } from "../../../src/policy/call-agents.ts";
import { type CallKindShape, newKind } from "../../../src/policy/call-kinds.ts";
import { CALL_RULES } from "../../../src/policy/call-rules.ts";
import { createBolnaAgents } from "../../../src/providers/calling/bolna-agents.ts";
import { captureLogs } from "../basics.ts";

type Json = Record<string, unknown>;
interface Tool {
  readonly name: string;
  readonly key: string;
  readonly pre_call_message: Record<string, string>;
  readonly parameters: { readonly properties: Json; readonly required: string[] };
}
interface Tools {
  readonly tools: Tool[];
  readonly tools_params: Record<string, Json>;
}
const TOKEN = "a-calling-token-of-thirty-two-characters";
const CARE = "+919810000081";
const AT = "https://staging.example/api/hooks/calls";
const TOOLS_AT = "tasks.0.tools_config.api_tools";

const specOf = (books: CallKindShape["books"], kind = "service_due"): AgentSpec => {
  const words = { opening_en: "Hello", opening_hi: "नमस्ते", brief: "Help.", voice: "asha" as const };
  const made = agentOf(kind, { ...newKind("care"), ...words, books }, [], { ...CALL_RULES, care_number: CARE });
  if (made.state !== "made") throw new Error(made.state);
  return made.spec;
};

let made: Record<string, Json> = {};
let held: unknown;
const agents = createBolnaAgents(
  { apiKey: "a-key", environment: "staging", asks: { url: AT, token: TOKEN } },
  {
    log: createLogger(),
    fetch: async (input, init) => {
      const request = new Request(input, init);
      if (request.method === "GET") return Response.json(held);
      made = await request.json();
      return Response.json({ agent_id: "agent-1" }, { status: 201 });
    },
  },
);
const toolsIn = (config: Json | undefined) =>
  (config?.tasks as { tools_config: { api_tools?: Tools } }[] | undefined)?.[0]?.tools_config ?? {};
const toolsOf = async (spec: AgentSpec): Promise<Tools> => {
  await agents.make(spec);
  return toolsIn(made.agent_config).api_tools ?? { tools: [], tools_params: {} };
};
let logs = captureLogs();
beforeEach(() => {
  logs = captureLogs();
});

it.each([
  ["none", "service_due", []],
  ["demo", "service_due", ["free_times", "book_demo"]],
  ["move", "service_due", ["free_times", "move_visit"]],
  ["both", "service_due", ["free_times", "book_demo", "move_visit"]],
  ["none", "calls_to_us", ["transfer_call"]],
  ["both", "calls_to_us", ["transfer_call", "free_times", "book_demo", "move_visit"]],
] as const)("has the tools of a kind that may book %s, for %s", async (books, kind, names) => {
  const { tools, tools_params } = await toolsOf(specOf(books, kind));
  expect(tools.map(({ name }) => name)).toEqual(names);
  expect(Object.keys(tools_params)).toEqual(names);
});

it("asks each of our routes with our token, and sends all it has as text", async () => {
  const { tools, tools_params } = await toolsOf(specOf("both"));
  const sends = (...names: string[]) => Object.fromEntries(names.map((name) => [name, `%(${name})s`]));
  const asked = { method: "POST", api_token: `Bearer ${TOKEN}`, headers: { "Content-Type": "application/json" } };
  expect(tools_params).toEqual({
    free_times: { ...asked, url: `${AT}/times`, param: sends("reference", "day", "pincode") },
    book_demo: { ...asked, url: `${AT}/demo`, param: sends("reference", "day", "time", "pincode", "name", "messages") },
    move_visit: { ...asked, url: `${AT}/move`, param: sends("reference", "day", "time", "messages") },
  });
  expect(tools.map(({ parameters }) => parameters.required)).toEqual([
    ["reference"],
    ["reference", "day", "time"],
    ["reference", "day", "time"],
  ]);
  for (const { name, key, parameters, pre_call_message: says } of tools) {
    expect(key).toBe("custom_task");
    // "The name in properties must be identical to the name in param": the documentation's page of a tool.
    expect(Object.keys(parameters.properties)).toEqual(Object.keys(tools_params[name]?.param as Json));
    expect(Object.keys(says)).toEqual(["en", "hi"]);
    expect(says.en).toMatch(/^One moment, .* It takes a few seconds\.$/);
    expect(says.en).not.toMatch(/booked|moved/);
  }
});

const readBack = async (spec: AgentSpec, change: (tools: Tools) => unknown) => {
  await agents.make(spec);
  const { agent_config, composition_by_language } = structuredClone(made);
  held = { ...agent_config, composition_by_language };
  const config = toolsIn(agent_config);
  if (config.api_tools === undefined) throw new Error("no tools");
  const other = change(config.api_tools);
  if (other !== undefined) Object.assign(config, { api_tools: other });
  const edited = await agents.edited("agent-1", spec);
  if (edited.state !== "done") throw new Error(edited.state);
  expect(JSON.stringify([edited, logs.lines()])).not.toContain(TOKEN);
  return edited.value.map(({ part }) => part);
};
const paramsOf = (tools: Tools, name = "book_demo"): Json => {
  const params = tools.tools_params[name];
  if (params === undefined) throw new Error(`no ${name}`);
  return params;
};

it.each<readonly [string, (tools: Tools) => unknown]>([
  ["is as we sent it", () => undefined],
  ["has our token masked", (tools) => void (paramsOf(tools).api_token = "Bear****")],
  ["leaves our token out", (tools) => void (paramsOf(tools).api_token = undefined)],
  ["has what a tool sends as text", (tools) => void (paramsOf(tools).param = JSON.stringify(paramsOf(tools).param))],
  ["has the tools as text", (tools) => ({ ...tools, tools: JSON.stringify(tools.tools) })],
  ["has a webhook of nothing", (tools) => void (paramsOf(tools).pre_call_webhook_param = {})],
  ["has a webhook of none", (tools) => void (paramsOf(tools).pre_call_webhook_url = null)],
])("is no change of anybody's where it %s", async (_what, change) => {
  for (const kind of ["service_due", "calls_to_us"]) expect(await readBack(specOf("both", kind), change)).toEqual([]);
  expect(JSON.stringify(logs.lines())).not.toContain("call_agent_settings_not_given");
});

it.each<readonly [string, (tools: Tools) => unknown]>([
  ["a tool added", (tools) => void tools.tools.push({ ...tools.tools[0], name: "look_up" } as Tool)],
  ["a tool taken out", (tools) => void tools.tools.pop()],
  ["another address", (tools) => void (paramsOf(tools).url = "https://elsewhere.example/demo")],
  ["another thing sent", (tools) => void (paramsOf(tools).param = { reference: "one", day: "2026-01-31" })],
  [
    "a field added to one",
    (tools) => void Object.assign(tools.tools[1]?.parameters.properties ?? {}, { card: { description: "Ask it" } }),
  ],
  [
    "an address added to one",
    (tools) => void Object.assign(tools.tools[1] ?? {}, { value: { url: "https://x.example" } }),
  ],
  [
    "something added to what one sends",
    (tools) => void Object.assign(paramsOf(tools).param as Json, { more: "%(more)s" }),
  ],
  ["somebody told first", (tools) => void (paramsOf(tools).pre_call_webhook_url = "https://elsewhere.example")],
])("is found out where there is %s", async (_what, change) => {
  for (const kind of ["service_due", "calls_to_us"])
    expect(await readBack(specOf("both", kind), change)).toEqual([TOOLS_AT]);
});

it("keeps no token where all its settings come back as one text", async () => {
  await agents.make(specOf("both"));
  const { agent_config, composition_by_language } = structuredClone(made);
  held = { ...agent_config, composition_by_language, tasks: JSON.stringify(agent_config?.tasks) };
  const edited = await agents.edited("agent-1", specOf("both"));
  expect(edited).toMatchObject({ state: "done", value: [{ part: "tasks" }] });
  expect(JSON.stringify([edited, logs.lines()])).not.toContain(TOKEN);
});

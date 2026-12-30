// Our agents at Bolna (src/providers/calling/bolna-agents.ts), against answers in the words of its documentation, each
// quoted with its address. Everything said is made up.

import { beforeEach, describe, expect, it } from "vitest";
import { createLogger } from "../../../src/log.ts";
import { agentOf, briefChanged, type AgentSpec } from "../../../src/policy/call-agents.ts";
import { MODELS, newKind, VOICES, type CallKindShape } from "../../../src/policy/call-kinds.ts";
import { CALL_RULES } from "../../../src/policy/call-rules.ts";
import { createBolnaAgents } from "../../../src/providers/calling/bolna-agents.ts";
import { keyIn } from "../../../src/providers/calling/bolna-questions.ts";
import { captureLogs } from "../basics.ts";

type Json = Record<string, unknown>;
const SHAPE: CallKindShape = {
  ...newKind("care"),
  opening_en: "Hello {{1}}",
  opening_hi: "नमस्ते {{1}}",
  brief: "Ask how the week went.",
  voice: "asha",
  finds: [
    { key: "well", name: "All well", type: "yes_no" },
    { key: "day", name: "Day they want", type: "day" },
    { key: "why", name: "What holds them back", type: "one_of", options: ["Time", "Family"] },
  ],
};
function specOf(changes: Partial<CallKindShape> = {}): AgentSpec {
  const made = agentOf("service_due", { ...SHAPE, ...changes }, [], CALL_RULES);
  if (made.state !== "made") throw new Error(made.state);
  return made.spec;
}

let sent: { readonly method: string; readonly path: string; readonly body: Json | null }[];
let answers: Record<string, () => Response>;
const agents = createBolnaAgents(
  { apiKey: "a-key", environment: "staging" },
  {
    log: createLogger(),
    fetch: async (input, init) => {
      const request = new Request(input, init);
      const path = new URL(request.url).pathname;
      const text = await request.text();
      sent.push({ method: request.method, path, body: text === "" ? null : (JSON.parse(text) as Json) });
      const answer = answers[`${request.method} ${path}`];
      if (answer === undefined) throw new Error(`nothing answers ${request.method} ${path}`);
      return answer();
    },
  },
);
beforeEach(() => {
  captureLogs();
  sent = [];
  answers = {};
});

it("makes an agent in our name, with its prompt in both languages and what a call brings as variables", async () => {
  // "Returns HTTP 201 with { agent_id, state: created }": https://www.bolna.ai/docs/api-reference/agent/v3/create.md
  answers["POST /v3/agent"] = () => Response.json({ agent_id: "agent-1", state: "created" }, { status: 201 });
  expect(await agents.make(specOf())).toEqual({ state: "done", value: "agent-1" });
  const body = sent[0]?.body as { agent_config: Json; composition_by_language: Record<string, Json[]> };
  expect(body.agent_config).toMatchObject({
    agent_name: "maneman/staging/service_due",
    agent_welcome_message: "नमस्ते{space_name}",
  });
  expect(body).not.toHaveProperty("agent_prompts");
  for (const language of ["en", "hi"])
    expect(body.composition_by_language[language]).toEqual(
      expect.arrayContaining([
        { type: "variable", scope: "execution", name: "script" },
        { type: "variable", scope: "execution", name: "questions" },
      ]),
    );
});

it("saves a version with the prompt in both of the forms asked for, then makes that one live", async () => {
  // https://www.bolna.ai/docs/api-reference/agent/v2/versions/create.md and .../set_current.md
  answers["POST /v2/agent/agent-1/versions"] = () =>
    Response.json({ agent_id: "agent-1", version_id: "version-4", version_name: "v4", state: "saved" });
  answers["POST /v2/agent/agent-1/versions/version-4/set_current"] = () =>
    Response.json({ message: "Agent version set as current successfully", current_version_id: "version-4" });
  expect(await agents.save("agent-1", specOf())).toEqual({ state: "done", value: "version-4" });
  expect(sent[0]?.body).toMatchObject({
    agent_prompts: {
      task_1: {
        system_prompt: expect.stringMatching(/week went[^]*\{script\}[^]*\{questions\}[^]*\{about\}$/) as string,
      },
    },
  });
  expect(await agents.goLive("agent-1", "version-4")).toEqual({ state: "done", value: null });
});

it("lists only the agents in our name for this environment", async () => {
  const named = ["maneman/staging/service_due", "maneman/production/service_due", "Holiday offers", null];
  answers["GET /v2/agent/all"] = () =>
    Response.json(named.map((agent_name, index) => ({ id: `a-${String(index)}`, agent_name })));
  expect(await agents.list()).toEqual({ state: "done", value: [{ id: "a-0", kind: "service_due" }] });
});

it("says an agent is gone only by a list it is not in, however its ID is written", async () => {
  answers["GET /v2/agent/all"] = () => Response.json([{ id: "0a1b2c3d-0000-4000-8000-00000000000f", agent_name: "A" }]);
  expect(await agents.isThere("0A1B2C3D00004000800000000000000F")).toEqual({ state: "done", value: null });
  expect(await agents.isThere("another")).toEqual({ state: "gone" });
  const states = { 403: "refused", 404: "refused", 429: "busy", 500: "unreachable" };
  for (const [status, state] of Object.entries(states)) {
    answers["GET /v2/agent/all"] = () => Response.json({}, { status: Number(status) });
    expect(await agents.isThere("another")).toMatchObject({ state });
  }
});

it("tells a refusal from a wait, an agent that is gone and an answer that cannot be read", async () => {
  const path = "POST /v2/agent/agent-1/versions";
  // 409: "Another save of this agent is in progress".
  const statuses = { 400: "refused", 404: "gone", 409: "busy", 429: "busy", 500: "unreachable" };
  for (const [status, state] of Object.entries(statuses)) {
    answers[path] = () => Response.json({ message: "no" }, { status: Number(status) });
    expect(await agents.save("agent-1", specOf())).toMatchObject({ state });
  }
  answers[path] = () => Response.json({ hello: "there" });
  expect(await agents.save("agent-1", specOf())).toEqual({ state: "refused", code: "unreadable" });
});

describe("what its calls are read for", () => {
  const PATH = "GET /agent/agent-1/extraction-categories";
  /** The categories as they are listed once every change asked for is made. */
  const madeOf = async (spec: AgentSpec) => {
    answers[PATH] = () => Response.json({ categories: [] });
    answers["POST /dispositions/"] = () =>
      Response.json({ message: "Disposition created successfully", id: "d" }, { status: 201 });
    const changes = await agents.resultChanges("agent-1", spec);
    sent = [];
    for (const { run } of changes.state === "done" ? changes.value : []) await run();
    const groups = Map.groupBy(sent, ({ body }) => String(body?.category));
    return [...groups].map(([name, all]) => ({
      id: `c-${name}`,
      name,
      model: all[0]?.body?.model,
      dispositions: all.map(({ body }, index) => ({ id: `${name}-${String(index)}`, ...body, agent_ids: ["agent-1"] })),
    }));
  };

  it("adds each under our own key, and has nothing more to do once they are there", async () => {
    const categories = await madeOf(specOf());
    expect(categories.map(({ name, dispositions }) => [name, dispositions.length])).toEqual([
      ["result", 1],
      // Those of the kind, who spoke, and the first name they gave.
      ["answers", 5],
      ["score", 4],
    ]);
    // GPT-4.1 mini, what is used where none is named, "stops working on 31 Dec 2026":
    // https://www.bolna.ai/docs/changelog/december-2026.md
    for (const { model } of categories) expect(model).toBe("gpt-5.4-mini");
    answers[PATH] = () => Response.json({ categories });
    expect(await agents.resultChanges("agent-1", specOf())).toEqual({ state: "done", value: [] });
  });

  it("asks one put another way beside the old, drops the old only after, and leaves the provider's own", async () => {
    const categories = await madeOf(specOf());
    const own = {
      id: "c-g",
      name: "General",
      model: "gpt-4.1-mini",
      dispositions: [{ id: "g", name: "Call Summary" }],
    };
    answers[PATH] = () => Response.json({ categories: [...categories, own] });
    const finds = [{ key: "well", name: "Is the patch well", type: "yes_no" as const }];
    const changes = await agents.resultChanges("agent-1", specOf({ finds }));
    const said = changes.state === "done" ? changes.value.map(({ name, after }) => [keyIn(name), after]) : [];
    expect(said).toEqual([
      ["answers/well", true],
      ["answers/day", true],
      ["answers/why", true],
      ["answers/well", false],
    ]);
  });
});

it("finds what was changed there, and takes no default of the provider's for a change", async () => {
  answers["POST /v3/agent"] = () => Response.json({ agent_id: "agent-1" }, { status: 201 });
  await agents.make(specOf());
  const { agent_config, composition_by_language } = sent[0]?.body as Record<string, Json>;
  // The live agent, its config at the top: https://www.bolna.ai/docs/api-reference/agent/v3/get.md
  const live = {
    id: "agent-1",
    api_version: "v3",
    agent_status: "processed",
    ...agent_config,
    composition_by_language,
  };
  answers["GET /v3/agent/agent-1"] = () => Response.json({ ...live, single_prompt_ui: undefined });
  expect(await agents.edited("agent-1", specOf())).toEqual({ state: "done", value: [] });
  answers["GET /v3/agent/agent-1"] = () => Response.json({ ...live, agent_welcome_message: "Changed by hand" });
  expect(await agents.edited("agent-1", specOf())).toEqual({
    state: "done",
    value: [
      {
        part: "agent_welcome_message",
        now: "Changed by hand",
        ours: { part: "opening_hi", text: "Changed by hand" },
      },
    ],
  });
});

it("says which words of ours were changed there, the first name as we write it", async () => {
  answers["POST /v3/agent"] = () => Response.json({ agent_id: "agent-1" }, { status: 201 });
  await agents.make(specOf());
  const body = JSON.stringify({ ...sent[0]?.body });
  const { agent_config, composition_by_language } = JSON.parse(
    body.replaceAll("Hello{space_name}", "Hi{space_name}").replaceAll("Ask how the week went.", "Ask nothing."),
  ) as Record<string, Json>;
  answers["GET /v3/agent/agent-1"] = () => Response.json({ ...agent_config, composition_by_language });
  const edited = await agents.edited("agent-1", specOf());
  if (edited.state !== "done") throw new Error(edited.state);
  expect(edited.value.map(({ ours }) => ours?.part)).toEqual(["opening_en", "words", "words"]);
  expect(edited.value[0]?.ours?.text).toBe("Hi {{1}}");
  const said = edited.value[1]?.ours?.text ?? "";
  expect(briefChanged(said, SHAPE.brief, specOf().words)).toBe("Ask nothing.");
  expect(briefChanged(said, "Ask nothing.", specOf({ brief: "Ask nothing." }).words)).toBeNull();
  expect(briefChanged("Words with no title", SHAPE.brief, specOf().words)).toBeNull();
});

/** Each value that shapes a talk (docs/decisions/0480-every-call-as-the-owners-agent.md). */
const PRONOUNCED = [
  { word: "Mane Man", say_as: "मेन मैन" },
  { word: "ManeMan", say_as: "मेन मैन" },
];
const SIA = {
  provider: "elevenlabs",
  provider_config: {
    voice_id: "OTiKmbPsHxZkwedBE4Cp",
    voice: "Sia – Engaging & Natural Hinglish Sales",
    model: "eleven_v4_turbo",
    temperature: 0.3,
    similarity_boost: 0.75,
    speed: 1,
    style: 0,
  },
  stream: true,
  caching: true,
  buffer_size: 220,
  audio_format: "wav",
  pronunciation_rules: PRONOUNCED,
};
type Carried = [{ agent_config: { tasks: [{ tools_config: Json; task_config: Json; toolchain: Json }] } }];
const taskOf = (spec: AgentSpec) => (JSON.parse(agents.carries(spec)) as Carried)[0].agent_config.tasks[0];

it.each([
  ["a call we place", "service_due", true],
  ["our line", "calls_to_us", false],
  ["a kind ops add", "after_the_rains", true],
])("talks, listens and waits by the values ADR 0480 gives: %s", (_, kind, voicemail) => {
  const made = agentOf(kind, { ...SHAPE, voice: newKind("care").voice }, [], CALL_RULES);
  if (made.state !== "made") throw new Error(made.state);
  const { tools_config: tools, task_config: talk, toolchain } = taskOf(made.spec);
  expect(toolchain).toEqual({ execution: "parallel", pipelines: [["transcriber", "llm", "synthesizer"]] });
  expect(tools).toMatchObject({
    llm_agent: { llm_config: { provider: "openai", model: "gpt-5.4-mini", max_tokens: 250, temperature: 1 } },
    synthesizer: SIA,
    multilingual_config: { languages: { en: { synthesizer: SIA }, hi: { synthesizer: SIA } } },
  });
  expect(tools.transcriber).toEqual({
    ...{ provider: "sarvam", model: "saaras:v3", language: "hi", stream: true },
    ...{ endpointing: 200, vad_threshold: 0.5, vad_prefix_padding_ms: 300 },
    context: expect.stringMatching(/^Mane Man, a home hair patch service .* Gurgaon, Noida and Delhi\.$/) as string,
  });
  expect(talk).toEqual({
    ...{ call_terminate: 300, hangup_after_silence: 15, auto_reschedule: false, voicemail },
    ...{ number_of_words_for_interruption: 2, incremental_delay: 300, welcome_message_delay: 0 },
    ...{ backchanneling: false, ambient_noise: false, dtmf_enabled: false },
    ...{ check_if_user_online: true, trigger_user_online_message_after: 10 },
    check_user_online_message: {
      en: "Hello, are you still on the line?",
      hi: "Hello, क्या आप अभी भी लाइन पर हैं?",
    },
  });
});

it("keeps every other setting where another voice is chosen, in that voice's own shape", () => {
  const { tools_config: tools, task_config: talk } = taskOf(specOf({ voice: "asha" }));
  expect(tools.synthesizer).toMatchObject({
    provider: "sarvam",
    provider_config: { voice_id: "priya", voice: "Priya", model: "bulbul:v3", language: "hi" },
    pronunciation_rules: PRONOUNCED,
  });
  expect(talk).toEqual(taskOf(specOf({ voice: "sia" })).task_config);
});

it.each(["service_due", "calls_to_us"])(
  "has one answer that fits a yes to a call back, with a time or none: %s",
  async (kind) => {
    const made = agentOf(kind, { ...SHAPE, voice: "asha" }, [], CALL_RULES);
    if (made.state !== "made") throw new Error(made.state);
    answers["GET /agent/agent-1/extraction-categories"] = () => Response.json({ categories: [] });
    answers["POST /dispositions/"] = () => Response.json({ message: "ok", id: "d" }, { status: 201 });
    const changes = await agents.resultChanges("agent-1", made.spec);
    for (const { run } of changes.state === "done" ? changes.value : []) await run();
    type Asked = { name: string; objective_options?: { value: string; condition: string }[] };
    const result = sent.map(({ body }) => body as Asked | null).find((body) => body?.name === "result");
    const means = (value: string) => result?.objective_options?.find((each) => each.value === value)?.condition;
    expect(means("asked_for_person")).toMatch(/said yes to a call back from our team, whatever time they gave for it$/);
    expect(means("call_later")).toMatch(/and did not say yes to a call back from our team$/);
  },
);

it("has a voice and a model for each of ours, and says one agent the same way twice", () => {
  const all = VOICES.flatMap((voice) => MODELS.map((model) => agents.carries(specOf({ voice, model }))));
  expect(new Set(all).size).toBe(VOICES.length * MODELS.length);
  expect(agents.carries(specOf())).toBe(agents.carries(specOf()));
  // When its questions are read is sent too, so a release that changes it has every agent follow.
  expect(agents.carries(specOf())).toContain('"min_duration_s":null');
});

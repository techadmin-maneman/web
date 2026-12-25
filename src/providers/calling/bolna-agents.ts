// Our agents at Bolna (https://www.bolna.ai/docs/api-reference/agent/v3/overview.md): made with v3, whose prompt is a
// list of blocks, and changed by saving a version and then making it live, so no call hears half a change. What a call
// is read for is kept beside the agent (./bolna-questions.ts), and has no versions.

import { z } from "zod";
import { CALL_HOURS } from "../../policy/calls.ts";
import type { AgentSpec, AgentWords, ReadFor } from "../../policy/call-agents.ts";
import { vendorFetch, VendorUnreachable, type VendorFetchDependencies } from "../vendor-fetch.ts";
import type { AgentKeeper, Answered, Edited, ResultChange } from "./agents.ts";
import { CATEGORIES, questionsOf, READ_AFTER_EVERY_CALL, READS_WITH } from "./bolna-questions.ts";

const API = "https://api.bolna.ai";
/** A prompt of many pages takes longer to save than a call to place. */
const TIMEOUT_MS = 20_000;

/** Our names for a model and a voice, each as Bolna has it. Its own default, GPT-4.1 mini, is being withdrawn. */
const MODELS = { model_1: "gpt-5.4-mini", model_2: "gpt-5.6-luna" } as const satisfies Record<
  AgentSpec["model"],
  string
>;
/** A voice's ID and the name its catalogue gives it, which Bolna asks for together. */
const VOICES = {
  asha: { voice_id: "priya", voice: "Priya" },
  meera: { voice_id: "ritu", voice: "Ritu" },
} as const satisfies Record<AgentSpec["voice"], object>;

const LANGUAGES = ["en", "hi"] as const;
/** "{{1}}" of ours, as the variable a call brings. */
const openingOf = (text: string): string => text.replaceAll("{{1}}", "{first_name}");

type Block =
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "variable"; readonly scope: "execution"; readonly name: string };
const blocksOf = (words: readonly AgentWords[]): Block[] =>
  words.map((part) =>
    "text" in part ? { type: "text", text: part.text } : { type: "variable", scope: "execution", name: part.slot },
  );

function configOf(name: string, { opening, model, voice }: AgentSpec) {
  const synthesizer = (language: (typeof LANGUAGES)[number]) => ({
    provider: "sarvam",
    provider_config: { ...VOICES[voice], model: "bulbul:v3", language },
  });
  const phone = { provider: "plivo", format: "wav" };
  return {
    agent_name: name,
    agent_welcome_message: openingOf(opening.hi),
    call_summary_enabled: true,
    calling_guardrails: { call_start_hour: CALL_HOURS.from, call_end_hour: CALL_HOURS.to },
    single_prompt_ui: false,
    tasks: [
      {
        task_type: "conversation",
        toolchain: { execution: "sequential", pipelines: [["transcriber", "llm", "synthesizer"]] },
        tools_config: {
          llm_agent: {
            agent_type: "simple_llm_agent",
            agent_flow_type: "streaming",
            llm_config: { provider: "openai", model: MODELS[model], max_tokens: 300, temperature: 1 },
          },
          transcriber: { provider: "sarvam", model: "saaras:v4", language: "hi", stream: true },
          synthesizer: { ...synthesizer("hi"), stream: true },
          input: phone,
          output: phone,
          multilingual_config: {
            enabled: true,
            active_language: "hi",
            languages: Object.fromEntries(
              LANGUAGES.map((language) => [
                language,
                {
                  transcriber: { language },
                  synthesizer: synthesizer(language),
                  welcome_message: openingOf(opening[language]),
                },
              ]),
            ),
          },
        },
        task_config: { call_terminate: 600, hangup_after_silence: 15, voicemail: true, auto_reschedule: false },
      },
    ],
  };
}

/** The whole agent, its words the same in both languages: they are told which to speak. */
function bodyOf(name: string, spec: AgentSpec) {
  const spoken = { en: "Speak English.", hi: "Speak Hindi, with the English words people use." };
  const prompt = (language: (typeof LANGUAGES)[number]): Block[] => [
    { type: "text", text: `${spoken[language]}\n\n` },
    ...blocksOf(spec.words),
  ];
  return {
    agent_config: configOf(name, spec),
    composition_by_language: { en: prompt("en"), hi: prompt("hi") },
  };
}
type Body = ReturnType<typeof bodyOf>;

/** A prompt as one text, each thing a call brings in braces. */
const inOneText = (blocks: readonly ({ readonly text: string } | { readonly name: string })[]): string =>
  blocks.map((block) => ("text" in block ? block.text : `{${block.name}}`)).join("");

/** Saving a version is v2's alone, and asks for the prompt as plain text too, a variable in braces. */
const versionOf = (body: Body) => ({
  ...body,
  agent_prompts: {
    task_1: {
      system_prompt: inOneText(body.composition_by_language.hi),
    },
  },
});

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null;

/** The names of all that is set in a setting, or an address's host: a value may be somebody's key or token. */
function withoutValues(value: unknown): string {
  if (typeof value === "string") return URL.canParse(value) ? new URL(value).host : "";
  const names = (held: unknown, path: string): string[] =>
    isObject(held)
      ? Object.entries(held).flatMap(([name, each]) => names(each, path === "" ? name : `${path}.${name}`))
      : [path];
  return names(value, "").join(", ");
}

/**
 * What `held` says otherwise than `sent`. What it has beside that is Bolna's own, such as a default (`addedTo` has what
 * is not), and a setting it does not give back is not known to be changed: `notGiven` gathers those.
 */
function differences(sent: unknown, held: unknown, part = "", notGiven: string[] = []): Edited[] {
  if (held === undefined) {
    notGiven.push(part);
    return [];
  }
  if (Array.isArray(sent) && Array.isArray(held) && sent.length !== held.length)
    return [{ part, now: withoutValues(held) }];
  if (isObject(sent) && isObject(held))
    return Object.entries(sent).flatMap(([key, value]) =>
      differences(value, held[key], part === "" ? key : `${part}.${key}`, notGiven),
    );
  if (sent === held) return [];
  if (isObject(held)) return [{ part, now: withoutValues(held) }];
  return [{ part, now: typeof held === "string" ? held : JSON.stringify(held) }];
}

const LANGUAGES_AT = "tasks.0.tools_config.multilingual_config.languages";
/**
 * What an agent of ours never has, by which it would send a talk elsewhere or say other words: one that does was given
 * it there. The names are the schema's (https://www.bolna.ai/docs/api-reference/agent/v2/create.md).
 */
const NEVER_OURS = [
  "webhook_url",
  "ingest_source_config",
  ...[
    "api_tools",
    "s2s",
    "llm_agent.llm_config.base_url",
    "llm_agent.llm_config.fallbacks",
    "llm_agent.routes.routes",
  ].map((name) => `tasks.0.tools_config.${name}`),
  // The one listener and voice, and those of each language.
  ...["tasks.0.tools_config", ...LANGUAGES.map((language) => `${LANGUAGES_AT}.${language}`)].flatMap((path) =>
    [
      "transcriber.fallbacks",
      "transcriber.deepgram_host",
      "transcriber.deepgram_flux_host",
      "synthesizer.fallbacks",
    ].map((name) => `${path}.${name}`),
  ),
];
/** "base_url ... default: https://api.openai.com/v1": what an agent of ours may be given back with. */
const ITS_DEFAULTS: readonly unknown[] = ["https://api.openai.com/v1"];
const foundAt = (held: unknown, path: string): unknown =>
  path.split(".").reduce<unknown>((at, key) => (isObject(at) ? at[key] : undefined), held);
/** Whether a setting that is there says nothing, as one may be given back with each of its own empty. */
const isEmpty = (value: unknown): boolean =>
  isObject(value)
    ? Object.values(value).every(isEmpty)
    : value === undefined || value === null || value === "" || ITS_DEFAULTS.includes(value);

/** What an agent has that we never send: a tool, another way to talk, somewhere told of its calls, or a third language. */
function addedTo(held: Readonly<Record<string, unknown>>): Edited[] {
  const languages = [LANGUAGES_AT, "composition_by_language"].flatMap((path) => {
    const there = foundAt(held, path);
    const names: readonly string[] = LANGUAGES;
    return isObject(there)
      ? Object.keys(there).flatMap((name) => (names.includes(name) ? [] : [`${path}.${name}`]))
      : [];
  });
  return [...NEVER_OURS, ...languages]
    .filter((path) => !isEmpty(foundAt(held, path)))
    .map((part) => ({ part, now: withoutValues(foundAt(held, part)) }));
}

/** Where an agent holds an opening line of ours. */
const HOLDS = new Map<string, NonNullable<Edited["ours"]>["part"]>([
  ["agent_welcome_message", "opening_hi"],
  [`${LANGUAGES_AT}.hi.welcome_message`, "opening_hi"],
  [`${LANGUAGES_AT}.en.welcome_message`, "opening_en"],
]);
const asWeWrite = (text: string): string => text.replaceAll("{first_name}", "{{1}}");
function withOurs(edit: Edited): Edited {
  const part = HOLDS.get(edit.part);
  return part === undefined ? edit : { ...edit, ours: { part, text: asWeWrite(edit.now) } };
}

const HeldPrompt = z.array(z.union([z.object({ text: z.string() }), z.object({ name: z.string() })]));

/** The prompts that are not as we sent them, each whole. One that is gone was taken out. */
function promptsChanged(sent: Body["composition_by_language"], held: unknown): Edited[] {
  return LANGUAGES.flatMap((language): Edited[] => {
    const part = `composition_by_language.${language}`;
    const there = isObject(held) ? held[language] : undefined;
    if (there !== undefined && differences(sent[language], there).length === 0) return [];
    const read = HeldPrompt.safeParse(there);
    if (!read.success) return [{ part, now: withoutValues(there) }];
    const now = inOneText(read.data);
    return [{ part, now, ours: { part: "words", text: asWeWrite(now) } }];
  });
}

const Listed = z.array(z.object({ id: z.string().min(1), agent_name: z.string().nullish() }));
const Held = z.object({
  categories: z.array(
    z.looseObject({
      id: z.string().min(1),
      name: z.string(),
      model: z.string().nullish(),
      dispositions: z.array(z.looseObject({ id: z.string().min(1), name: z.string() })),
    }),
  ),
});

const at = (id: string): string => encodeURIComponent(id);
const parsed =
  <Shape extends z.ZodType, Value>(shape: Shape, pick: (given: z.infer<Shape>) => Value) =>
  (given: unknown): Value | null => {
    const read = shape.safeParse(given);
    return read.success ? pick(read.data) : null;
  };

/** Asks Bolna, as whoever has the key. */
function askerOf(apiKey: string, deps: VendorFetchDependencies) {
  async function ask<Value>(
    step: string,
    [method, path, body]: readonly [string, string, unknown?],
    read: (given: unknown) => Value | null,
  ): Promise<Answered<Value>> {
    const response = await vendorFetch(deps, { vendor: "calling", step, timeoutMs: TIMEOUT_MS }, `${API}${path}`, {
      method,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
    });
    if (response instanceof VendorUnreachable || response.status >= 500) return { state: "unreachable" };
    if (response.status === 401) return { state: "key_refused" };
    if (response.status === 404) return { state: "gone" };
    if (response.status === 409 || response.status === 429) return { state: "busy" };
    if (!response.ok) return { state: "refused", code: String(response.status) };
    const value = read(await response.json().catch(() => null));
    return value === null ? { state: "refused", code: "unreadable" } : { state: "done", value };
  }
  /** Where only that it was done matters: "done", and nothing to read. */
  async function tell(step: string, request: readonly [string, string, unknown?]): Promise<Answered<null>> {
    const answered = await ask(step, request, () => true);
    return answered.state === "done" ? { state: "done", value: null } : answered;
  }
  return { ask, tell };
}
type Tell = ReturnType<typeof askerOf>["tell"];

/** What brings the questions an agent's calls are read for from those `held` to a kind's own. */
function changesFrom(
  held: z.infer<typeof Held>["categories"],
  id: string,
  version: ReadFor,
  tell: Tell,
): ResultChange[] {
  // The call summary is Bolna's own, in a category of its own: only ours are looked at.
  const names: readonly string[] = Object.values(CATEGORIES);
  const categories = held.filter(({ name }) => names.includes(name));
  const wanted = new Map(questionsOf(version).map((each) => [`${each.category}/${each.name}`, each]));
  const kept = new Set<string>();
  const changes: ResultChange[] = [];
  for (const { id: categoryId, name: category, dispositions, ...read } of categories) {
    const path = `/extraction-categories/${at(categoryId)}`;
    const how = { model: READS_WITH, ...READ_AFTER_EVERY_CALL };
    if (differences(how, read).length > 0)
      changes.push({ name: category, after: false, run: () => tell("result_rules", ["PATCH", path, how]) });
    for (const each of dispositions) {
      const name = `${category}/${each.name}`;
      const want = wanted.get(name);
      const one = `/dispositions/${at(each.id)}`;
      // A second of one that stays goes at once: whatever call is open is read by the first.
      if (want === undefined || kept.has(name)) {
        const after = want === undefined;
        changes.push({ name, after, run: () => tell("result_drop", ["DELETE", one]) });
        continue;
      }
      kept.add(name);
      const { category: _, ...asked } = want;
      if (differences(asked, each).length > 0)
        changes.push({
          name,
          after: false,
          run: () => tell("result_change", ["PUT", one, { agent_id: id, ...asked }]),
        });
    }
  }
  for (const [name, want] of wanted) {
    if (kept.has(name)) continue;
    const body = { agent_id: id, ...want, model: READS_WITH };
    changes.push({ name, after: false, run: () => tell("result_add", ["POST", "/dispositions/", body]) });
  }
  return changes;
}

/** `environment` is in each agent's name, so that staging and production may share an account and never touch each other's. */
export function createBolnaAgents(
  settings: { readonly apiKey: string; readonly environment: string },
  deps: VendorFetchDependencies,
): AgentKeeper {
  const ours = `maneman/${settings.environment}/`;
  const nameOf = ({ kind }: AgentSpec) => `${ours}${kind}`;

  const { ask, tell } = askerOf(settings.apiKey, deps);

  return {
    name: "bolna",
    carries: (spec) =>
      JSON.stringify([bodyOf(nameOf(spec), spec), questionsOf(spec), READS_WITH, READ_AFTER_EVERY_CALL]),
    asks: (version) => questionsOf(version).map(({ category, name }) => `${category}/${name}`),
    list: () =>
      ask(
        "agents",
        ["GET", "/v2/agent/all"],
        parsed(Listed, (all) =>
          all.flatMap(({ id, agent_name: name }) =>
            name?.startsWith(ours) === true ? [{ id, kind: name.slice(ours.length) }] : [],
          ),
        ),
      ),
    make: (spec) =>
      ask(
        "agent_make",
        ["POST", "/v3/agent", bodyOf(nameOf(spec), spec)],
        parsed(z.object({ agent_id: z.string().min(1) }), ({ agent_id }) => agent_id),
      ),
    save: (id, spec) =>
      ask(
        "agent_save",
        ["POST", `/v2/agent/${at(id)}/versions`, versionOf(bodyOf(nameOf(spec), spec))],
        parsed(z.object({ version_id: z.string().min(1) }), ({ version_id }) => version_id),
      ),
    goLive: (id, version) => tell("agent_live", ["POST", `/v2/agent/${at(id)}/versions/${at(version)}/set_current`]),
    remove: (id) => tell("agent_remove", ["DELETE", `/v2/agent/${at(id)}`]),
    // "Pass `null` to remove it", and only what is given is changed. No reading of an agent is said to give it back:
    // https://www.bolna.ai/docs/api-reference/agent/v3/patch_update.md
    tellNobody: (id) => tell("agent_quiet", ["PATCH", `/v3/agent/${at(id)}`, { agent_config: { webhook_url: null } }]),
    edited: (id, spec) =>
      ask("agent_read", ["GET", `/v3/agent/${at(id)}`], (given) => {
        if (!isObject(given)) return null;
        const { agent_config, composition_by_language } = bodyOf(nameOf(spec), spec);
        const notGiven: string[] = [];
        const settings = differences(agent_config, given, "", notGiven).map(withOurs);
        if (notGiven.length > 0)
          deps.log.warn("call_agent_settings_not_given", { kind: spec.kind, settings: notGiven });
        return [
          ...settings,
          ...promptsChanged(composition_by_language, given.composition_by_language),
          ...addedTo(given),
        ];
      }),
    resultChanges: async (id, version) => {
      const held = await ask(
        "agent_results",
        ["GET", `/agent/${at(id)}/extraction-categories`],
        parsed(Held, (all) => all.categories),
      );
      return held.state === "done" ? { state: "done", value: changesFrom(held.value, id, version, tell) } : held;
    },
  };
}

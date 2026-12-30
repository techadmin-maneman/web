// Our agents at Bolna (https://www.bolna.ai/docs/api-reference/agent/v3/overview.md): made with v3, whose prompt is a
// list of blocks, and changed by saving a version and then making it live, so no call hears half a change. What a call
// is read for is kept beside the agent (./bolna-questions.ts), and has no versions.

import { FIRST_NAME, markCalled } from "../../policy/call-words.ts";
import { z } from "zod";
import { CALL_HOURS } from "../../policy/calls.ts";
import type { AgentSpec, AgentWords } from "../../policy/call-agents.ts";
import { vendorFetch, VendorUnreachable, type VendorFetchDependencies } from "../vendor-fetch.ts";
import type { AgentKeeper, Answered, Edited, LineNumber } from "./agents.ts";
import { at, changesFrom, differences, HeldResults, isObject, withoutValues } from "./bolna-held.ts";
import { asksUsOf, foundAt, HeldNumbers, isSameId, withDashes, type AsksUs } from "./bolna-line.ts";
import { changedApart, HELD_APART, isHeldApart, toolsOf } from "./bolna-tools.ts";
import { questionsOf, READ_AFTER_EVERY_CALL, READS_WITH } from "./bolna-questions.ts";

const API = "https://api.bolna.ai";
/** A prompt of many pages takes longer to save than a call to place. */
const TIMEOUT_MS = 20_000;

/** Our names for a model and a voice, each as Bolna has it. Its own default, GPT-4.1 mini, is being withdrawn. */
const MODELS = { model_1: "gpt-5.4-mini", model_2: "gpt-5.6-luna" } as const satisfies Record<
  AgentSpec["model"],
  string
>;
const LANGUAGES = ["en", "hi"] as const;
type Language = (typeof LANGUAGES)[number];

/** A voice's ID and the name its catalogue gives it, which Bolna asks for together. */
const ofSarvam = (voice_id: string, voice: string) => (language: Language) => ({
  provider: "sarvam",
  provider_config: { voice_id, voice, model: "bulbul:v3", language },
});
const VOICES: Record<AgentSpec["voice"], (language: Language) => object> = {
  // Its v4 rounds the temperature to 0, 0.5 or 1 and leaves the rest alone: https://www.bolna.ai/docs/elevenlabs-voice.md
  sia: () => ({
    provider: "elevenlabs",
    provider_config: {
      ...{ voice_id: "OTiKmbPsHxZkwedBE4Cp", voice: "Sia \u2013 Engaging & Natural Hinglish Sales" },
      ...{ model: "eleven_v4_turbo", temperature: 0.3, similarity_boost: 0.75, speed: 1, style: 0 },
    },
  }),
  asha: ofSarvam("priya", "Priya"),
  meera: ofSarvam("ritu", "Ritu"),
};
/** How our name is said. Only ElevenLabs reads these: https://www.bolna.ai/docs/customizations/pronunciation.md */
const SAID_AS = ["Mane Man", "ManeMan"].map((word) => ({ word, say_as: "मेन मैन" }));

/** How an agent listens: what it is told to expect, and how long a silence ends a turn. */
const LISTENS = {
  ...{ provider: "sarvam", model: "saaras:v3", language: "hi", stream: true },
  context:
    "Mane Man, a home hair patch service for men in Delhi NCR. Callers speak Hindi, English or Hinglish and ask about " +
    "hair patches named Essential, Active, Natural and Celebrity, wigs, hair transplant, price, free demo, service " +
    "visits, pincode and areas like Gurgaon, Noida and Delhi.",
  ...{ endpointing: 200, vad_threshold: 0.5, vad_prefix_padding_ms: 300 },
};
/** How a talk goes, in seconds but for the delays, which are in milliseconds. */
const TALKS = {
  ...{ call_terminate: 300, hangup_after_silence: 15, auto_reschedule: false },
  ...{ number_of_words_for_interruption: 2, incremental_delay: 300, welcome_message_delay: 0 },
  ...{ backchanneling: false, ambient_noise: false, dtmf_enabled: false },
  ...{ check_if_user_online: true, trigger_user_online_message_after: 10 },
  // https://www.bolna.ai/docs/customizations/auto-switch-multilingual-messages.md
  check_user_online_message: {
    en: "Hello, are you still on the line?",
    hi: "Hello, क्या आप अभी भी लाइन पर हैं?",
  },
};
/**
 * "{{1}}" of ours, as the variable a call brings. One called out goes with the space or the comma before it, so that
 * somebody whose name we do not have hears "Hi, this is Asha" (./bolna.ts gives each).
 */
const openingOf = (text: string): string =>
  markCalled(text, (before) => (before.includes(",") ? "{comma_name}" : "{space_name}")).replaceAll(
    FIRST_NAME,
    "{first_name}",
  );

type Block =
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "variable"; readonly scope: "execution"; readonly name: string };
const blocksOf = (words: readonly AgentWords[]): Block[] =>
  words.map((part) =>
    "text" in part ? { type: "text", text: part.text } : { type: "variable", scope: "execution", name: part.slot },
  );

/** What of an agent its kind does not say. */
interface Ours {
  readonly name: string;
  readonly asks: AsksUs | null;
}

function configOf({ name, asks }: Ours, spec: AgentSpec) {
  const { opening, model, voice } = spec;
  // Whoever calls us is no voicemail, and may call at any hour.
  const isOfOurLine = spec.toUs !== undefined;
  const synthesizer = (language: Language) => ({
    ...VOICES[voice](language),
    ...{ stream: true, caching: true, buffer_size: 220, audio_format: "wav", pronunciation_rules: SAID_AS },
  });
  const phone = { provider: "plivo", format: "wav" };
  return {
    agent_name: name,
    agent_welcome_message: openingOf(opening.hi),
    call_summary_enabled: true,
    ...(isOfOurLine
      ? asksUsOf(spec, asks)
      : { calling_guardrails: { call_start_hour: CALL_HOURS.from, call_end_hour: CALL_HOURS.to } }),
    single_prompt_ui: false,
    tasks: [
      {
        task_type: "conversation",
        toolchain: { execution: "parallel", pipelines: [["transcriber", "llm", "synthesizer"]] },
        tools_config: {
          llm_agent: {
            agent_type: "simple_llm_agent",
            agent_flow_type: "streaming",
            llm_config: { provider: "openai", model: MODELS[model], max_tokens: 250, temperature: 1 },
          },
          transcriber: LISTENS,
          synthesizer: synthesizer("hi"),
          input: phone,
          output: phone,
          ...toolsOf(spec, asks),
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
        task_config: { ...TALKS, voicemail: !isOfOurLine },
      },
    ],
  };
}

/** The whole agent, its words the same in both languages: they are told which to speak. */
function bodyOf(ours: Ours, spec: AgentSpec) {
  const spoken = {
    en: "Speak English, with a little Hindi.",
    hi: "Speak Hinglish: Hindi, with the English words people use.",
  };
  const prompt = (language: Language): Block[] => [
    { type: "text", text: `${spoken[language]}\n\n` },
    ...blocksOf(spec.words),
  ];
  return {
    agent_config: configOf(ours, spec),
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

const LANGUAGES_AT = "tasks.0.tools_config.multilingual_config.languages";
/**
 * What an agent of ours never has, by which it would send a talk elsewhere or say other words: one that does was given
 * it there, but for what one with tools, or the one that answers our line, is sent. The names are the schema's (https://www.bolna.ai/docs/api-reference/agent/v2/create.md).
 */
export const NEVER_OURS = [
  "webhook_url",
  ...HELD_APART,
  ...["s2s", "llm_agent.llm_config.base_url", "llm_agent.llm_config.fallbacks", "llm_agent.routes.routes"].map(
    (name) => `tasks.0.tools_config.${name}`,
  ),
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
/** Whether a setting that is there says nothing, as one may be given back with each of its own empty. */
const isEmpty = (value: unknown): boolean =>
  isObject(value)
    ? Object.values(value).every(isEmpty)
    : value === undefined || value === null || value === "" || ITS_DEFAULTS.includes(value);

/** What an agent has that we never send: a tool, another way to talk, somewhere told of its calls, or a third language. */
function addedTo(held: Readonly<Record<string, unknown>>, sent: unknown): Edited[] {
  const languages = [LANGUAGES_AT, "composition_by_language"].flatMap((path) => {
    const there = foundAt(held, path);
    const names: readonly string[] = LANGUAGES;
    return isObject(there)
      ? Object.keys(there).flatMap((name) => (names.includes(name) ? [] : [`${path}.${name}`]))
      : [];
  });
  return [...NEVER_OURS, ...languages]
    .filter((path) => foundAt(sent, path) === undefined && !isEmpty(foundAt(held, path)))
    .map((part) => ({ part, now: withoutValues(foundAt(held, part)) }));
}

/** Where an agent holds an opening line of ours. */
const HOLDS = new Map<string, NonNullable<Edited["ours"]>["part"]>([
  ["agent_welcome_message", "opening_hi"],
  [`${LANGUAGES_AT}.hi.welcome_message`, "opening_hi"],
  [`${LANGUAGES_AT}.en.welcome_message`, "opening_en"],
]);
const asWeWrite = (text: string): string =>
  text
    .replaceAll("{first_name}", FIRST_NAME)
    .replaceAll("{space_name}", ` ${FIRST_NAME}`)
    .replaceAll("{comma_name}", `, ${FIRST_NAME}`);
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
/** The numbers on the account, and the agent that answers each. */
const lineOf = ({ ask, tell }: ReturnType<typeof askerOf>) => ({
  numbers: () =>
    ask(
      "numbers",
      ["GET", "/phone-numbers/all"],
      parsed(HeldNumbers, (all) => all),
    ),
  isSame: isSameId,
  link: (id: string, number: LineNumber) =>
    tell("number_link", ["POST", "/inbound/setup", { agent_id: id, phone_number_id: withDashes(number.id) }]),
  // https://www.bolna.ai/docs/api-reference/inbound/unlink.md
  unlink: (number: LineNumber) =>
    tell("number_unlink", ["POST", "/inbound/unlink", { phone_number_id: withDashes(number.id) }]),
  // By the list, as Bolna names no answer for one agent it does not have. No list is no word of the agent.
  isThere: async (id: string): Promise<Answered<null>> => {
    const listed = await ask(
      "agent_there",
      ["GET", "/v2/agent/all"],
      parsed(Listed, (all) => all),
    );
    if (listed.state === "gone") return { state: "refused", code: "404" };
    if (listed.state !== "done") return listed;
    return listed.value.some((agent) => isSameId(agent.id, id)) ? { state: "done", value: null } : { state: "gone" };
  },
});

/** `environment` is in each agent's name, so that staging and production may share an account and never touch each other's. */
export function createBolnaAgents(
  settings: { readonly apiKey: string; readonly environment: string; readonly asks?: AsksUs | null },
  deps: VendorFetchDependencies,
): AgentKeeper {
  const ours = `maneman/${settings.environment}/`;
  const oursOf = ({ kind }: AgentSpec): Ours => ({ name: `${ours}${kind}`, asks: settings.asks ?? null });

  const asker = askerOf(settings.apiKey, deps);
  const { ask, tell } = asker;
  const logNotGiven = (of: { readonly kind: string } | { readonly agent: string }, settings: readonly string[]) => {
    if (settings.length > 0) deps.log.warn("call_agent_settings_not_given", { ...of, settings });
  };

  return {
    name: "bolna",
    carries: (spec) =>
      JSON.stringify([bodyOf(oursOf(spec), spec), questionsOf(spec), READS_WITH, READ_AFTER_EVERY_CALL]),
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
        ["POST", "/v3/agent", bodyOf(oursOf(spec), spec)],
        parsed(z.object({ agent_id: z.string().min(1) }), ({ agent_id }) => agent_id),
      ),
    save: (id, spec) =>
      ask(
        "agent_save",
        ["POST", `/v2/agent/${at(id)}/versions`, versionOf(bodyOf(oursOf(spec), spec))],
        parsed(z.object({ version_id: z.string().min(1) }), ({ version_id }) => version_id),
      ),
    goLive: (id, version) => tell("agent_live", ["POST", `/v2/agent/${at(id)}/versions/${at(version)}/set_current`]),
    remove: (id) => tell("agent_remove", ["DELETE", `/v2/agent/${at(id)}`]),
    ...lineOf(asker),
    // "Pass `null` to remove it", and only what is given is changed. No reading of an agent is said to give it back:
    // https://www.bolna.ai/docs/api-reference/agent/v3/patch_update.md
    tellNobody: (id) => tell("agent_quiet", ["PATCH", `/v3/agent/${at(id)}`, { agent_config: { webhook_url: null } }]),
    edited: (id, spec) =>
      ask("agent_read", ["GET", `/v3/agent/${at(id)}`], (given) => {
        if (!isObject(given)) return null;
        const { agent_config, composition_by_language } = bodyOf(oursOf(spec), spec);
        const notGiven: string[] = [];
        const settings = differences(agent_config, given, "", notGiven).filter(({ part }) => !isHeldApart(part));
        const known = notGiven.filter((part) => !isHeldApart(part));
        const apart = changedApart(agent_config, given, known);
        logNotGiven({ kind: spec.kind }, known);
        return [
          ...settings.map(withOurs),
          ...apart,
          ...promptsChanged(composition_by_language, given.composition_by_language),
          ...addedTo(given, agent_config),
        ];
      }),
    resultChanges: async (id, version) => {
      const held = await ask(
        "agent_results",
        ["GET", `/agent/${at(id)}/extraction-categories`],
        parsed(HeldResults, (all) => all.categories),
      );
      if (held.state !== "done") return held;
      const notGiven: string[] = [];
      const value = changesFrom(held.value, id, version, { tell, notGiven });
      logNotGiven({ agent: id }, notGiven);
      return { state: "done", value };
    },
  };
}

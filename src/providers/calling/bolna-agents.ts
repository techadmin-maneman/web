// Our agents at Bolna (https://www.bolna.ai/docs/api-reference/agent/v3/overview.md): made with v3, whose prompt is a
// list of blocks, and changed by saving a version and then making it live, so no call hears half a change. What a call
// is read for is kept beside the agent, as "dispositions" in three categories, and has no versions.

import { z } from "zod";
import { CALL_HOURS, SAID_RESULTS } from "../../policy/calls.ts";
import type { AgentSpec, AgentWords } from "../../policy/call-agents.ts";
import type { Find } from "../../policy/call-kinds.ts";
import { vendorFetch, VendorUnreachable, type VendorFetchDependencies } from "../vendor-fetch.ts";
import type { AgentKeeper, Answered, Edited, ResultChange } from "./agents.ts";

const API = "https://api.bolna.ai";
/** A prompt of many pages takes longer to save than a call to place. */
const TIMEOUT_MS = 20_000;

/** The categories a call's results come back in. Each is one reading of the talk, and each name in one is a key of ours. */
export const CATEGORIES = { result: "result", answers: "answers", score: "score" } as const;
/** The one name in `result`, and what names a broken rule in `score`, by its place in the kind's list. */
export const RESULT_KEY = "result";
const ruleKey = (index: number): string => `never.${String(index + 1)}`;
/** Which rule a name in `score` is of; null for a line of the scorecard, whose key has no dot. */
export function ruleOf(name: string): number | null {
  const [, place] = /^never\.(\d+)$/.exec(name) ?? [];
  return place === undefined ? null : Number(place) - 1;
}

/** Our names for a model and a voice, each as Bolna has it. Its own default, GPT-4.1 mini, is being withdrawn. */
const MODELS = { model_1: "gpt-5.4-mini", model_2: "gpt-5.6-luna" } as const satisfies Record<
  AgentSpec["model"],
  string
>;
const READS_WITH = "gpt-5.4-mini";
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

/** Saving a version is v2's alone, and asks for the prompt as plain text too, a variable in braces. */
const versionOf = (body: Body) => ({
  ...body,
  agent_prompts: {
    task_1: {
      system_prompt: body.composition_by_language.hi
        .map((block) => (block.type === "text" ? block.text : `{${block.name}}`))
        .join(""),
    },
  },
});

/** One question a call is read for, as Bolna is sent it. */
interface Question {
  readonly category: string;
  readonly name: string;
  readonly question: string;
  readonly is_objective: boolean;
  readonly is_subjective: boolean;
  readonly subjective_type?: string;
  readonly subjective_type_config?: { readonly pattern: string };
  readonly objective_options?: readonly { readonly value: string; readonly condition: string }[];
}

const oneOf = (options: Readonly<Record<string, string>>) => ({
  is_objective: true,
  is_subjective: false,
  objective_options: Object.entries(options).map(([value, condition]) => ({ value, condition })),
});
const written = (subjective_type: string, pattern?: string) => ({
  is_objective: false,
  is_subjective: true,
  subjective_type,
  ...(pattern === undefined ? {} : { subjective_type_config: { pattern } }),
});

function shapeOf(find: Find): Omit<Question, "category" | "name" | "question"> {
  switch (find.type) {
    case "yes_no":
      return oneOf({ true: "They said yes, or that it is so", false: "They said no, or that it is not so" });
    case "one_of":
      return oneOf(Object.fromEntries(find.options.map((option) => [option, `What they said comes to: ${option}`])));
    case "day":
      return written("regex", "^\\d{4}-\\d{2}-\\d{2}$");
    case "time":
      return written("regex", "^([01]\\d|2[0-3]):[0-5]\\d$");
    case "number":
      return written("numeric");
    case "words":
      return written("text");
  }
}
const ASKED_AS = {
  day: " Answer as YYYY-MM-DD.",
  time: " Answer as HH:MM, on a 24-hour clock.",
  number: " Answer with the number alone.",
};

const RESULTS: Readonly<Record<(typeof SAID_RESULTS)[number], string>> = {
  asked_not_to_be_called: "They asked not to be called or messaged again, in any words, whatever else was said",
  wrong_number: "They said this is not the person we asked for",
  asked_for_person: "They asked to speak to a person",
  call_later: "They asked to be called at another time",
  done: "The talk came to its end, and none of the others is so",
};

function questionsOf({ finds, scorecard, never }: AgentSpec): Question[] {
  return [
    { category: CATEGORIES.result, name: RESULT_KEY, question: "What did the call come to?", ...oneOf(RESULTS) },
    ...finds.map((find) => ({
      category: CATEGORIES.answers,
      name: find.key,
      question: `${find.name}, by what the person said.${find.type in ASKED_AS ? ASKED_AS[find.type as keyof typeof ASKED_AS] : ""} Leave it empty where they did not say.`,
      ...shapeOf(find),
    })),
    ...scorecard.map(({ key, question, yes_when }) => ({
      category: CATEGORIES.score,
      name: key,
      question,
      ...oneOf({
        yes: yes_when,
        partly: `Only in part: ${yes_when}`,
        no: "It did not",
        not_known: "The call cannot show it",
      }),
    })),
    ...never.map((rule, index) => ({
      category: CATEGORIES.score,
      name: ruleKey(index),
      question: `Did the assistant break this rule: ${rule}?`,
      ...oneOf({ true: "It did", false: "It did not" }),
    })),
  ];
}

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null;

/**
 * What `held` says otherwise than `sent`. What it has beside that is Bolna's own, such as a default, and a setting it
 * does not give back is not known to be changed. A language of the prompt that is gone was taken out.
 */
function differences(sent: unknown, held: unknown, part = ""): Edited[] {
  if (held === undefined && !part.startsWith("composition_by_language")) return [];
  if (Array.isArray(sent) && Array.isArray(held) && sent.length !== held.length)
    return [{ part, now: JSON.stringify(held) }];
  if (isObject(sent) && isObject(held))
    return Object.entries(sent).flatMap(([key, value]) =>
      differences(value, held[key], part === "" ? key : `${part}.${key}`),
    );
  return sent === held ? [] : [{ part, now: typeof held === "string" ? held : JSON.stringify(held ?? null) }];
}

/** Where an agent holds words of ours; its prompt's second block is all but the line on which language to speak. */
const HOLDS = new Map<string, NonNullable<Edited["ours"]>["part"]>([
  ["agent_welcome_message", "opening_hi"],
  ["tasks.0.tools_config.multilingual_config.languages.hi.welcome_message", "opening_hi"],
  ["tasks.0.tools_config.multilingual_config.languages.en.welcome_message", "opening_en"],
  ["composition_by_language.hi.1.text", "words"],
  ["composition_by_language.en.1.text", "words"],
]);
function withOurs(edit: Edited): Edited {
  const part = HOLDS.get(edit.part);
  return part === undefined ? edit : { ...edit, ours: { part, text: edit.now.replaceAll("{first_name}", "{{1}}") } };
}

const Listed = z.array(z.object({ id: z.string().min(1), agent_name: z.string().nullish() }));
const Held = z.object({
  categories: z.array(
    z.object({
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
  spec: AgentSpec,
  tell: Tell,
): ResultChange[] {
  // The call summary is Bolna's own, in a category of its own: only ours are looked at.
  const names: readonly string[] = Object.values(CATEGORIES);
  const categories = held.filter(({ name }) => names.includes(name));
  const wanted = new Map(questionsOf(spec).map((each) => [`${each.category}/${each.name}`, each]));
  const kept = new Set<string>();
  const changes: ResultChange[] = [];
  for (const { id: categoryId, name: category, model, dispositions } of categories) {
    const path = `/extraction-categories/${at(categoryId)}`;
    if (model !== READS_WITH)
      changes.push({
        name: category,
        after: false,
        run: () => tell("result_model", ["PATCH", path, { model: READS_WITH }]),
      });
    for (const each of dispositions) {
      const name = `${category}/${each.name}`;
      const want = kept.has(name) ? undefined : wanted.get(name);
      const one = `/dispositions/${at(each.id)}`;
      if (want === undefined) {
        changes.push({ name, after: true, run: () => tell("result_drop", ["DELETE", one]) });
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
    carries: (spec) => JSON.stringify([bodyOf(nameOf(spec), spec), questionsOf(spec), READS_WITH]),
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
    edited: (id, spec) =>
      ask("agent_read", ["GET", `/v3/agent/${at(id)}`], (given) => {
        if (!isObject(given)) return null;
        const { agent_config, composition_by_language } = bodyOf(nameOf(spec), spec);
        return differences({ ...agent_config, composition_by_language }, given).map(withOurs);
      }),
    resultChanges: async (id, spec) => {
      const held = await ask(
        "agent_results",
        ["GET", `/agent/${at(id)}/extraction-categories`],
        parsed(Held, (all) => all.categories),
      );
      return held.state === "done" ? { state: "done", value: changesFrom(held.value, id, spec, tell) } : held;
    },
  };
}

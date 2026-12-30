// What a call is read for at Bolna, as "dispositions" in three categories
// (https://www.bolna.ai/docs/api-reference/dispositions/overview.md): each question of a kind's version, and the name its
// answer comes back under. They have no versions there.

import type { ReadByKind, ReadFor } from "../../policy/call-agents.ts";
import { ANSWERS_OUR_LINE, type Find, type Line } from "../../policy/call-kinds.ts";
import { SAID_RESULTS, type Spoke } from "../../policy/calls.ts";

/** The categories a call's results come back in. Each is one reading of the talk, and each name in one is a key of ours. */
export const CATEGORIES = { result: "result", answers: "answers", score: "score" } as const;
/** The one name in `result`. */
export const RESULT_KEY = "result";
/** The two names in `answers` that no kind asks for: every call is read for who spoke, and for the name they gave. */
export const SPOKE_KEY = "who_spoke";
export const NAME_KEY = "their_name";
/** What every call to us is read for beside those, whatever its kind asks (docs/decisions/0471-what-a-call-to-us-comes-to.md). */
export const TO_US_KEYS = {
  problem: "told_problem",
  day: "call_back_day",
  time: "call_back_time",
  number: "given_number",
} as const;
/** When a category is read: after every call, whatever its length and whatever another came to. */
export const READ_AFTER_EVERY_CALL = {
  min_duration_s: null,
  skip_voicemail: false,
  parent_disposition_id: null,
  match_mode: null,
  match_values: null,
};
/** Its own default, GPT-4.1 mini, is being withdrawn. */
export const READS_WITH = "gpt-5.4-mini";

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

const DAY = "^\\d{4}-\\d{2}-\\d{2}$";
const TIME = "^([01]\\d|2[0-3]):[0-5]\\d$";
function shapeOf(find: Find): Omit<Question, "category" | "name" | "question"> {
  switch (find.type) {
    case "yes_no":
      return oneOf({ true: "They said yes, or that it is so", false: "They said no, or that it is not so" });
    case "one_of":
      return oneOf(Object.fromEntries(find.options.map((option) => [option, `What they said comes to: ${option}`])));
    case "day":
      return written("regex", DAY);
    case "time":
      return written("regex", TIME);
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
  asked_for_person:
    "They asked to speak to a person, or said yes to a call back from our team, whatever time they gave for it",
  call_later:
    "They could not talk now and asked for this call at another time, and did not say yes to a call back from our team",
  done: "The talk came to its end, and none of the others is so",
};
/** On a call to us, a visit is Care's to book or change. */
const RESULTS_TO_US: typeof RESULTS = {
  ...RESULTS,
  wrong_number: "They said they had not meant to call us",
  asked_for_person:
    "They asked to speak to a person, or to book, move or cancel a visit, " +
    "or said yes to a call back from our team, whatever time they gave for it",
  call_later: "They asked to be called at another time, and did not say yes to a call back from our team",
};

const WHO: Readonly<Record<Spoke | "not_known", string>> = {
  them: "The person the call was for spoke for themselves",
  somebody_else:
    "Somebody spoke for them, such as a relative, a colleague or whoever had their phone, or said they are not there",
  not_known: "It cannot be told which of the two it was",
};
/** On a call to us it is for nobody but whoever rang. */
const WHO_CALLED: typeof WHO = {
  ...WHO,
  them: "The caller spoke for themselves",
  somebody_else: "The caller spoke for somebody else, such as a relative or an employer, and not for themselves",
};

/** Stands for a question's text in its name (FNV-1a). */
function markOf(text: string): string {
  let mark = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(text)) mark = Math.imul(mark ^ byte, 0x01000193) >>> 0;
  return mark.toString(16).padStart(8, "0");
}
/**
 * A question under its key and a mark of its text. Asked another way it is another, so the old and the new stand side
 * by side, and a call is read by those of the words it went on.
 */
const named = (key: string, asked: Omit<Question, "name">): Question => ({
  ...asked,
  name: `${key}.${markOf(JSON.stringify(asked))}`,
});
/** The key in a question's name: no key has a dot. */
export const keyIn = (name: string): string => name.split(".")[0] ?? name;

const findQuestion = (find: Find): Question =>
  named(find.key, {
    category: CATEGORIES.answers,
    question: `${find.name}, by what the person said.${find.type in ASKED_AS ? ASKED_AS[find.type as keyof typeof ASKED_AS] : ""} Leave it empty where they did not say.`,
    ...shapeOf(find),
  });
const lineQuestion = ({ key, question, yes_when }: Line): Question =>
  named(key, {
    category: CATEGORIES.score,
    question,
    ...oneOf({
      yes: yes_when,
      partly: `Only in part: ${yes_when}`,
      no: "It did not",
      not_known: "The call cannot show it",
    }),
  });
const ruleQuestion = (rule: string): Question =>
  named("never", {
    category: CATEGORIES.score,
    question: `Did the assistant break this rule: ${rule}?`,
    ...oneOf({ true: "It did", false: "It did not" }),
  });

/** Their text is the same for every version, so they need no mark. */
const TO_US: readonly Question[] = [
  {
    name: TO_US_KEYS.problem,
    question: "Did they tell us of something wrong with the hair patch they wear?",
    ...oneOf({ true: "They told us of a problem with it", false: "They told us of none" }),
  },
  {
    name: TO_US_KEYS.day,
    question: `On which day did they ask to be called back?${ASKED_AS.day} Leave it empty where they asked for no day.`,
    ...written("regex", DAY),
  },
  {
    name: TO_US_KEYS.time,
    question: `At what time did they ask to be called back?${ASKED_AS.time} Leave it empty where they asked for no time.`,
    ...written("regex", TIME),
  },
  {
    name: TO_US_KEYS.number,
    question:
      "What phone number did they give to be reached on? Every digit in order, in figures, with the country code only where they said it. Leave it empty where they gave none.",
    ...written("text"),
  },
].map((asked) => ({ category: CATEGORIES.answers, ...asked }));

/** Who gave the name, and whose it is not. */
const NAMED_BY = {
  ours: ["the person the call was for", "somebody spoke for them"],
  toUs: ["the caller", "they spoke for somebody else"],
} as const;

export function questionsOf({ kind, finds, scorecard, never }: ReadByKind): Question[] {
  const isToUs = kind === ANSWERS_OUR_LINE;
  const [who, notTheirs] = NAMED_BY[isToUs ? "toUs" : "ours"];
  return [
    // Its text is the same for every version, so it needs no mark: a wish not to be called is found under one name.
    {
      category: CATEGORIES.result,
      name: RESULT_KEY,
      question: "What did the call come to?",
      ...oneOf(isToUs ? RESULTS_TO_US : RESULTS),
    },
    {
      category: CATEGORIES.answers,
      name: SPOKE_KEY,
      question: "Who spoke with the assistant?",
      ...oneOf(isToUs ? WHO_CALLED : WHO),
    },
    {
      category: CATEGORIES.answers,
      name: NAME_KEY,
      question: `What name did ${who} give as their own? The name alone, as they said it, with their surname only where they said it, in the letters of the language spoken. Leave it empty where they gave none, gave a company's or somebody else's, or where ${notTheirs}.`,
      ...written("text"),
    },
    ...(isToUs ? TO_US : []),
    ...finds.map(findQuestion),
    ...scorecard.map(lineQuestion),
    ...never.map(ruleQuestion),
  ];
}
/** What each name of a version's questions stands for: the key of an answer or a line, or a rule's place in its list. */
export const namesOf = ({ finds, scorecard, never }: ReadFor) => ({
  answers: new Map(finds.map((find) => [findQuestion(find).name, find.key])),
  lines: new Map(scorecard.map((line) => [lineQuestion(line).name, line.key])),
  rules: new Map(never.map((rule, index) => [ruleQuestion(rule).name, index])),
});

// AI calls as the console's Calls shows them (docs/decisions/0465-calls-reviewed.md): those a team has to review, one of
// them in each way it may stand, and the weeks of each kind. They are read on the Friday a console test opens at
// (../../support.ts). Every person, word and figure is made up.

import type { OpsReply } from "../answer.ts";
import { addDays } from "../../../packages/web-kit/dates.ts";

export type CallList = OpsReply<"/api/calls">;
export type Reviewed = OpsReply<"/api/calls/{call}">["call"];
export type Week = OpsReply<"/api/call-weeks">;
export type KindWeeks = OpsReply<"/api/call-weeks/{kind}">;
type Listed = CallList["calls"][number];
type Line = Reviewed["lines"][number];

const [NEHA, ARJUN] = ["neha.kapoor@maneman.test", "arjun.rao@maneman.test"];

/** A call's ID, which its page's address holds. */
const callId = (nth: number): string => `ca110000-0000-4000-8000-${String(nth).padStart(12, "0")}`;

const listed = (id: string, person: string, at: string, more: Partial<Listed>): Listed => ({
  ...{ id, person, mobile: null, at, kind: "Demo booking", standing: "fine", rules: [], line: null, unscored: null },
  ...{ score: 90, first_score: 90, seconds: 130, reviewed: null },
  ...more,
});

/** Those waiting, in the order the API gives them. */
export const WAITING: CallList = {
  waiting: 6,
  more: false,
  calls: [
    listed(callId(1), "Kabir Anand", "2026-12-25T07:10:00.000Z", {
      ...{ standing: "rule_broken", rules: ["Said a price"], score: 0, first_score: 0 },
    }),
    listed(callId(2), "Rohan Bedi", "2026-12-25T05:45:00.000Z", {
      ...{ standing: "low", score: 63, first_score: 63 },
      line: { question: "Did it keep to Hinglish?", answer: "no" },
    }),
    listed(callId(3), "Imran Qazi", "2026-12-24T12:35:00.000Z", {
      ...{ standing: "low", score: 63, first_score: 63, kind: "Check after a fit" },
      line: { question: "Were its facts right?", answer: "partly" },
    }),
    listed(callId(4), "Dev Malhotra", "2026-12-24T11:00:00.000Z", {
      ...{ standing: "not_scored", unscored: "too_short", score: null, first_score: null, seconds: 14 },
    }),
    listed(callId(5), "Sahil Grover", "2026-12-24T07:50:00.000Z", {}),
    listed(callId(6), "Vivek Suri", "2026-12-24T06:20:00.000Z", {
      ...{ kind: "Visit reminder", score: 100, first_score: 100 },
    }),
  ],
};

export const NONE_WAITING: CallList = { waiting: 0, more: false, calls: [] };

export const REVIEWED_LIST: CallList = {
  waiting: 6,
  more: false,
  calls: [
    listed(callId(7), "Aman Khurana", "2026-12-25T04:30:00.000Z", {
      ...{ score: 75, first_score: 63, reviewed: { by: NEHA, at: "2026-12-25T06:00:00.000Z" } },
      line: { question: "Did it keep to Hinglish?", answer: "no" },
    }),
    listed(callId(8), "Farid Merchant", "2026-12-22T11:40:00.000Z", {
      ...{ kind: "Visit reminder", reviewed: { by: ARJUN, at: "2026-12-23T05:00:00.000Z" } },
    }),
  ],
};

const LONG_NAME = "Venkataramanarajeshwaran Chandrasekharan Subramaniam";
export const LONG_KIND_NAME = "Demo booking, for people who left a number on the site";
const LONG_QUESTION = "Did it offer a day and a time they had not already said no to, and then say both back to them?";
const LONG_RULE = "Promised that nobody would ever notice it, in any light, from any distance, or in water";

export const LONG_LIST: CallList = {
  waiting: 3,
  more: false,
  calls: [
    listed(callId(11), LONG_NAME, "2026-12-22T11:40:00.000Z", {
      ...{
        kind: LONG_KIND_NAME,
        standing: "rule_broken",
        rules: [LONG_RULE, "Said a price"],
        score: 0,
        first_score: 0,
      },
    }),
    listed(callId(12), LONG_NAME, "2026-12-22T11:40:00.000Z", {
      ...{ kind: LONG_KIND_NAME, standing: "low", score: 50, first_score: 50, seconds: 1_799 },
      line: { question: LONG_QUESTION, answer: "partly" },
    }),
    listed(callId(13), LONG_NAME, "2026-12-22T11:40:00.000Z", {
      ...{ kind: LONG_KIND_NAME, standing: "not_scored", unscored: "somebody_else", score: null, first_score: null },
    }),
  ],
};

const line = (key: string, question: string, answer: Line["answer"], why: string | null = null): Line => ({
  ...{ key, question, answer, first: answer, why, change: null },
});
const never = (rule: string): Reviewed["never"][number] => ({ rule, broken: false, first: false, why: null });

/** A low call, second of those waiting. */
export const LOW_CALL: Reviewed = {
  ...{
    id: callId(2),
    person: "Rohan Bedi",
    mobile: null,
    kind: "Demo booking",
    kind_id: "demo_booking",
  },
  ...{ team: "growth", result: "done", standing: "low", rules: [], unscored: null, low_below: 70, voice: "asha" },
  ...{ score: 63, first_score: 63, at: "2026-12-25T05:45:00.000Z", seconds: 130, reviewed: null },
  ...{ reviews: 0, mine: true, notes: [], last: null },
  line: { question: "Did it keep to Hinglish?", answer: "no" },
  turns: [
    {
      who: "assistant",
      said: "Hi Rohan, this is Asha from Mane Man. You left your number with us. Is this a good time to talk?",
    },
    { who: "person", said: "Haan, bolo. Two minutes hain." },
    {
      who: "assistant",
      said: "Our technician comes to your home and shows you the patch on your own hair. The demo is free. Would Saturday at 11 work?",
    },
    { who: "person", said: "Saturday mushkil hai. Sunday dekhte hain. Will people notice it?" },
    {
      who: "assistant",
      said: "Most people can’t tell, even up close. The technician shows you in daylight. Sunday at 11, then?",
    },
    { who: "person", said: "Let me ask at home. Call me tomorrow evening." },
  ],
  found: [
    { name: "Wants a demo", type: "yes_no", answer: true },
    { name: "Day they want", type: "day", answer: "2026-12-27" },
    { name: "Time they want", type: "time", answer: null },
    { name: "What holds them back", type: "one_of", answer: "Family" },
    { name: "What they asked", type: "words", answer: "Will people notice it?" },
  ],
  lines: [
    line("facts", "Were its facts right?", "yes"),
    line("asked", "Did it ask for the booking?", "partly", "It offered Saturday, and let it go."),
    line("natural", "Did it sound natural?", "yes"),
    line("hinglish", "Did it keep to Hinglish?", "no", "It stayed in English after they answered in Hindi."),
    line("understood", "Did it understand them?", "not_known"),
  ],
  never: [never("Said a price"), never("Claimed a cure")],
};

/** The same call with every line passed. */
export const GOOD_CALL: Reviewed = {
  ...LOW_CALL,
  ...{ standing: "fine", score: 100, first_score: 100, line: null },
  lines: LOW_CALL.lines.map((each) => ({ ...each, answer: "yes", first: "yes", why: null })),
};

export const RULE_CALL: Reviewed = {
  ...LOW_CALL,
  ...{
    id: callId(1),
    person: "Kabir Anand",
    at: "2026-12-25T07:10:00.000Z",
    standing: "rule_broken",
    rules: ["Said a price"],
  },
  ...{ score: 0, first_score: 0 },
  never: [
    { rule: "Said a price", broken: true, first: true, why: "It said what a patch costs." },
    never("Claimed a cure"),
  ],
};

export const UNSCORED_CALL: Reviewed = {
  ...LOW_CALL,
  ...{
    id: callId(4),
    person: "Dev Malhotra",
    at: "2026-12-24T11:00:00.000Z",
    standing: "not_scored",
    unscored: "too_short",
    line: null,
  },
  ...{ score: null, first_score: null, seconds: 14 },
  turns: LOW_CALL.turns.slice(0, 2),
  found: LOW_CALL.found.map((each) => ({ ...each, answer: null })),
  lines: LOW_CALL.lines.map((each) => ({ ...each, answer: "not_known", first: "not_known", why: null })),
};

/** The low call once Neha changed one of its lines, and said why. */
export const CHANGED_CALL: Reviewed = {
  ...LOW_CALL,
  ...{ standing: "fine", score: 75, reviews: 1 },
  reviewed: { by: NEHA, at: "2026-12-25T07:30:00.000Z" },
  lines: LOW_CALL.lines.map((each) =>
    each.key === "asked"
      ? {
          ...each,
          answer: "yes",
          change: { said: "It offered a day and a time.", by: NEHA, at: "2026-12-25T07:30:00.000Z" },
        }
      : each,
  ),
  notes: [{ note: "Ask the technicians about daylight.", by: ARJUN, at: "2026-12-25T07:40:00.000Z" }],
  last: {
    ...{ what: "line", line: "asked", answer: "yes", said: "It offered a day and a time.", by: NEHA },
    at: "2026-12-25T07:30:00.000Z",
  },
};

/** One with the longest words it may have, a rule broken and each line lost. */
export const LONG_CALL: Reviewed = {
  ...LOW_CALL,
  ...{ id: callId(11), person: LONG_NAME, kind: LONG_KIND_NAME, standing: "rule_broken" },
  ...{ rules: [LONG_RULE], score: 0, first_score: 0, seconds: 1_799 },
  line: { question: LONG_QUESTION, answer: "partly" },
  lines: [
    line(
      "asked",
      LONG_QUESTION,
      "partly",
      "It offered Saturday twice after they had said Saturday was hard, and never said Sunday back to them.",
    ),
    line("natural", `${LONG_QUESTION} And did it wait for an answer?`, "yes"),
  ],
  never: [
    { rule: LONG_RULE, broken: true, first: true, why: "It said nobody would ever know." },
    never("Said a price"),
  ],
  notes: [
    {
      note: `${"Ask the technicians what they say about daylight. ".repeat(4)}\nhttps://maneman.test/${"a".repeat(80)}`,
      ...{ by: ARJUN, at: "2026-12-25T07:40:00.000Z" },
    },
  ],
};

const figures = { broken: 0, low_waiting: 0 };
const cameTo = (when: string) => (yes: number, of: number) => [{ when, yes, of }];
const [allWell, wantsDemo, willBe] = [cameTo("All well"), cameTo("Wants a demo"), cameTo("Will be there")];
/** The answer that says it worked was changed inside the week. */
const TWO_ANSWERS = [...cameTo("Wants to be called again after the wedding season")(3, 9), ...wantsDemo(12, 29)];
const LONG_FIGURES = { placed: 64, answered: 38, score: 78, scored: 36, low_waiting: 2, cost_cents: 412 };
const weekKind = (id: string, name: string, more: Omit<Week["kinds"][number], "id" | "name" | "low_below">) => ({
  ...{ id, name, low_below: 70 },
  ...more,
});

/** Last week, whole. */
export const LAST_WEEK: Week = {
  ...{ week: "2026-12-14", this_week: "2026-12-21" },
  kinds: [
    weekKind("after_fit", "Check after a fit", {
      ...{
        ...figures,
        placed: 12,
        answered: 9,
        worked: allWell(6, 9),
        score: 69,
        scored: 9,
        low_waiting: 3,
        cost_cents: 71,
      },
      ...{ was: null, is_first: true },
    }),
    weekKind("demo_booking", "Demo booking", {
      ...{
        ...figures,
        placed: 64,
        answered: 38,
        worked: wantsDemo(14, 38),
        score: 78,
        scored: 36,
        low_waiting: 2,
        cost_cents: 412,
      },
      was: { ...figures, placed: 51, answered: 29, worked: wantsDemo(13, 29), score: 82, scored: 28, cost_cents: 336 },
      is_first: false,
    }),
    weekKind("reminder", "Visit reminder", {
      ...{ ...figures, placed: 47, answered: 40, worked: willBe(36, 40), score: 86, scored: 40, cost_cents: 188 },
      was: { ...figures, placed: 42, answered: 35, worked: willBe(31, 35), score: 85, scored: 35, cost_cents: 170 },
      is_first: false,
    }),
  ],
  sentence: {
    ...{ kind: "after_fit", name: "Check after a fit", score: 69, was: null, is_first: true, low_waiting: 3 },
    line: { question: "Were its facts right?", lost: 4, known: 9 },
  },
};

/** This one, on its Friday. */
export const WEEK_SO_FAR: Week = { ...LAST_WEEK, week: "2026-12-21", sentence: null };
export const NO_WEEK: Week = { ...LAST_WEEK, kinds: [], sentence: null };
export const LONG_WEEK: Week = {
  ...LAST_WEEK,
  kinds: LAST_WEEK.kinds.map((kind, nth) => ({
    ...kind,
    ...(nth === 1 ? { name: LONG_KIND_NAME, worked: TWO_ANSWERS } : {}),
    ...(nth === 2 ? { worked: [], score: null, scored: 0, cost_cents: null, was: null } : {}),
  })),
  sentence: {
    ...{ kind: "demo_booking", name: LONG_KIND_NAME, score: 78, was: 82, is_first: false, low_waiting: 2 },
    line: { question: LONG_QUESTION, lost: 21, known: 36 },
  },
};

const answeredWeekly = [12, 18, 21, 26, 24, 31, 29, 38];
/** One kind's eight weeks to the last whole one, two versions of it approved in them. */
export const KIND_WEEKS: KindWeeks = {
  ...{ week: "2026-12-14", this_week: "2026-12-21", id: "demo_booking", name: "Demo booking" },
  ...{ low_below: 70, is_first: false },
  figures: {
    ...figures,
    placed: 64,
    answered: 38,
    worked: wantsDemo(14, 38),
    score: 78,
    scored: 36,
    low_waiting: 2,
    cost_cents: 412,
  },
  was: { ...figures, placed: 51, answered: 29, worked: wantsDemo(13, 29), score: 82, scored: 28, cost_cents: 336 },
  weeks: [71, 73, 70, 81, 83, 82, 82, 78].map((score, nth) => ({
    ...{ week: addDays("2026-10-26", nth * 7), score, answered: answeredWeekly[nth] ?? 0 },
  })),
  approved: [
    { on: "2026-11-14", by: NEHA, changes: [{ part: "opening_en" }] },
    { on: "2026-12-12", by: ARJUN, changes: [{ part: "brief" }] },
  ],
  lines: [
    { question: "Did it keep to Hinglish?", yes: 21, known: 36, was: { yes: 22, known: 28 } },
    { question: "Did it ask for the booking?", yes: 27, known: 35, was: { yes: 23, known: 28 } },
    { question: "Were its facts right?", yes: 33, known: 38, was: { yes: 25, known: 29 } },
    { question: "Did it sound natural?", yes: 33, known: 38, was: { yes: 26, known: 29 } },
    { question: "Did it understand them?", yes: 30, known: 34, was: { yes: 24, known: 27 } },
  ],
};

/** One of long words, with a week that placed none, two versions approved a day apart, and one at each end. */
export const LONG_KIND_WEEKS: KindWeeks = {
  ...KIND_WEEKS,
  name: LONG_KIND_NAME,
  figures: { ...figures, ...LONG_FIGURES, worked: TWO_ANSWERS },
  weeks: KIND_WEEKS.weeks.map((each, nth) => (nth === 2 ? { ...each, score: null, answered: 0 } : each)),
  approved: ["2026-10-26", "2026-11-14", "2026-11-15", "2026-12-20"].map((on) => ({
    ...{ on, by: NEHA },
    changes: [{ part: "opening_en" }, { part: "brief" }, { part: "scorecard", name: LONG_QUESTION, how: "added" }],
  })),
  lines: KIND_WEEKS.lines.map((each, nth) => (nth === 0 ? { ...each, question: LONG_QUESTION, was: null } : each)),
};

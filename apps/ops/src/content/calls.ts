// Calls: the AI calls a team reviews (docs/decisions/0465-calls-reviewed.md).

import { clockOf, indiaDate, addDays } from "@maneman/web-kit/dates";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { lengthShort } from "@maneman/web-kit/visit-length";
import { plainDate } from "@maneman/web-kit/plain-date";
import type { components } from "../api-schema.ts";
import { FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";
import { timeline } from "./timeline.ts";

type Call = components["schemas"]["ReviewedCall"];
type Answer = Call["lines"][number]["answer"];

const upper = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);

/**
 * A line that cost a call points, in a few words where its question's own grammar gives them: "Did it keep to
 * Hinglish?" answered no is "Didn’t keep to Hinglish", and "Were its facts right?" partly is "Facts partly right".
 */
function lostOn({ question, answer }: { readonly question: string; readonly answer: "no" | "partly" }): string {
  const did = /^Did it (.+)\?$/i.exec(question);
  if (did?.[1] !== undefined && answer === "no") return `Didn’t ${did[1]}`;
  const were = /^(?:Were|Was) its (\S+) (\S+)\?$/i.exec(question);
  if (were?.[1] !== undefined && were[2] !== undefined)
    return `${upper(were[1])} ${answer === "no" ? "not" : "partly"} ${were[2]}`;
  return `${question} ${upper(answer)}`;
}

/** A moment in a sentence: "today, 4:20 pm", "yesterday, 6:05 pm", "22 Dec, 5:10 pm". */
function moment(at: string, today: string): string {
  const date = indiaDate(at);
  const near = new Map([
    [today, "today"],
    [addDays(today, -1), "yesterday"],
  ]);
  return `${near.get(date) ?? plainDate(date)}, ${clockOf(at)}`;
}

const ANSWERS: Readonly<Record<Answer, string>> = { yes: "Yes", partly: "Partly", no: "No", not_known: "Not known" };

const [BROKEN, NOT_BROKEN] = ["Broken", "Not broken"];

/** What is open in a drawer: a line by its key, or the rules; null where none is. */
type Own = { readonly line: string } | "rules" | null;

/**
 * All that others changed of a call while it was being read, each with who and why: what is open (`own`) first, then the
 * rest in turn; and that somebody agreed, where that came last.
 */
function first(
  since: {
    readonly lines: readonly Call["lines"][number][];
    readonly rules: readonly Call["never"][number][];
    readonly agreed: { readonly by: string; readonly at: string } | null;
  },
  { who, today, own }: { who: (by: string) => string; today: string; own: Own },
): string {
  const at = (when: string) => (indiaDate(when) === today ? `at ${clockOf(when)}` : `on ${moment(when, today)}`);
  const changes = [
    ...since.lines.map(({ key, question, answer, change }) => {
      const isThis = own !== null && own !== "rules" && own.line === key;
      return { change, isOwn: isThis, what: isThis ? "this" : `“${question}”`, to: ANSWERS[answer] };
    }),
    ...since.rules.map(({ rule, broken, change }) => {
      return { change, isOwn: own === "rules", what: `“${rule}”`, to: broken ? BROKEN : NOT_BROKEN };
    }),
  ].flatMap(({ change, ...each }) => (change === null ? [] : [{ ...change, ...each }]));
  return [
    ...changes
      .toSorted((one, other) => Number(other.isOwn) - Number(one.isOwn) || one.nth - other.nth)
      .map(
        ({ by, what, to, said, ...each }) =>
          `${who(by)} changed ${what} to ${to} ${at(each.at)}${said === null ? "." : `: “${said}”`}`,
      ),
    ...(since.agreed === null
      ? []
      : [`${who(since.agreed.by)} agreed with this score ${at(since.agreed.at)}, while you were reading.`]),
  ].join(" ");
}

export const calls = {
  label: "Calls to review",
  show: "Show",
  tabs: { waiting: "Waiting", reviewed: "Reviewed" },
  columns: {
    person: "Person",
    why: "Why",
    score: "Score",
    kind: "Kind of call",
    when: "When",
    length: "Length",
    by: "Reviewed by",
  },
  none: { waiting: "Every call is reviewed.", reviewed: "No call is reviewed yet." },
  /** Under a list that stops before the last of them, and how to reach those where this person can. */
  more: {
    waiting: (shown: number, all: number, mayReview: boolean) =>
      keptWhole(
        `Showing the first ${String(shown)} of ${String(all)}.${mayReview ? " Review these to see the rest." : ""}`,
      ),
    reviewed: (shown: number, mayChooseCity: boolean) =>
      keptWhole(`Showing the latest ${String(shown)}.${mayChooseCity ? " Choose a city for older ones." : ""}`),
  },
  notScored: "Not scored",
  unscored: {
    somebody_else: "Somebody else answered",
    too_short: "Too short to score",
    none_came: "No score came",
  },
  lostOn,
  was: (score: number) => `was ${String(score)}`,
  /** "Today, 12:40 pm", "Yesterday, 6:05 pm", or "22 Dec, 5:10 pm". */
  when: (at: string, today: string): string => keptWhole(upper(moment(at, today))),
  /** "2 min 10 sec", "14 sec" or "3 min". */
  length: (seconds: number): string => {
    const all = Math.round(seconds);
    const [min, sec] = [Math.floor(all / 60), all % 60];
    const parts = [...(min === 0 ? [] : [lengthShort(min)]), ...(sec === 0 && min > 0 ? [] : [`${String(sec)} sec`])];
    return keptWhole(parts.join(" "));
  },
  /** One call's own page. */
  page: {
    missing: "This call isn’t here any more.",
    badges: { rule_broken: "Rule broken", low: "Low", reviewed: "Reviewed" },
    cameTo: timeline.call.cameTo,
    /** Who spoke for us, on a call with no voice chosen. */
    assistant: timeline.call.assistant,
    place: (nth: number, all: number) => keptWhole(`${String(nth)} of ${String(all)}`),
    previous: "The call before",
    next: "The call after",
    agree: "Agree and next",
    leave: "Leave unscored, next",
    last: "Reviewed. That was the last one.",
    said: "What was said",
    whole: (length: string) => `Whole call, ${length}`,
    noWords: "No words were kept.",
    found: "Found out",
    score: "Score",
    of: "of 100",
    low: (below: number) => keptWhole(`Low is below ${String(below)}`),
    was: (score: string) => `was ${score}`,
    unscored: { somebody_else: "Somebody else answered", too_short: "Too short to judge", none_came: "No score came" },
    reviewedBy: (who: string, at: string, today: string) => keptWhole(`Reviewed by ${who}, ${moment(at, today)}`),
    answers: ANSWERS,
    rule: (rule: string) => `Rule broken: ${rule}`,
    rules: "Rules",
    noneBroken: "None broken",
    broken: BROKEN,
    notBroken: NOT_BROKEN,
    rest: (passed: number, unknown: number) =>
      keptWhole(
        [
          ...(passed > 0 ? [`${String(passed)} passed`] : []),
          ...(unknown > 0 ? [`${String(unknown)} not known`] : []),
        ].join(", "),
      ) || "No rule broken",
    change: "Change",
    changeLabel: (what: string) => `Change: ${what}`,
    noteBy: (who: string, at: string, today: string) => keptWhole(`${who}, ${moment(at, today)}`),
    brief: "Fix the brief",
    library: "Add to the library",
    added: "Added to the library.",
    first,
    still: "You can still change it.",
    line: {
      first: "First answer",
      yours: "Your answer",
      why: "Why, if you want to say",
      save: "Save",
      unchanged: "Choose another answer.",
    },
    rulesTitle: "Rules broken",
    rulesUnchanged: "Change a rule.",
    without: (score: string) => `Without a broken rule: ${score}`,
    note: { title: "Add note", box: "Note" },
    keep: {
      title: "Keep as a test caller",
      name: "Name",
      part: "Your part",
      hint: "A line each. Leave out names, numbers and places.",
      goesWell: "Goes well when",
      add: "Keep caller",
      done: "Test caller kept.",
    },
    errors: {
      note: "Write the note.",
      name: "Name the caller.",
      part: "Say what the caller says.",
      goes_well: "Say when it goes well.",
      empty: "Fill this in.",
      length: "Say it in fewer words.",
      line_break: "Keep it to one line.",
      person: "Leave out their name.",
      number: "Leave out long numbers.",
      place: "Leave out where they are.",
      name_taken: "This kind has a caller of that name.",
      not_found: "This call isn’t here any more.",
      superseded: FAILED,
      not_permitted: NOT_PERMITTED,
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      internal_error: UNCONFIRMED,
      unknown: FAILED,
    },
  },
};

// Calls · By week: what each kind of AI call came to (docs/decisions/0465-calls-reviewed.md).

import { addDays } from "@maneman/web-kit/dates";
import { counted } from "@maneman/web-kit/figures";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { inCurrency } from "@maneman/web-kit/money";
import { plainDate, plainRange } from "@maneman/web-kit/plain-date";
import type { components } from "../api-schema.ts";

type Sentence = NonNullable<components["schemas"]["CallWeek"]["sentence"]>;

/** How its score stands beside the week before, where it had one. */
function moved({ score, was, is_first: isFirst }: Sentence): string {
  if (isFirst) return " in its first week";
  return was === null || was === score ? "" : `, ${score < was ? "down" : "up"} from ${String(was)}`;
}

export const callWeeks = {
  label: "The week by kind of call",
  previous: "The week before",
  next: "The week after",
  /** "14 to 20 Dec", with ", so far" for the week that is not over. */
  week: (monday: string, isNow: boolean): string => {
    const [from, to] = plainRange(monday, addDays(monday, 6));
    return keptWhole(`${from} to ${to}${isNow ? ", so far" : ""}`);
  },
  columns: {
    kind: "Kind of call",
    answered: "Answered",
    worked: "It worked",
    score: "Score",
    low: "Low to review",
    cost: "Cost",
  },
  none: "No call was placed this week.",
  of: (some: number, all: number) => keptWhole(`${String(some)} of ${String(all)}`),
  worked: (when: string, some: number, all: number) => keptWhole(`${when}: ${String(some)} of ${String(all)}`),
  was: (before: string) => keptWhole(`was ${before}`),
  first: "first week",
  notScored: "Not scored",
  low: (count: number) => (count === 0 ? "None" : counted(count, "call", "calls")),
  lowShort: (count: number) => `${String(count)} low`,
  /** What the provider charged, in US dollars as it reports it. */
  cost: (cents: number) => inCurrency(Math.round(cents), "USD"),
  sentence: (sentence: Sentence): string => {
    const { name, score, line } = sentence;
    const lost =
      line === null
        ? ""
        : ` It lost most on “${line.question}”, on ${String(line.lost)} of ${counted(line.known, "call", "calls")}.`;
    return keptWhole(`${name} scored ${String(score)}${moved(sentence)}.${lost}`);
  },
  /** One kind's own page. */
  beside: (monday: string, isNow: boolean): string => {
    const [from, to] = plainRange(monday, addDays(monday, 6));
    return keptWhole(`${from} to ${to}, ${isNow ? "so far" : "beside the week before"}`);
  },
  went: "Score, eight weeks",
  day: (day: string) => keptWhole(plainDate(day)),
  calls: (count: number) => counted(count, "call", "calls"),
  approved: (day: string, who: string) => keptWhole(`Approved ${plainDate(day)}, ${who}`),
  lowBelow: (below: number) => keptWhole(`Low, below ${String(below)}`),
  scorecard: { title: "Scorecard, worst first", question: "Question", yes: "Yes", before: "Week before" },
  read: (count: number) => (count === 1 ? "Read the low call" : `Read the ${String(count)} low calls`),
};

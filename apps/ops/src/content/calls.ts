// Calls: the AI calls a team reviews (docs/decisions/0465-calls-reviewed.md).

import { clockOf, indiaDate, addDays } from "@maneman/web-kit/dates";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { plainDate } from "@maneman/web-kit/plain-date";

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
  notScored: "Not scored",
  unscored: {
    somebody_else: "Somebody else answered",
    too_short: "Too short to score",
    none_came: "No score came",
  },
  lostOn,
  was: (score: number) => `was ${String(score)}`,
  /** "Today, 12:40 pm", "Yesterday, 6:05 pm", or "22 Dec, 5:10 pm". */
  when: (at: string, today: string): string => {
    const date = indiaDate(at);
    const near = new Map([
      [today, "Today"],
      [addDays(today, -1), "Yesterday"],
    ]);
    return keptWhole(`${near.get(date) ?? plainDate(date)}, ${clockOf(at)}`);
  },
  /** "2 min 10 sec", "14 sec" or "3 min". */
  length: (seconds: number): string => {
    const all = Math.round(seconds);
    const [min, sec] = [Math.floor(all / 60), all % 60];
    const parts = [
      ...(min === 0 ? [] : [`${String(min)} min`]),
      ...(sec === 0 && min > 0 ? [] : [`${String(sec)} sec`]),
    ];
    return keptWhole(parts.join(" "));
  },
};

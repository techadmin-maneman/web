// What a call found out, an answer at a time, as the console reads it: on the call's own page, and in its drawer on a
// person's Timeline.

import { clockAt } from "@maneman/web-kit/dates";
import { quantity } from "@maneman/web-kit/figures";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { plainDay } from "@maneman/web-kit/plain-date";
import type { components } from "../api-schema.ts";
import { timeline } from "../content/timeline.ts";

type Found = components["schemas"]["ReviewedCall"]["found"][number];
const { answers } = timeline.call;

export function foundWords({ type, answer }: Pick<Found, "type" | "answer">): string {
  if (answer === null) return answers.notKnown;
  if (typeof answer === "boolean") return answer ? answers.yes : answers.no;
  if (typeof answer === "number") return quantity(answer);
  if (type === "time") return keptWhole(clockAt(answer));
  return type === "day" ? keptWhole(plainDay(answer)) : answer;
}

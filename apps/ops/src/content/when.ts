// When something was done, inside a sentence.

import { clockOf, indiaDate } from "@maneman/web-kit/dates";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { dayTime } from "@maneman/web-kit/plain-date";

/** "at 4:32 pm", or "on Fri 18 Dec, 4:32 pm" for another day. */
export const atTime = (at: string, today: string): string =>
  keptWhole(indiaDate(at) === today ? `at ${clockOf(at)}` : `on ${dayTime(at)}`);

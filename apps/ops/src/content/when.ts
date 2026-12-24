// When something was done, inside a sentence.

import { indiaClock, indiaDate, shortDate } from "@maneman/web-kit/dates";

/** "at 4:32 pm", or "on Fri 18 Dec, 4:32 pm" for another day. */
export const atTime = (at: string, today: string): string =>
  indiaDate(at) === today ? `at ${indiaClock(at)}` : `on ${shortDate(indiaDate(at))}, ${indiaClock(at)}`;

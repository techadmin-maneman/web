// The readable copy's parts for our assistant's calls (./my-data.ts; docs/decisions/0441-calls-in-the-flows.md): each one
// made, when they asked us not to call, and each one held until their number was checked.

import { code, named, text, time, type Part } from "./my-data-fields.ts";
import { CALL_ASK_ENDS, CALL_ENDS, CALL_REVIEWS, CALL_STATES } from "./my-data-words.ts";

export const CALL_PARTS = {
  calls: {
    title: "Calls our assistant made to you",
    fields: {
      name: text("About"),
      state: named("Status", CALL_STATES),
      placed_at: time("Called"),
      ended_at: time("Ended"),
      tries: text("Tries"),
      seconds: text("Seconds spoken"),
      result: named("How it ended", CALL_ENDS),
      note: text("Our note"),
      answers: text("What you told us"),
      transcript: text("What was said"),
      scored: text("How our assistant did"),
      broken: text("Rules it broke"),
      score_now: text("Its score, to 100"),
    },
  },
  call_reviews: {
    title: "Our reviews of those calls",
    fields: {
      at: time("Reviewed"),
      what: named("What we did", CALL_REVIEWS),
      said: text("What we wrote"),
      score: text("Score after it"),
    },
  },
  call_stops: {
    title: "When you asked us not to call",
    fields: { source: code("Where"), at: time("When") },
  },
  call_asks: {
    title: "Calls held until your number was checked",
    fields: {
      name: text("About"),
      asked_at: time("Held"),
      outcome: named("What was decided", CALL_ASK_ENDS),
      ended_at: time("Decided"),
    },
  },
} satisfies Readonly<Record<string, Part>>;

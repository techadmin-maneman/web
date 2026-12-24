// The questions before a visit (docs/decisions/0385-the-questions-before-a-visit.md): Home's line to them and their page,
// in the words the site's booked page asks them in, but for its Send.

import { HAIR_QUESTION_WORDS } from "@maneman/web-kit/hair-questions";

export const questions = {
  ...HAIR_QUESTION_WORDS,
  send: "Send answers",
  /** Of another brand's, before our first service of it. */
  hairPatch: {
    title: "Your hair patch",
    brand: "Brand",
    fitted: "Fitted",
    lastService: "Last service",
    hint: "Optional",
  },
  /** Once they are sent. */
  sent: ["Answers sent"] as const,
  done: "Done",
} as const;

// The questions before a visit (docs/decisions/0385-the-questions-before-a-visit.md): Home's line to them and their page,
// in the words the site's booked page asks them in.

import { HAIR_QUESTION_WORDS } from "@maneman/web-kit/hair-questions";

export const questions = {
  ...HAIR_QUESTION_WORDS,
  /** Once they are sent. */
  sent: ["Thank you", "Your technician will have your answers."] as const,
  done: "Done",
} as const;

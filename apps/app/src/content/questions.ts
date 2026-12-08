// The questions before a visit (docs/decisions/0385-the-questions-before-a-visit.md): Home's line to them and their page.
// The stages are named as the site's scale names them.

import { keptWhole } from "@maneman/web-kit/kept-whole";

export const questions = {
  /** Home's line. */
  row: "Answer a few questions",
  rowMeta: "They help your technician prepare",
  stage: "Choose your stage",
  stageName: (numeral: string) => keptWhole(`Stage ${numeral}`),
  stages: {
    III: "A clear M",
    IV: "Front and crown",
    V: "The bridge narrows",
    VI: "The bridge is gone",
    VII: "A rim only",
  },
  notSure: "Not sure",
  remedies: "Remedies tried",
  remedyNames: {
    none: "None",
    minoxidil: "Minoxidil",
    finasteride: "Finasteride",
    transplant: "Transplant",
    other_systems: "Other hair systems",
    other: "Other",
  },
  skin: "Skin conditions and allergies (optional)",
  send: "Send",
  sending: "Sending…",
  failed: "That didn’t send. Try again.",
  /** Once they are sent. */
  sent: ["Thank you", "Your technician will have your answers."] as const,
  done: "Done",
} as const;

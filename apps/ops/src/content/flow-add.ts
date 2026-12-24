// The words of the drawers that add a message or a call to a flow (../flows/AddMessage.tsx).

import { said } from "./said.ts";

export const adding = {
  name: "Name",
  kind: "Kind",
  kinds: { visit: "About their visit", promotional: "Promotional" },
  words: said.words,
  buttonOpens: "Button opens",
  opens: { none: "No button", page: "The booking page" },
  /** What the button that stops messages says, as WhatsApp has it. */
  stop: { en: "Stop these messages", hi: "ये मैसेज बंद करें" },
  details: { first_name: "first name", visit_day: "visit day", booking_link: "booking link" },
  errors: { name: "Give it a name.", kind: "Choose its kind." },
} as const;

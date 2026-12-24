// The words of the drawers that add a message or a call to a flow (../flows/AddDrawer.tsx), and of a message's kind.

import { FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";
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
  /** What a box left empty asks for. */
  missing: { place: "Choose what it comes after.", name: "Give it a name.", kind: "Choose its kind." },
  /** Why a message's kind was not changed. */
  kindErrors: {
    superseded: "Someone changed this message first. Save again to change its kind.",
    in_use: "A flow that’s on sends this, so its kind stays.",
    not_changeable: "Its kind can’t be changed.",
    not_permitted: NOT_PERMITTED,
    offline: OFFLINE,
    unconfirmed: UNCONFIRMED,
    unknown: FAILED,
  },
} as const;

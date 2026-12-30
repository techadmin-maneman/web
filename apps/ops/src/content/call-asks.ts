// What Growth read as they decide whether our assistant calls a number nobody has proved
// (docs/decisions/0446-who-may-be-called.md): on the task's row on Tasks, and in its drawer.

import { clockOf } from "@maneman/web-kit/dates";
import { FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";

/** Where they left their number with us. */
const WHERE = {
  form: "on the booking form",
  waitlist: "on the waitlist",
  tryon: "trying a look on",
  whatsapp: "on WhatsApp",
  phone: "on a call",
  instagram: "on Instagram",
} as const;

export const callAsks = {
  call: "Call",
  dontCall: "Don’t call",
  callLabel: (who: string) => `Call ${who}`,
  dontCallLabel: (who: string) => `Don’t call ${who}`,
  you: "You",
  /** Somebody answered before: "Neha decided first: don’t call." */
  first: (who: string, answer: "call" | "dont_call") =>
    `${who} decided first: ${answer === "call" ? "call" : "don’t call"}.`,
  /** Nothing was left to decide. */
  ended: {
    proved: "They’ve proved the number, so the call goes.",
    stopped: "They’ve asked us to stop, so nobody calls.",
    passed: "The time for this call has passed.",
    /** Also of a task open so long that how it was decided is not told any more. */
    let_go: "There’s nothing left to decide here.",
  },
  rows: {
    number: "Number",
    from: "Came from",
    left: "Left it",
    pincode: "Pincode",
    hairLoss: "Hair loss",
    flow: "Flow",
  },
  notProved: (mobile: string) => `${mobile}, not\u00a0proved`,
  left: (day: string, at: string, where: keyof typeof WHERE) => `${day}, ${clockOf(at)}, ${WHERE[where]}`,
  says: "What the call would say",
  errors: { not_permitted: NOT_PERMITTED, offline: OFFLINE, unconfirmed: UNCONFIRMED, unknown: FAILED },
} as const;

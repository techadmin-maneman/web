// Erasing a person from their page: what it deletes, what is checked first, and how it went.

import { changed, FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";
import { keptWhole } from "@maneman/web-kit/kept-whole";

/**
 * Our words, all of them: no board draws erasing a client from their page. It is for a request made outside the
 * app, on WhatsApp or the phone; one made in the app is decided in Deletion requests, which tells the client.
 */
export const erasure = {
  title: "Erase client",
  open: "Erase",
  openLabel: (name: string) => keptWhole(`Erase ${name}`),
  confirmLabel: (name: string) => keptWhole(`Erasing ${name}`),
  warning: "This erases them now. It can’t be undone.",
  /** The runbook's first step, "Check the request comes from the number's owner". */
  checked: "I’ve confirmed this with them, on their own number.",
  /** Erasure blanks the number, after which nobody can find the chat on the phone: ops tell them, then delete it. */
  chatDeleted: "I’ve told them, and deleted their chat on the WhatsApp phone.",
  confirm: (name: string) => keptWhole(`Erase ${name}`),
  erasing: "Erasing…",
  /** Why nothing was erased, and what ops may do about it. */
  owed: {
    visit_booked: "They have a visit booked. Cancel it on Visits, which refunds them, then erase.",
    payment_held: "A refund is still owed. Erase once Payments shows it refunded.",
    payment_owed: "A payment link is still unpaid.",
  },
  /** To erase today all the same, when what is owed cannot be settled first. */
  settle: {
    visit_booked: "Cancel it and refund them in full.",
    payment_held: "I’ll make sure it’s refunded today.",
    payment_owed: "Cancel the link and write off what’s owed.",
  },
  anyway: "Erase anyway",
  done: {
    title: "Client erased",
    body: "Done. Zoho is finished from Tasks.",
    back: "Find a client",
  },
  /** The page of a client erased since, which keeps only their visits and money. */
  record: {
    title: "Erased client",
    /** Whose visit the panels that cancel or close one name. */
    whose: "the erased client",
    on: (date: string) => keptWhole(`Erased on ${date}.`),
  },
  errors: {
    not_permitted: NOT_PERMITTED,
    not_found: changed("Already erased."),
    offline: OFFLINE,
    unconfirmed: UNCONFIRMED,
    unknown: FAILED,
  },
};

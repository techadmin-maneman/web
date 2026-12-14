// "Edit client" on a client's page: their name, a second number taken off, and another record of theirs merged into one
// (docs/decisions/0397-merging-two-clients.md).

import { quantity } from "@maneman/web-kit/figures";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { changed, FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";

/** "3 visits", "1 message", "No visits" first in a line. */
const counted = (count: number, one: string, none: string): string =>
  count === 0 ? none : `${quantity(count)} ${count === 1 ? one : `${one}s`}`;

export const clientEdit = {
  open: "Edit client",
  name: {
    label: "Name",
    save: "Save",
    saving: "Saving…",
    saved: "Name saved.",
    errors: {
      name: "Type their name, in letters only.",
      city: "Pick a city.",
      invalid_request: "Type their name, in letters only.",
      not_found: changed("Not found."),
      not_permitted: NOT_PERMITTED,
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  city: { saved: "City saved." },
  second: {
    label: "Second number",
    removed: "Second number removed.",
    removing: {
      open: "Remove",
      label: (number: string) => keptWhole(`Remove ${number}`),
      warning: (number: string) => keptWhole(`Remove ${number}? New messages from it start a\u00a0new\u00a0lead.`),
      confirm: "Remove",
      sending: "Removing…",
    },
    errors: {
      not_found: changed("Not found."),
      not_permitted: NOT_PERMITTED,
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  merge: {
    open: "Merge with another client",
    when: "When one person has two records",
    /** The drawer their other record is found in. */
    with: (name: string) => keptWhole(`Merge ${name} with`),
    find: "Name or number",
    found: "Clients found",
    finding: "Looking…",
    sameAddress: "Same\u00a0address",
    title: "Merge clients",
    keep: "Keep",
    /** Beneath a record's since: what it holds, its messages where nothing was paid. */
    holds: (visits: number, messages: number, paid: string | null) => {
      const seen = counted(visits, "visit", "No visits");
      return keptWhole(
        paid === null ? `${seen}, ${counted(messages, "message", "no messages")}` : `${seen}, ${paid} paid`,
      );
    },
    after: "After merging",
    rows: {
      name: "Name",
      signsIn: "Signs in with",
      second: "Second number",
      address: "Address",
      visits: "Visits",
      paid: "Paid to date",
      messages: "Messages",
      invoices: "Issued invoices",
    },
    /** How many of the two have messages. */
    chats: ["None", "One chat", "Both chats"],
    unchanged: "Unchanged",
    forGood: "This can’t be undone.",
    /** Ticked before Merge is offered; a record may have no number to call. */
    spoke: (onBoth: boolean) => (onBoth ? "I spoke to the client on both numbers" : "I spoke to the client"),
    send: "Merge",
    sending: "Merging…",
    done: "Clients merged.",
    errors: {
      /** Either was erased, or merged into another, meanwhile. */
      not_found: changed("One of the two records has changed."),
      visit_booked: "Both have visits booked, in different cities. Cancel\u00a0one\u00a0first.",
      /** A visit of one's would go to the other's address, in another city, having none of its own. */
      address_required: "One has a visit in another city and no address for it. Add\u00a0it\u00a0first.",
      unavailable: "Clients can’t be merged right now. Try\u00a0again\u00a0later.",
      not_permitted: NOT_PERMITTED,
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
} as const;

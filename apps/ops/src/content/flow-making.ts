// What is said as a flow is added, copied, renamed or deleted (docs/decisions/0436-flows-as-data.md).

import { keptWhole } from "@maneman/web-kit/kept-whole";
import { NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";
import { drawers } from "./flow-drawers.ts";

const errors = {
  name: "Give it a name.",
  starts: "Choose what starts it.",
  name_taken: "A flow has that name.",
  not_changeable: "This flow can’t be copied.",
  not_found: "That flow has been deleted.",
  not_permitted: NOT_PERMITTED,
  offline: OFFLINE,
  unconfirmed: UNCONFIRMED,
  unknown: "That didn’t save. Try again.",
};

export const making = {
  errors,
  add: "Add flow",
  added: "Flow added.",
  copied: "Flow copied.",
  name: drawers.name,
  from: "Start from",
  empty: "An empty flow",
  starts: drawers.titles.start,
  onlyFor: drawers.onlyFor,
  copy: "Copy flow",
  copyName: (name: string) => `${name} (copy)`,
  rename: "Rename flow",
  renamed: "Flow renamed.",
  renameErrors: {
    ...errors,
    not_changeable: "This flow can’t be renamed.",
    superseded: "Someone renamed this flow first.",
  },
  remove: {
    button: "Delete flow",
    asks: (name: string) => `Delete “${name}”?`,
    body: "It was never published, so nobody is in it.",
    keep: "Keep it",
    done: "Flow deleted.",
  },
};

/** The first publish: what the flow is, in place of what changed. */
export const firstPublish = {
  flow: "The flow",
  reaches: "Reaches them by",
  startsFor: "Starts for",
  fromNow: "What happens from now on",
  done: "Published.",
};

/** The other flows that start from the same thing, and whether each stays on (src/flows/SharedStarts.tsx). */
export const sharing = {
  also: (event: string, flows: number) => `Also ${flows === 1 ? "starts" : "start"} when ${event}`,
  choices: { on: "Keep it on", off: "Switch it off" },
  choose: "Choose whether it stays on.",
  /** Said with the publish that switched them off. */
  nowOff: (names: readonly string[]) =>
    `${new Intl.ListFormat("en-GB").format(names)} ${names.length === 1 ? "is" : "are"} off.`,
  staysOn: "Stays on",
  finish: (clients: number) =>
    clients === 1 ? "The client in it now finishes it." : `The ${String(clients)} clients in it now finish it.`,
};

/** What starts a flow, as it is chosen: the box that finds it and its list (src/flows/FindStart.tsx). */
export const startWords = {
  find: "Find what starts it",
  none: "Nothing matches.",
  groups: {
    people: "New people",
    booking: "Booking a visit",
    day: "On the day",
    after: "After a visit",
    coming: "Coming up",
    money: "Money",
    clients: "Clients",
  },
  /** Beside a start more than one flow has. */
  flows: (many: number) => `${String(many)} flows`,
  /** Beneath the one chosen, by the names of the flows that start from it for the same people. */
  too: (names: readonly string[]) => {
    const quoted = names.map((name) => `“${name}”`);
    const last = quoted.pop() ?? "";
    return quoted.length === 0 ? `${last} starts then too.` : `${quoted.join(", ")} and ${last} start then too.`;
  },
  cameBy: (link: string) => `Came by ${link}`,
};

/** What a flow's start says in its drawer, and as it is changed (src/flows/StartRows.tsx). */
export const startRows = {
  when: drawers.when,
  orWhen: "Or when",
  add: "Add start",
  often: "How often",
  remove: (start: string) => keptWhole(`Remove: ${start}`),
  onlyFor: drawers.onlyFor,
  and: (who: string) => `And ${who}`,
  andAnother: "And another",
  /** What a box has wrong with it, said before anything is sent. */
  wrong: {
    starts: errors.starts,
    who: "Choose who it’s for.",
    asked: "A step asks about the start you’re changing. Change that step first.",
    visits: "“Only for” is about a visit, and this start isn’t. Change “Only for” first.",
  },
};

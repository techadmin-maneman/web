// What is said as a flow is added, copied, renamed or deleted (docs/decisions/0436-flows-as-data.md).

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

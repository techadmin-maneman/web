// Inventory › Tools (docs/decisions/0378-tools-and-kits.md): only what shows a tool reads it, loaded when it opens.

import { quantity } from "@maneman/web-kit/figures";
import { dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import { changed, FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";

const statuses = {
  spare: "Spare",
  in_use: "In use",
  in_repair: "In repair",
  on_its_way: "On its way",
  not_received: "Not received",
  missing: "Missing",
  lost: "Lost",
  retired: "Retired",
};

export const tools = {
  title: "Tools",
  find: "Find a tool",
  none: "No tools yet.",
  /** Beside the title: "6 tools · Rs. 27,000 at cost". */
  sub: (count: number, cost: string | null) =>
    keptWhole(dotted(`${quantity(count)} ${count === 1 ? "tool" : "tools"}`, cost === null ? null : `${cost} at cost`)),
  columns: {
    tool: "Tool",
    label: "Label",
    pieces: "Pieces",
    where: "Where",
    status: "Status",
    bought: "Bought",
    cost: "Cost",
  },
  /** Where a kind of tool's pieces are, at more than one. */
  places: (count: number) => keptWhole(`${quantity(count)} places`),
  /** How a kind of tool's pieces stand, each count whole on its line: "2 in use · 1 spare". */
  standing: (counts: readonly { readonly status: keyof typeof statuses; readonly count: number }[]) =>
    dotted(
      ...counts.map(({ status, count }) =>
        `${quantity(count)} ${statuses[status].toLowerCase()}`.replaceAll(" ", "\u00a0"),
      ),
    ),
  /** A phone row's line beneath a kind's name: "3 pieces · 2 in use · 1 spare · Rs. 18,000". */
  meta: (count: number, standing: string, cost: string | null) =>
    keptWhole(dotted(`${quantity(count)} ${count === 1 ? "piece" : "pieces"}`, standing, cost)),
  /** Those no longer ours to use, folded beneath the rest. */
  gone: "Lost and retired",
  /** A row's name, read as what pressing it does. */
  open: (name: string, label: string) => keptWhole(`Open ${name}, ${label}`),
  statuses,
  add: {
    title: "Add tools",
    tool: "Tool",
    quantity: "Quantity",
    cost: "Cost each, Rs.",
    bought: "Bought on",
    add: "Add",
    added: (count: number) => (count === 1 ? "Tool added." : "Tools added."),
    /** Before any tool is on the list of items. */
    noItems: "Add a tool in Items first.",
  },
  /** "2 Dec 2026, Kesh Supplies, PO-0009". */
  bought: (day: string, from: { readonly supplier: string; readonly order: string } | null) =>
    keptWhole(from === null ? day : `${day}, ${from.supplier}, ${from.order}`),
  /** Asked of one put in repair. */
  repair: "What’s wrong",
  move: {
    open: "Move",
    to: "Move to",
    confirm: "Move",
    asked: (tool: string) => keptWhole(`Move ${tool}?`),
    moved: "Tool moved.",
    sent: "Tool sent.",
  },
  lost: {
    open: "Mark lost",
    note: "What happened",
    confirm: "Mark lost",
    asked: (tool: string) => keptWhole(`Mark ${tool} lost?`),
    done: "Marked lost.",
  },
  retire: {
    open: "Retire",
    note: "Why",
    confirm: "Retire",
    asked: (tool: string) => keptWhole(`Retire ${tool}?`),
    done: "Retired.",
  },
  found: { open: "Mark found", done: "Found." },
  /** A tool's history, a line each: what happened, and where or why beneath it. */
  history: {
    failed: "Couldn’t load its history.",
    at: (...parts: readonly string[]) => keptWhole(parts.join(", ")),
    added: "Received",
    moved: "Moved",
    issued: "Issued",
    sent: "Sent",
    receivedBy: (firstName: string) => keptWhole(`Received by ${firstName}`),
    not_received: "Not received",
    lost: "Lost",
    found: "Found",
    retired: "Retired",
    in_repair: "In repair",
    repaired: "Back from repair",
    checked: "Checked",
    not_found: "Missing",
  },
  /** How many tools were added, or what one cost, refused with the most the API takes. */
  countUpTo: (most: number) => keptWhole(`A whole number from 1 to ${quantity(most)}.`),
  costUpTo: (most: string) => keptWhole(`Enter up to ${most}.`),
  errors: {
    consumable_code: "Choose a tool.",
    bought_on: "Today or earlier.",
    to: "Choose another place.",
    note: "Say what happened.",
    wrong: "Say what’s wrong.",
    not_found: changed("That tool is not in your cities."),
    not_changeable: changed("That tool has moved since."),
    not_permitted: NOT_PERMITTED,
    offline: OFFLINE,
    unconfirmed: UNCONFIRMED,
    unknown: FAILED,
  },
};

// Kit templates, and what technicians are sent (docs/decisions/0378-tools-and-kits.md): Inventory › Kit templates, a
// technician's Kit tab and an item request's task, each loaded when it opens.

import { pluralOf, quantity } from "@maneman/web-kit/figures";
import { dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import { changed, FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";

/** What a template holds: "3 tools · 4 SKUs". */
const inKit = (tools: number, skus: number) =>
  dotted(
    keptWhole(`${quantity(tools)} ${tools === 1 ? "tool" : "tools"}`),
    keptWhole(`${quantity(skus)} ${skus === 1 ? "SKU" : "SKUs"}`),
  );

const kitCount = (count: number) => keptWhole(`${quantity(count)} ${count === 1 ? "kit" : "kits"}`);

/** "Imran Qureshi, Sandeep Yadav and Vikram Singh". */
const listed = (names: readonly string[]) => new Intl.ListFormat("en-IN", { type: "conjunction" }).format(names);

const refusals = {
  not_permitted: NOT_PERMITTED,
  offline: OFFLINE,
  unconfirmed: UNCONFIRMED,
  unknown: FAILED,
};

export const kits = {
  templates: {
    title: "Kit templates",
    none: "No kit templates yet.",
    columns: {
      template: "Template",
      inKit: "In a kit",
      /** The place a kit is sent from first: "In the warehouse", "At Gurgaon stockroom". */
      at: (place: { readonly kind: string; readonly name: string }) =>
        place.kind === "warehouse" ? "In the warehouse" : keptWhole(`At ${place.name}`),
      cost: "Cost",
      technicians: "Technicians",
      actions: "Actions",
    },
    /** Beside the title, while technicians have no kit. */
    toIssue: (count: number) => `${kitCount(count)} to issue`,
    inKit,
    /** How many kits a place holds enough for. */
    kits: kitCount,
    /** Beneath that, where it is fewer than wait for one. */
    runsOutFirst: (item: string) => `${keptWhole(item)} runs out first`,
    /** The same on a phone, in the line beneath the name. */
    enoughFor: (count: number) => keptWhole(`enough for ${kitCount(count)}`),
    /** On a phone, what the place holds of a line: "14 bottles in the warehouse". */
    heldThere: (amount: string, place: { readonly kind: string; readonly name: string }) =>
      keptWhole(`${amount} ${place.kind === "warehouse" ? "in the warehouse" : `at ${place.name}`}`),
    /** Whose kit it filled: up to two by name, then how many more. */
    technicians: (names: readonly string[]) => {
      const shown = names.slice(0, 2).map((name) => name.replaceAll(" ", "\u00a0"));
      return shown.join(", ") + (names.length > 2 ? keptWhole(` and ${String(names.length - 2)} more`) : "");
    },
    change: (name: string) => keptWhole(`Change ${name}`),
    issue: (name: string) => keptWhole(`Issue ${name}`),
    copy: (name: string) => keptWhole(`Copy ${name}`),
    add: "Add a template",
    name: "Name",
    tools: "Tools",
    consumables: "Consumables",
    /** A consumable's box, by what it counts: "Bonding glue, bottles". */
    box: (name: string, sku: string) => keptWhole(`${name}, ${pluralOf(sku)}`),
    save: "Save",
    added: "Template added.",
    saved: "Saved.",
    deleted: "Deleted.",
    /** Before any tool or consumable is on the list of items. */
    noItems: "Add items first.",
    upTo: (most: number) => keptWhole(`A whole number up to ${quantity(most)}.`),
    /** What Save waits for. */
    waits: { name: "Name the template" },
    errors: {
      name: "Another template has that name.",
      not_found: changed("That template is gone."),
      ...refusals,
    },
  },
  issue: {
    title: "Issue a kit",
    to: (name: string) => keptWhole(`Issue a kit to ${name}`),
    template: "Template",
    from: "From",
    people: "To",
    /** Before any template is made. */
    noTemplates: "Add a kit template first.",
    /** Every active technician has a kit. */
    noJoiners: "Every technician has a kit.",
    /** The question: to the one technician by name, to several by how many. */
    asked: (names: readonly string[]) =>
      keptWhole(`Send this kit to ${names.length === 1 ? names[0] : `${quantity(names.length)} technicians`}?`),
    issued: (count: number) => (count === 1 ? "Kit sent." : "Kits sent."),
    /** One of several refused: whose kits went before it, and whose did not. */
    partly: (sent: readonly string[], unsent: readonly string[]) => {
      const went = `${sent.length === 1 ? "Kit" : "Kits"} sent to ${listed(sent)}`;
      return unsent.length === 0 ? `${went}.` : `${went}, not to ${listed(unsent)}.`;
    },
    /** What Send waits for. */
    waits: { technician: "Choose a technician" },
  },
  send: {
    open: "Send items",
    title: (name: string) => keptWhole(`Send items to ${name}`),
    from: "From",
    item: "Item",
    /** The quantity's box, by what it counts; a tool is counted in itself. */
    quantity: (sku: string | null) => (sku === null ? "Quantity" : keptWhole(`Quantity (${pluralOf(sku)})`)),
    remove: "Remove",
    removeLine: (name: string) => keptWhole(`Remove ${name}`),
    addLine: "Add an item",
    /** Beneath a line's box: why it is there. */
    requested: (count: number) => keptWhole(`Requested ${quantity(count)}.`),
    holds: (amount: string) => keptWhole(`Holds ${amount}.`),
    notReceived: (count: number, tool: boolean) =>
      tool && count === 1 ? "Not received." : keptWhole(`${quantity(count)} not received.`),
    toSend: (count: number) => keptWhole(`${quantity(count)} ${count === 1 ? "item" : "items"} to send`),
    send: "Send",
    asked: (count: number) => keptWhole(`Send ${quantity(count)} ${count === 1 ? "item" : "items"}?`),
    /** Asked where a sending before it, whose answer never came, was sent: on that day, null for today. */
    askedMore: (count: number) => keptWhole(`Send ${quantity(count)} more ${count === 1 ? "item" : "items"}?`),
    already: (day: string | null) =>
      day === null ? "Items already sent today." : keptWhole(`Items already sent on ${day}.`),
    sent: "Items sent.",
    /** What Send waits for. */
    waits: { item: "Add an item", quantity: "Enter a quantity" },
  },
  /** What the place sent from holds of an item: "14 in the warehouse", "3 at Gurgaon hub". */
  held: (count: number, at: { readonly kind: string; readonly name: string }, short: boolean) => {
    const where = at.kind === "warehouse" ? "in the warehouse" : `at ${at.name}`;
    if (count === 0) return keptWhole(`None ${where}`);
    return keptWhole(`${short ? "Only " : ""}${quantity(count)} ${where}`);
  },
  /** No place of the caller's to send from. */
  noPlaces: "No warehouse or hub in your cities.",
  sendErrors: {
    from: "Choose where to send it from.",
    lines: changed("That place no longer holds enough."),
    not_found: changed("That technician is not in your cities."),
    not_changeable: changed("Already sent or settled."),
    ...refusals,
  },
  /** A technician's Kit tab. */
  tab: {
    requested: "Requested",
    notReceived: "Not received",
    stock: "Stock",
    tools: "Tools",
    columns: {
      item: "Item",
      quantity: "Quantity",
      left: "Left in kit",
      why: "Why",
      requested: "Requested",
      sentIn: "Sent in",
      sent: "Sent",
      actions: "Actions",
      warehouse: "In the warehouse",
    },
    toolColumns: { tool: "Tool", label: "Label", status: "Status", received: "Received", cost: "Cost" },
    /** On a phone, beneath what they asked for. */
    whyWhen: (why: string | null, when: string) => dotted(why, keptWhole(when)),
    today: "Today",
    when: (day: string, clock: string) => keptWhole(`${day}, ${clock}`),
    /** On a phone, under an item asked for: "40 ml left". */
    left: (amount: string) => keptWhole(`${amount} left`),
    inWarehouse: (amount: string) => keptWhole(`${amount} in the warehouse`),
    /** What it was sent in: a kit filled from no template still kept, or by itself. */
    kit: "Kit",
    items: "Items",
    /** On a phone, under an item not received: "Starter kit · Sat 5 Dec". */
    sentMeta: (sentIn: string, day: string) => dotted(sentIn, keptWhole(day)),
    /** A tool by its label: "Hair dryer, T-0004". */
    labelled: (name: string, label: string) => keptWhole(`${name}, ${label}`),
    send: "Send",
    back: (what: string, to: { readonly kind: string; readonly name: string }) =>
      keptWhole(`${what}: back ${to.kind === "warehouse" ? "in the warehouse" : `at ${to.name}`}`),
    lost: (what: string) => keptWhole(`${what}: lost`),
    backSaid: "Back in stock.",
    lostSaid: "Marked lost.",
    settleErrors: {
      not_found: changed("Settled already."),
      ...refusals,
    },
  },
  decline: {
    open: "Decline",
    title: "Decline the request",
    reason: "Reason",
    confirm: "Decline",
    declined: "Declined.",
    errors: {
      reason: "Say why, in up to 200 characters.",
      not_found: changed("Settled already."),
      not_changeable: changed("Settled already."),
      ...refusals,
    },
  },
};

// Stock's first tab, "To send" (docs/decisions/0451-what-to-send-or-order.md): the words of its rows, cards and states.

import { amountOf, quantity, skusOf, type Sku } from "@maneman/web-kit/figures";
import { codeWhole, dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import { plainDay } from "@maneman/web-kit/plain-date";

const several = (count: number, one: string): string => amountOf(count, one);
/** Whole SKUs as SKUs, "2 bottles"; a part of one in its unit, "250 ml". */
const amount = (units: number, item: Sku): string =>
  units > 0 && units % item.sku_size === 0 ? skusOf(units / item.sku_size, item) : amountOf(units, item.unit);

export const stockToSend = {
  title: keptWhole("To send and order"),
  narrow: "Narrow what to send and order",
  columns: {
    item: "Item",
    from: "From",
    to: "To",
    amount: "Amount",
    needed: "Needed by",
    way: "On its way",
    action: "Action",
  },
  city: "City",
  kinds: { transfer: "Transfer", order: "Order", way: "On its way" },
  /** "13 to transfer · 3 to order · 1 with no supplier · 3 on their way", what there is none of left out. */
  counts: (of: { transfer: number; order: number; unlisted: number; way: number }): string =>
    dotted(
      ...[
        of.transfer > 0 && `${quantity(of.transfer)} to transfer`,
        of.order > 0 && `${quantity(of.order)} to order`,
        of.unlisted > 0 && `${quantity(of.unlisted)} with no supplier`,
        of.way > 0 && `${quantity(of.way)} on ${of.way === 1 ? "its" : "their"} way`,
      ].filter((words) => words !== false),
    ),
  amount,
  /** A card's title: "Transfer 1 bottle". */
  asked: (kind: "transfer" | "order", units: string): string =>
    keptWhole(`${kind === "order" ? "Order" : "Transfer"} ${units}`),
  /** "2 bottles there, 1 left": what the place it leaves holds at its turn, and after it. */
  there: (there: number, sent: number, item: Sku): string => {
    const each = there % item.sku_size === 0 ? item.sku_size : 1;
    return keptWhole(`${amount(there, item)} there, ${quantity((there - sent) / each)} left`);
  },
  /** "Has 10 of 90 ml needed"; a city's by its name, "Gurgaon has 230 of 520 ml needed". */
  has: (need: { has: number; uses: number }, city: string | null, item: Sku): string =>
    keptWhole(
      `${city === null ? "Has" : `${city} has`} ${quantity(need.has)} of ${amountOf(need.uses, item.unit)}\u00a0needed`,
    ),
  unlisted: "No supplier lists it",
  /** From, of an order delivered out of their cities, whose supplier they are not told. */
  keptBack: { to_order: "To order", on_order: "On order" },
  nobody: "Nobody chosen",
  takes: (days: number): string => keptWhole(`takes ${several(days, "day")}`),
  today: "Today",
  tomorrow: "Tomorrow",
  sentToday: "Sent today",
  sentOn: (day: string): string => keptWhole(`Sent ${plainDay(day)}`),
  sentAgo: (days: number): string => keptWhole(`Sent ${several(days, "day")} ago`),
  draft: "Draft order",
  approved: "Approved",
  ordered: "Ordered",
  due: (day: string): string => keptWhole(`Due ${plainDay(day)}`),
  late: (days: number): string => keptWhole(`${several(days, "day")} late`),
  places: (count: number): string => several(count, "place"),
  onWayOf: (way: number, all: number): string => `${quantity(way)} of ${quantity(all)}`,
  /** "First fit on Wed 29 Sep, Delhi", before why no hair patch is known for it. */
  fit: (kind: string, day: string, city: string | null): string =>
    keptWhole(`${kind} on ${plainDay(day)}${city === null ? "" : `, ${city}`}`),
  transferLabel: (what: string, to: string): string => keptWhole(`Transfer ${what} to ${to}`),
  orderLabel: (what: string, supplier: string): string => keptWhole(`Order ${what} from ${supplier}`),
  /** Over the table with rows chosen: "Transfer 3, order 1". */
  chosen: (of: { transfer: number; order: number }): string => {
    const order = `order ${quantity(of.order)}`;
    if (of.transfer === 0) return keptWhole(`O${order.slice(1)}`);
    return keptWhole(`Transfer ${quantity(of.transfer)}${of.order === 0 ? "" : `, ${order}`}`);
  },
  /** The drawer a transfer, an order or both open in. */
  drawer: {
    titles: { transfer: "Transfer", order: "New purchase order", both: "Transfer and order" },
    send: { transfer: "Transfer", order: "Draft order", both: "Transfer and draft orders" },
    /** What several are asked by: "Transfer and draft orders for 3 items". */
    several: {
      transfer: (items: number): string => keptWhole(`Transfer ${several(items, "item")}`),
      order: (items: number): string => keptWhole(`Draft an order for ${several(items, "item")}`),
      both: (items: number): string => keptWhole(`Transfer and draft orders for ${several(items, "item")}`),
    },
    ends: (from: string, to: string): string => keptWhole(`${from} to ${to}`),
    /** "National warehouse, has 18 bottles" */
    source: (place: string, held: string): string => `${place}, has ${held}`,
    /** "Delhi stockroom has 500 ml", in its unit: where it goes, when a level asks for it and not a visit. */
    holds: (place: string, held: number, item: Sku): string => keptWhole(`${place} has ${amountOf(held, item.unit)}`),
    /** The box's name, read out: "Bonding glue, bottles". */
    howMany: (item: string, sku: string): string => `${item}, ${sku}`,
    forPlace: (place: string): string => keptWhole(`For ${place}`),
    tooLate: (lead: number, day: string): string => keptWhole(`Takes ${several(lead, "day")}, needed ${plainDay(day)}`),
    choose: "Choose a place",
    /** "Transfer sent."; "2 transfers sent, 1 order drafted." */
    done: ({ transfer, order }: { transfer: number; order: number }): string => {
      if (transfer + order === 1) return transfer === 1 ? "Transfer sent." : "Order drafted.";
      const said = [
        transfer > 0 && `${several(transfer, "transfer")} sent`,
        order > 0 && `${several(order, "order")} drafted`,
      ];
      return `${said.filter((words) => words !== false).join(", ")}.`;
    },
  },
  /** Why one was refused: "Asha Menon sent this on Tue 21 Sep, 11:30 am." */
  sentBefore: (kind: "transfer" | "order", who: string, day: string, time: string): string =>
    keptWhole(`${who} ${kind === "order" ? "ordered" : "sent"} this on ${plainDay(day)}, ${time}.`),
  already_sent: "Somebody else has met this need already.",
  /** "MM-ACT-0000031-K has gone. Now MM-ACT-0000034-R.": the pieces picked, and those picked in their place. */
  pieceGone: (gone: readonly string[], next: readonly string[]): string =>
    [
      `${listed(gone)} ${gone.length === 1 ? "has" : "have"} gone.`,
      ...(next.length === 0 ? [] : [`Now ${listed(next)}.`]),
    ]
      .map(keptWhole)
      .join(" "),
  /** "Gurgaon stockroom has run out. Now from National warehouse." */
  ranOut: (from: string, next: string | null): string =>
    [`${from} has run out.`, ...(next === null ? [] : [`Now from ${next}.`])].map(keptWhole).join(" "),
  unpriced: "No price from this supplier yet. Set it in Suppliers first.",
  openOrder: "Open order",
  suppliers: "Suppliers",
  unmatched: { no_profile: "No hair profile", no_code: "No hair patch made to their profile" },
  failed: "Couldn’t load what to send.",
  none: (days: number): string => keptWhole(`Nothing to send or order for the next ${weeks(days)}.`),
  enough: (items: number, days: number): string =>
    keptWhole(`${several(items, "item")} ${items === 1 ? "has" : "have"} enough for the next ${weeks(days)}`),
};

const listed = (labels: readonly string[]): string => new Intl.ListFormat("en-IN").format(labels.map(codeWhole));

/** 28 → "4 weeks"; 10 → "10 days". */
function weeks(days: number): string {
  return days % 7 === 0 ? several(days / 7, "week") : several(days, "day");
}

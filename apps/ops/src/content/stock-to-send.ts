// Stock's first tab, "To send" (docs/decisions/0451-what-to-send-or-order.md): the words of its rows, cards and states.

import { shortDate } from "@maneman/web-kit/dates";
import { amountOf, quantity, skusOf, type Sku } from "@maneman/web-kit/figures";
import { dotted, keptWhole } from "@maneman/web-kit/kept-whole";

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
  nobody: "Nobody chosen",
  takes: (days: number): string => keptWhole(`takes ${several(days, "day")}`),
  today: "Today",
  tomorrow: "Tomorrow",
  sentToday: "Sent today",
  sentOn: (day: string): string => keptWhole(`Sent ${shortDate(day)}`),
  sentAgo: (days: number): string => keptWhole(`Sent ${several(days, "day")} ago`),
  draft: "Draft order",
  approved: "Approved",
  ordered: "Ordered",
  due: (day: string): string => keptWhole(`Due ${shortDate(day)}`),
  late: (days: number): string => keptWhole(`${several(days, "day")} late`),
  places: (count: number): string => several(count, "place"),
  onWayOf: (way: number, all: number): string => `${quantity(way)} of ${quantity(all)}`,
  /** "First fit on Wed 29 Sep, Delhi", before why no hair patch is known for it. */
  fit: (kind: string, day: string, city: string | null): string =>
    keptWhole(`${kind} on ${shortDate(day)}${city === null ? "" : `, ${city}`}`),
  openOrder: "Open order",
  suppliers: "Suppliers",
  unmatched: { no_profile: "No hair profile to match", no_code: "No hair patch made to their profile" },
  none: (days: number): string => keptWhole(`Nothing to send or order for the next ${weeks(days)}.`),
  enough: (items: number, days: number): string =>
    keptWhole(`${several(items, "item")} ${items === 1 ? "has" : "have"} enough for the next ${weeks(days)}`),
};

/** 28 → "4 weeks"; 10 → "10 days". */
function weeks(days: number): string {
  return days % 7 === 0 ? several(days / 7, "week") : several(days, "day");
}

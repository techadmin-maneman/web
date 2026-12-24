// What Stock's "To send" list says of its transfers and orders (docs/decisions/0451-what-to-send-or-order.md): which
// still wait, which are late, how many there are of each, and the items they are listed by, the soonest needed first.

import type { StockToSend } from "../api.ts";

export type Move = StockToSend["moves"][number];

const DAY_MS = 86_400_000;
/** From one day to another, in days: negative where it has passed. */
export const daysTo = (day: string, today: string): number => (Date.parse(day) - Date.parse(today)) / DAY_MS;

/** Still to be sent or ordered: on its way as neither. */
export const waits = (move: Move): boolean =>
  move.sent === null && move.order === null && move.kept_back !== "on_order";
/** An order for an item no supplier lists, not one whose supplier is kept back. */
export const isUnlisted = (move: Move): boolean =>
  waits(move) && move.kind === "order" && move.supplier === null && move.kept_back === null;
/** One that can be sent or ordered from its row: an item no supplier lists, or an order out of reach, cannot. */
export const canDo = (move: Move): boolean => waits(move) && !isUnlisted(move) && move.kept_back === null;

export function countsOf(moves: readonly Move[]) {
  const many = (of: (move: Move) => boolean) => moves.filter(of).length;
  return {
    transfer: many((move) => waits(move) && move.kind === "transfer"),
    order: many((move) => waits(move) && move.kind === "order" && !isUnlisted(move)),
    unlisted: many(isUnlisted),
    way: many((move) => !waits(move)),
  };
}

/** Whether an order is with its supplier: one not sent yet is neither due nor late. */
export const isPlaced = ({ state }: NonNullable<Move["order"]>): boolean =>
  state === "sent" || state === "part_received";

/** An order with its supplier, due before today; a transfer sent before today, whose day has come. `sentOn` is the India day it was sent. */
export function isLate(move: Move, sentOn: string | null, today: string): boolean {
  const { order } = move;
  if (order !== null) return isPlaced(order) && order.expected_on !== null && order.expected_on < today;
  return sentOn !== null && sentOn < today && move.needed_on !== null && move.needed_on <= today;
}

/** An order whose supplier takes longer than there is. */
export const comesTooLate = (move: Move, today: string): boolean =>
  move.lead_days !== null && move.needed_on !== null && move.lead_days > daysTo(move.needed_on, today);

/** After any day, so that what nobody is short of comes last. */
const LAST = "9";
const byDay = (a: Move, b: Move) => (a.needed_on ?? LAST).localeCompare(b.needed_on ?? LAST);

export interface ItemMoves {
  readonly code: string;
  readonly moves: readonly Move[];
  /** The first day any of them is needed; null where all are on their way to nobody short. */
  readonly first: string | null;
}

/** The moves by item, each item's in the order needed, the item needed soonest first. */
export function byItem(moves: readonly Move[]): ItemMoves[] {
  return [...Map.groupBy(moves, (move) => move.consumable_code)]
    .map(([code, own]) => {
      const sorted = [...own].sort(byDay);
      return { code, moves: sorted, first: sorted[0]?.needed_on ?? null };
    })
    .sort((a, b) => (a.first ?? LAST).localeCompare(b.first ?? LAST));
}

/** The items open at first: those needed within so many days. */
export const openFirst = (items: readonly ItemMoves[], today: string, days: number): string[] =>
  items.filter(({ first }) => first !== null && daysTo(first, today) <= days).map(({ code }) => code);

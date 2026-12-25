// What On hand's rows say (./OnHand.tsx), the same in its table at a desk and in a phone's list (./OnHandList.tsx).

import type { useOpened } from "@maneman/ui/ExpandRows";
import type { TableView } from "@maneman/ui/useTableView";
import { listDate } from "@maneman/web-kit/dates";
import { sumOf } from "@maneman/web-kit/figures";
import { dotsKept, keptWhole } from "@maneman/web-kit/kept-whole";
import { roundRupees } from "@maneman/web-kit/money";
import type { Stock } from "../api.ts";
import { stock as copy } from "../content/stock.ts";
import { statesOf, valueOf, type Group, type Kept, type StockView } from "./kept-stock.ts";
import { placeName } from "./StockForm.tsx";
import type { Act } from "./to-send-parts.tsx";
import type { Costs } from "./useCosts.ts";

export const standing = ({ kept }: Group): string =>
  copy.standing(statesOf(kept).map(({ state, count }) => ({ word: state.word, count })));

export const soonest = ({ kept }: Group): string | null =>
  kept.flatMap(({ expires }) => expires ?? []).reduce<string | null>((a, b) => (a === null || b < a ? b : a), null);

export const lastCounted = ({ kept }: Group): string | null =>
  kept.flatMap(({ countedAt }) => countedAt ?? []).reduce<string | null>((a, b) => (a === null || b > a ? b : a), null);

/** What each view says of its rows. */
export interface View {
  readonly by: StockView;
  readonly stock: Stock;
  readonly costs: Costs;
  /** What a place's button does about an item; null for those who may neither send nor order, who have no column. */
  readonly actsOf: ((kept: Kept) => readonly Act[]) | null;
}

export const heldIn = ({ by }: View, { item, kept }: Group): string =>
  by === "item"
    ? copy.held(
        sumOf(kept, (each) => each.quantity),
        item,
      )
    : copy.items(kept.filter(({ quantity }) => quantity > 0).length);

/** What is on its way to the row's places, or how many items are on their way to the place; null for nothing. */
export function comingIn({ by }: View, { item, kept }: Group): string | null {
  const coming = kept.filter(({ onItsWay }) => onItsWay > 0);
  if (coming.length === 0) return null;
  if (by === "place") return copy.items(coming.length);
  return copy.coming(
    copy.held(
      sumOf(coming, (each) => each.onItsWay),
      item,
    ),
  );
}

export const comingAt = ({ item, onItsWay }: Kept): string | null =>
  onItsWay > 0 ? copy.coming(copy.held(onItsWay, item)) : null;

/** A row beneath: the place of an item, or the item at a place. */
export const nameOf = ({ by, stock }: View, { item, place }: Kept): string =>
  keptWhole(by === "item" ? placeName(stock, place.id) : dotsKept(item.name));

export const groupName = ({ by, stock }: View, { item, place }: Group): string =>
  keptWhole(by === "item" ? dotsKept(item.name) : placeName(stock, place.id));

/** At cost, in a line of a row's detail; null where there is none to say. */
export const valueLine = ({ costs }: View, kept: readonly Kept[]): string | null =>
  costs !== null && typeof costs === "object" ? roundRupees(valueOf(kept, costs.at)) : null;

/** The day the soonest lot expires, or expired, in a line of a row's detail. */
export function expiryLine(stock: Stock, on: string | null): string | null {
  if (on === null) return null;
  return copy.phone[on < stock.today ? "expired" : "expires"](listDate(on, Number(stock.today.slice(0, 4))));
}

export interface Drawn {
  readonly view: View;
  readonly table: TableView<Group>;
  readonly opened: ReturnType<typeof useOpened>;
}

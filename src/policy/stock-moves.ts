// What the list of what to send or order (./stock-to-send.ts) is told, and what it answers: places, what they hold, what
// is on its way and what the visits booked use; and each transfer or order, with who needs it.

export interface PlaceAt {
  readonly id: string;
  readonly kind: "warehouse" | "hub" | "stockroom" | "kit";
  readonly name: string;
  readonly city: string | null;
  readonly zone: string | null;
  readonly active: boolean;
}

/** What a day's visits use of a stock code, in units. */
export interface Use {
  readonly code: string;
  readonly day: string;
  readonly quantity: number;
  readonly city: string | null;
  /** The technician doing it: allotted, or as drafted. */
  readonly technicianId: string | null;
  readonly allotted: boolean;
}

/** A transfer on its way, or what an open order still brings, to a place. */
export interface Coming {
  readonly kind: "transfer" | "order";
  readonly id: string;
  readonly code: string;
  readonly to: string;
  readonly quantity: number;
  /** What of it anyone may use: the whole, less what is reserved to a client's order. */
  readonly free: number;
  /** What of that expires inside the weeks ahead, and the last day it is good. */
  readonly soon?: readonly { readonly until: string; readonly quantity: number }[];
  /** The place it was sent from, or the supplier it was ordered from. */
  readonly from: string;
}

export interface Terms {
  readonly code: string;
  readonly supplierId: string;
  readonly price: number | null;
  readonly packSize: number;
  readonly minimum: number;
  readonly leadDays: number | null;
}

export interface Standing {
  readonly places: readonly PlaceAt[];
  /** Each city's zone. */
  readonly zones: ReadonlyMap<string, string | null>;
  /** The codes that may be sent or ordered, a retired one left out, with the size of its SKU. */
  readonly sizes: ReadonlyMap<string, number>;
  /** What each place can part with: what it holds, less what is reserved to a client's order. */
  readonly held: readonly {
    readonly code: string;
    readonly place: string;
    readonly quantity: number;
    /** The last day it is good, where that is inside the weeks ahead. */
    readonly until?: string;
  }[];
  /** What the visits under way are using of what each kit holds, not yet taken off it. */
  readonly inUse: readonly { readonly code: string; readonly place: string; readonly quantity: number }[];
  readonly coming: readonly Coming[];
  readonly uses: readonly Use[];
  readonly terms: readonly Terms[];
}

/** Whose stock runs short, and the first day it does without this: a kit's, or a whole city's; what it holds and uses. */
export interface Need {
  readonly of: "place" | "city";
  readonly city: string | null;
  readonly has: number;
  readonly uses: number;
  readonly day: string;
}

/** One transfer or order: suggested, or on its way already. */
export interface StockMove {
  readonly id: string;
  readonly code: string;
  readonly kind: "transfer" | "order";
  /** A transfer's place; null for an order. */
  readonly from: string | null;
  /** An order's supplier; null for a transfer, and where no supplier lists the item. */
  readonly supplierId: string | null;
  /** Null where a city has no stockroom or hub, and its visit no technician. */
  readonly to: string | null;
  readonly amount: number;
  /** What the place it leaves holds when its turn comes; null for an order, and for what is on its way. */
  readonly there: number | null;
  /** The first day anyone runs short without this; null for what is on its way to nobody short. */
  readonly day: string | null;
  /** Everyone it is needed by, the soonest first. */
  readonly needs: readonly Need[];
  readonly leadDays: number | null;
  /** The transfer or the order it is on its way as; null while it still waits. */
  readonly comingId: string | null;
  /** The last day it is needed on, for stock that expires inside the weeks ahead; null for stock that lasts them. */
  readonly goodOn: string | null;
}

/** The row a parcel on its way is listed as, with nobody known to need it yet. */
export const onItsWay = (each: Coming): StockMove => ({
  id: each.id,
  code: each.code,
  kind: each.kind,
  from: each.kind === "transfer" ? each.from : null,
  supplierId: each.kind === "order" ? each.from : null,
  to: each.to,
  amount: each.quantity,
  there: null,
  day: null,
  needs: [],
  leadDays: null,
  comingId: each.id,
  goodOn: null,
});

/** An item's moves in the order they are needed, each with its ID and what its place holds when its turn comes. */
export function inTurn(code: string, moves: readonly StockMove[], held: ReadonlyMap<string, number>): StockMove[] {
  const left = new Map(held);
  const seen = new Map<string, number>();
  return [...moves]
    .sort(
      (a, b) =>
        (a.day ?? "9").localeCompare(b.day ?? "9") ||
        Number(a.kind === "order") - Number(b.kind === "order") ||
        Number(a.comingId === null) - Number(b.comingId === null),
    )
    .map((move): StockMove => {
      if (move.comingId !== null) return move;
      const key = `${code}/${move.from ?? "order"}/${move.to ?? ""}`;
      const nth = seen.get(key) ?? 0;
      seen.set(key, nth + 1);
      const id = nth === 0 ? key : `${key}/${String(nth)}`;
      if (move.from === null) return { ...move, id };
      const there = left.get(move.from) ?? 0;
      left.set(move.from, there - move.amount);
      return { ...move, id, there };
    });
}

/** The first day the uses, in day order, pass what covers them; null while they do not. */
export function firstShort(uses: readonly Use[], cover: number): string | null {
  let used = 0;
  for (const use of uses) {
    used += use.quantity;
    if (used > cover) return use.day;
  }
  return null;
}

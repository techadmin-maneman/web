// What the drawer of "To send" holds (./SendDrawer.tsx; docs/decisions/0451-what-to-send-or-order.md): a line for each
// transfer or order, grouped into parcels; the pieces a hair patch's line sends; the places it could come from; and what
// a refused line asks once the list is read again.

import { indiaClock, indiaDate } from "@maneman/web-kit/dates";
import { errorText, type Failure } from "@maneman/web-kit/refusal";
import type { Stock, StockToSend, StockUnits } from "../api.ts";
import { purchasing } from "../content/purchasing.ts";
import { stock as stockWords } from "../content/stock.ts";
import { stockToSend as copy } from "../content/stock-to-send.ts";
import { staffName } from "../lib/who.ts";
import { holdingOf, skuOf } from "./holdings.ts";
import { canDo, type Move } from "./to-send.ts";

export interface Line {
  readonly key: string;
  readonly move: Move;
  /** How many SKUs, as typed. */
  readonly skus: string;
  /** When the list it is from was read. */
  readonly listedAt: string;
  /** Where it goes was left for the drawer to choose. */
  readonly choosesTo: boolean;
  /** Why it was refused. */
  readonly refused: string | null;
  /** Nothing of it is left to send. */
  readonly over: boolean;
}

const skusOf = (stock: Stock, move: Move): string =>
  String(Math.max(1, Math.ceil(move.amount / skuOf(stock, move.consumable_code).sku_size)));

export const lineOf = (stock: Stock, move: Move, listedAt: string): Line => ({
  key: move.id,
  move,
  skus: skusOf(stock, move),
  listedAt,
  choosesTo: move.to === null,
  refused: null,
  over: false,
});

const sourceOf = (move: Move) => (move.kind === "order" ? move.supplier : move.from)?.id ?? "";

/** The lines by parcel: from one place, or one supplier, to one place. */
export const parcelsOf = (lines: readonly Line[]): readonly (readonly Line[])[] => [
  ...Map.groupBy(lines, ({ move }) => `${move.kind}/${sourceOf(move)}/${move.to?.id ?? ""}`).values(),
];

const WHOLE = /^\d{1,6}$/;
/** What a line sends, in units; none while what is typed is no whole number, or nothing. */
export const unitsOf = (stock: Stock, { move, skus }: Line): number =>
  WHOLE.test(skus.trim()) ? Number(skus) * skuOf(stock, move.consumable_code).sku_size : 0;

export const isReady = (stock: Stock, line: Line): boolean => unitsOf(stock, line) > 0 && line.move.to !== null;

/** The labelled pieces of each place read. */
export type Pieces = ReadonlyMap<string, StockUnits["items"]>;

export const isPatch = (stock: Stock, code: string): boolean =>
  stock.consumables.some((each) => each.code === code && each.hair_system);

const LAST = "9";
/**
 * The labels a hair patch's line sends: the soonest to expire first, none kept for a client's order or for repair. None
 * where the place has fewer with labels than are asked: they then go by number.
 */
export function labelsOf(stock: Stock, line: Line, pieces: Pieces): readonly string[] {
  const { consumable_code: code, from } = line.move;
  const units = pieces.get(from?.id ?? "")?.find((each) => each.consumable_code === code)?.units ?? [];
  const wanted = unitsOf(stock, line);
  const free = units
    .filter((unit) => !unit.kept)
    .sort(
      (a, b) =>
        (a.expires_on ?? LAST).localeCompare(b.expires_on ?? LAST) ||
        a.labelled_at.localeCompare(b.labelled_at) ||
        a.code.localeCompare(b.code),
    );
  return free.length < wanted ? [] : free.slice(0, wanted).map((unit) => unit.code);
}

/** What a place holds of an item but for what is reserved to clients' orders. */
export function freeAt(stock: Stock, code: string, place: string): number {
  const holding = holdingOf(stock, code, place);
  return holding === undefined ? 0 : holding.quantity - holding.reserved;
}

/** The places a transfer could leave, among those they record at: each that holds enough, and the one it leaves now. */
export function sourcesOf(stock: Stock, line: Line, records: (place: string) => boolean): Stock["places"] {
  const { consumable_code: code, from, to } = line.move;
  const wanted = Math.max(1, unitsOf(stock, line));
  return stock.places.filter(
    ({ id }) => id === from?.id || (id !== to?.id && records(id) && freeAt(stock, code, id) >= wanted),
  );
}

/**
 * What the list, read again, still asks for the same item at the same place, but for what another line holds: for the
 * visits booked, else to lift a place that is low.
 */
function askedNow(line: Line, list: StockToSend, others: readonly Line[]): Move | undefined {
  const same = (a: Move, b: Move) =>
    a.consumable_code === b.consumable_code &&
    a.to?.id === b.to?.id &&
    a.kind === b.kind &&
    sourceOf(a) === sourceOf(b);
  const asked = [...list.moves, ...list.refills.flatMap(({ moves }) => moves)].filter(
    (move) =>
      canDo(move) &&
      move.consumable_code === line.move.consumable_code &&
      move.to?.id === line.move.to?.id &&
      !others.some((other) => same(other.move, move)),
  );
  return asked.find((move) => move.kind === line.move.kind) ?? asked[0];
}

interface Sent {
  readonly kind: Move["kind"];
  readonly at: string;
  readonly by: string;
}

/** Who has sent the place the item since the line's list was read, and when. */
function sentSince({ move, listedAt }: Line, list: StockToSend): string | null {
  const [last] = list.moves
    .filter((each) => each.consumable_code === move.consumable_code && each.to?.id === move.to?.id)
    .flatMap(({ sent, order }): Sent[] => {
      if (sent !== null) return [{ kind: "transfer", at: sent.at, by: sent.by }];
      return order === null ? [] : [{ kind: "order", at: order.drafted_at, by: order.drafted_by }];
    })
    .filter(({ at }) => at >= listedAt)
    .sort((a, b) => b.at.localeCompare(a.at));
  if (last === undefined) return null;
  return copy.sentBefore(last.kind, staffName(last.by), indiaDate(last.at), indiaClock(last.at));
}

const ranOut = ({ code, fields }: Failure): boolean =>
  code === "invalid_request" && (fields ?? []).some((field) => ["quantity.held", "units"].includes(field));

function wordsFor({ move }: Line, failure: Failure): string {
  if (move.kind === "transfer") return errorText(stockWords.errors, failure);
  return errorText(
    {
      ...purchasing.errors,
      unit_price: copy.unpriced,
      delivery_place_id: purchasing.draft.noAddress(move.to?.name ?? copy.nobody),
    },
    failure,
  );
}

/**
 * A line refused, with why, and what it asks now: what is left of the need somebody else has met, or the next place that
 * has it where its own has run out. As it was, with why alone, for any other refusal or where the list did not come.
 */
export function refusedLine(
  stock: Stock,
  line: Line,
  failure: Failure,
  now: { readonly list: StockToSend | null; readonly others: readonly Line[] },
): Line {
  const taken = failure.code === "already_sent";
  if (!taken && !ranOut(failure)) return { ...line, refused: wordsFor(line, failure) };
  const { list } = now;
  if (list === null) return { ...line, refused: taken ? copy.sentAlready : wordsFor(line, failure) };
  const next = askedNow(line, list, now.others);
  const asks =
    next === undefined
      ? { ...line, over: true }
      : { ...line, move: next, skus: skusOf(stock, next), listedAt: list.read_at };
  if (taken) return { ...asks, refused: sentSince(line, list) ?? copy.sentAlready };
  const from = line.move.from?.name ?? copy.nobody;
  if (next === undefined) return { ...asks, refused: copy.ranOut(from, null) };
  // Its own place still has some: more was typed than it holds.
  if (next.kind === line.move.kind && sourceOf(next) === sourceOf(line.move))
    return { ...asks, skus: line.skus, refused: wordsFor(line, failure) };
  return { ...asks, refused: copy.ranOut(from, (next.kind === "order" ? next.supplier : next.from)?.name ?? null) };
}

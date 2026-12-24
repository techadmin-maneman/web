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
  /** The pieces of a hair patch it sends by their labels, as many as `skus`; null for the soonest to expire. */
  readonly units: readonly string[] | null;
  /** Those of them scanned or typed; the rest were picked for the person. */
  readonly scanned: readonly string[];
  /** When the list it is from was read. */
  readonly listedAt: string;
  /** How many more of the item this drawer has sent the same place since then, or ordered for it. */
  readonly sentWith: number;
  /** Where it goes was left for the drawer to choose. */
  readonly choosesTo: boolean;
  /** Why it was refused. */
  readonly refused: string | null;
  /** Nothing of it is left to send. */
  readonly over: boolean;
}

const skusOf = (stock: Stock, move: Move): string =>
  String(Math.max(1, Math.ceil((move.amount ?? 0) / skuOf(stock, move.consumable_code).sku_size)));

/** Its pieces are left to be picked: the soonest to expire. */
export const PICKED = { units: null, scanned: [] } as const;

export const lineOf = (stock: Stock, move: Move, listedAt: string): Line => ({
  key: move.id,
  move,
  skus: skusOf(stock, move),
  ...PICKED,
  listedAt,
  sentWith: 0,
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
const labelledAt = ({ move }: Line, pieces: Pieces) =>
  pieces.get(move.from?.id ?? "")?.find((each) => each.consumable_code === move.consumable_code)?.units ?? [];
/** Whether a lot is no longer good on the last day a move is needed. */
const isPast = (expiresOn: string | null, move: Move): boolean =>
  expiresOn !== null && move.good_on !== null && expiresOn < move.good_on;
const freeOf = (line: Line, pieces: Pieces) =>
  labelledAt(line, pieces).filter((unit) => !unit.kept && !isPast(unit.expires_on, line.move));

/** Whether the place a line leaves holds any piece of its item with a label, so its pieces can be chosen. */
export const hasLabels = (line: Line, pieces: Pieces): boolean => labelledAt(line, pieces).length > 0;

/** A line's pieces changed from those `shown`: their number is the line's, none leaving it without one. */
export const withUnits = (line: Line, units: readonly string[], shown: readonly string[] = []): Line => ({
  ...line,
  units,
  scanned: units.filter((label) => line.scanned.includes(label) || !shown.includes(label)),
  skus: units.length === 0 ? "" : String(units.length),
});

/**
 * The labels each hair patch's line sends, by its key: those chosen, else the soonest to expire of those free to send
 * that no other line takes. None where too few are left with labels: they then go by number.
 */
export function labelsBy(stock: Stock, lines: readonly Line[], pieces: Pieces): ReadonlyMap<string, readonly string[]> {
  const taken = new Set(lines.flatMap((line) => line.units ?? []));
  return new Map(
    lines.map((line) => {
      const labels = line.units ?? soonest(line, unitsOf(stock, line), pieces, taken);
      for (const label of labels) taken.add(label);
      return [line.key, labels];
    }),
  );
}

function soonest(line: Line, wanted: number, pieces: Pieces, taken: ReadonlySet<string>): readonly string[] {
  const free = freeOf(line, pieces)
    .filter((unit) => !taken.has(unit.code))
    .sort(
      (a, b) =>
        (a.expires_on ?? LAST).localeCompare(b.expires_on ?? LAST) ||
        a.labelled_at.localeCompare(b.labelled_at) ||
        a.code.localeCompare(b.code),
    );
  return free.length < wanted ? [] : free.slice(0, wanted).map((unit) => unit.code);
}

/** Of what a place holds of an item, what may be sent to a visit: nothing expired, recalled or kept. */
export const freeAt = (stock: Stock, code: string, place: string): number => holdingOf(stock, code, place)?.free ?? 0;

/** Of that, what is still good on the last day a move is needed. */
export function goodAt(stock: Stock, move: Move, place: string): number {
  const holding = holdingOf(stock, move.consumable_code, place);
  if (holding === undefined) return 0;
  const past = holding.lots.filter(({ expires_on: on }) => on !== null && on >= stock.today && isPast(on, move));
  return Math.max(0, holding.free - past.reduce((sum, { free }) => sum + free, 0));
}

/** The places a transfer could leave, among those they record at: each that holds enough, and the one it leaves now. */
export function sourcesOf(stock: Stock, line: Line, records: (place: string) => boolean): Stock["places"] {
  const { from, to } = line.move;
  const wanted = Math.max(1, unitsOf(stock, line));
  return stock.places.filter(
    ({ id }) => id === from?.id || (id !== to?.id && records(id) && goodAt(stock, line.move, id) >= wanted),
  );
}

/** Whether two ask the same item from the same place, or supplier, for the same place. */
export const asksSame = (a: Move, b: Move): boolean =>
  a.consumable_code === b.consumable_code && a.to?.id === b.to?.id && a.kind === b.kind && sourceOf(a) === sourceOf(b);

/**
 * What the list, read again, still asks for the same item at the same place, but for one for each other line that asks
 * the same: for the visits booked, else to lift a place that is low.
 */
function askedNow(line: Line, list: StockToSend, others: readonly Line[]): Move | undefined {
  // A place's refill may be the very one the visits ask for.
  const listed = new Map([...list.moves, ...list.refills.flatMap(({ moves }) => moves)].map((move) => [move.id, move]));
  const asked = [...listed.values()].filter(
    (move) => canDo(move) && move.consumable_code === line.move.consumable_code && move.to?.id === line.move.to?.id,
  );
  // Each by its own ID first: two rows can share both ends, for different amounts.
  const without = (rest: readonly Line[], isIts: (other: Move, move: Move) => boolean) =>
    rest.filter((other) => {
      const nth = asked.findIndex((move) => isIts(other.move, move));
      if (nth !== -1) asked.splice(nth, 1);
      return nth === -1;
    });
  without(
    without(others, (other, move) => other.id === move.id),
    asksSame,
  );
  return asked.find(({ id }) => id === line.move.id) ?? asked.find(({ kind }) => kind === line.move.kind) ?? asked[0];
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
      if (sent !== null) return sent.by === null ? [] : [{ kind: "transfer", at: sent.at, by: sent.by }];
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

/** What a refused line is judged by: the list, and the pieces, read again, null where they did not come. */
export interface Now {
  readonly list: StockToSend | null;
  readonly pieces: Pieces | null;
  /** The labels the line was sent with. */
  readonly labels: readonly string[];
  /** The other lines left, those before it as they now stand. */
  readonly others: readonly Line[];
}

/** The pieces picked for the person that have gone meanwhile; none where one they scanned has. */
function goneFrom(line: Line, { pieces, labels }: Now): readonly string[] {
  if (pieces === null) return [];
  const here = new Set(freeOf(line, pieces).map(({ code }) => code));
  const gone = labels.filter((label) => !here.has(label));
  return gone.some((label) => line.scanned.includes(label)) ? [] : gone;
}

/** The line with the next soonest to expire in place of pieces that have gone; null where too few are left. */
function repicked(line: Line, gone: readonly string[], { pieces, labels, others }: Now): Line | null {
  if (pieces === null || gone.length === 0) return null;
  const kept = labels.filter((label) => !gone.includes(label));
  const next = soonest(line, gone.length, pieces, new Set([...kept, ...others.flatMap(({ units }) => units ?? [])]));
  return next.length === 0 ? null : { ...line, units: [...kept, ...next], refused: copy.pieceGone(gone, next) };
}

/**
 * A line refused, with why, and what it asks now: the next pieces for those that have gone, what is left of the need
 * somebody else has met, or the next place that has it where its own has run out. As it was, with why alone, for any
 * other refusal or where the list did not come.
 */
export function refusedLine(stock: Stock, line: Line, failure: Failure, now: Now): Line {
  const gone = (failure.fields ?? []).includes("units") ? goneFrom(line, now) : [];
  const again = repicked(line, gone, now);
  if (again !== null) return again;
  // A piece they scanned is not there: what was chosen stays, to be put right.
  if (line.scanned.length > 0 && gone.length === 0 && (failure.fields ?? []).includes("units")) {
    return { ...line, refused: wordsFor(line, failure) };
  }
  const taken = failure.code === "already_sent";
  if (!taken && !ranOut(failure)) return { ...line, refused: wordsFor(line, failure) };
  const { list } = now;
  if (list === null) return { ...line, refused: taken ? copy.already_sent : wordsFor(line, failure) };
  const next = askedNow(line, list, now.others);
  const asks =
    next === undefined
      ? { ...line, over: true }
      : { ...line, ...PICKED, move: next, skus: skusOf(stock, next), listedAt: list.read_at, sentWith: 0 };
  if (taken) return { ...asks, refused: sentSince(line, list) ?? copy.already_sent };
  const from = line.move.from?.name ?? copy.nobody;
  if (next === undefined) return { ...asks, refused: copy.ranOut(from, null) };
  // Its own place still has some: more was typed than it holds.
  if (next.kind === line.move.kind && sourceOf(next) === sourceOf(line.move))
    return { ...asks, skus: line.skus, refused: gone.length > 0 ? copy.pieceGone(gone, []) : wordsFor(line, failure) };
  return { ...asks, refused: copy.ranOut(from, (next.kind === "order" ? next.supplier : next.from)?.name ?? null) };
}

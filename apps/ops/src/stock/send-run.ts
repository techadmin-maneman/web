// Sending what the drawer of "To send" holds (./SendDrawer.tsx): each transfer a call of its own, and each supplier's
// order to a place one. One refused holds back no other; out of reach, the rest wait.

import type { Answered } from "@maneman/ui/useLoad";
import type { Failure } from "@maneman/web-kit/refusal";
import { api, type Stock, type StockToSend } from "../api.ts";
import { purchasingApi } from "../purchasing/index.ts";
import { asksSame, labelsBy, parcelsOf, refusedLine, unitsOf, type Line, type Pieces } from "./send-lines.ts";
import { stockApi } from "./stock-api.ts";

const OUT_OF_REACH: ReadonlySet<string> = new Set(["offline", "unconfirmed"]);

interface Call {
  readonly lines: readonly Line[];
  /** The item each line of an order is for: one two cities are short of is one line of it. */
  readonly items: readonly string[];
  readonly send: () => Promise<{ readonly ok: true } | ({ readonly ok: false } & Failure)>;
}

function transferOf(stock: Stock, line: Line, units: readonly string[]): Call {
  const { consumable_code: code, from, to } = line.move;
  const toKit = [...stock.places, ...stock.other_places].some((place) => place.id === to?.id && place.kind === "kit");
  return {
    lines: [line],
    items: [code],
    send: () =>
      stockApi.recordTransfer({
        consumable_code: code,
        quantity: unitsOf(stock, line),
        from: from?.id ?? "",
        to: to?.id ?? "",
        listed_at: line.listedAt,
        ...(toKit ? { wait_for_scan: true } : {}),
        ...(units.length === 0 ? {} : { units: [...units] }),
      }),
  };
}

function orderOf(lines: readonly Line[]): Call {
  const [first] = lines;
  const items = Map.groupBy(lines, ({ move }) => move.consumable_code);
  return {
    lines,
    items: [...items.keys()],
    send: () =>
      purchasingApi.draftOrder({
        supplier_id: first?.move.supplier?.id ?? "",
        lines: [...items].map(([consumable_code, own]) => ({
          consumable_code,
          quantity: own.reduce((sum, { skus }) => sum + Number(skus), 0),
        })),
        expected_on: null,
        note: null,
        delivery_place_id: first?.move.to?.id ?? "",
        listed_at: lines.map((line) => line.listedAt).sort()[0] ?? "",
      }),
  };
}

function callsOf(
  stock: Stock,
  lines: readonly Line[],
  labels: ReadonlyMap<string, readonly string[]>,
): readonly Call[] {
  return parcelsOf(lines).flatMap((parcel) =>
    parcel[0]?.move.kind === "order"
      ? [orderOf(parcel)]
      : parcel.map((line) => transferOf(stock, line, labels.get(line.key) ?? [])),
  );
}

/** Why each line of a refused call was: an order's refusal may name one of its items alone. */
function refusalsOf(call: Call, failure: Failure): (readonly [Line, Failure | null])[] {
  const nth = /^lines\.(\d+)/.exec(failure.fields?.[0] ?? "")?.[1];
  const named = nth === undefined ? null : call.items[Number(nth)];
  return call.lines.map((line) => [line, named === null || named === line.move.consumable_code ? failure : null]);
}

/** What a press came to: how many went, the lines left with why, and the stock, list and pieces as they now stand. */
export interface Ran {
  readonly gone: readonly Line[];
  readonly drafted: number;
  readonly left: readonly Line[];
  /** The API went out of reach: the lines left were not all tried. */
  readonly stopped: Failure | null;
  readonly list: StockToSend | null;
  readonly stock: Stock | null;
  readonly pieces: Pieces | null;
}

/** `readPieces`: those of the places the lines leave, read again after it, so none that has gone is offered twice. */
export async function sendLines(
  stock: Stock,
  lines: readonly Line[],
  pieces: Pieces,
  readPieces: () => Promise<Answered<Pieces>>,
): Promise<Ran> {
  const gone: Line[] = [];
  const refused: (readonly [Line, Failure | null])[] = [];
  const labels = labelsBy(stock, lines, pieces);
  const calls = callsOf(stock, lines, labels);
  let drafted = 0;
  let stopped: Failure | null = null;
  for (const [index, call] of calls.entries()) {
    const answer = await call.send();
    if (answer.ok) {
      gone.push(...call.lines);
      if (call.lines[0]?.move.kind === "order") drafted += 1;
    } else if (OUT_OF_REACH.has(answer.code)) {
      stopped = { code: answer.code };
      refused.push(...calls.slice(index).flatMap((each) => each.lines.map((line) => [line, null] as const)));
      break;
    } else {
      refused.push(...refusalsOf(call, { code: answer.code, fields: answer.fields }));
    }
  }
  const [listed, held, units] = await Promise.all([stockApi.toSend(), api.stock(), readPieces()]);
  const [list, now] = [listed.ok ? listed.body : null, held.ok ? held.body : null];
  const here = units.ok ? units.body : null;
  const left: Line[] = [];
  for (const [index, [line, failure]] of refused.entries()) {
    // Of two that ask the same, what the list still asks is the first's.
    const after = refused.slice(index + 1).flatMap(([other]) => (asksSame(other.move, line.move) ? [] : other));
    const others = [...left.filter(({ over }) => !over), ...after];
    const judged = { list, pieces: here, labels: labels.get(line.key) ?? [], others };
    left.push(failure === null ? { ...line, refused: null } : refusedLine(now ?? stock, line, failure, judged));
  }
  return { gone, drafted, left, stopped, list, stock: now, pieces: here };
}

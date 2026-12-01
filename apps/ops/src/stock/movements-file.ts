// Stock movements from a file (docs/decisions/0349-stock-movements-from-a-file.md): the template, a row for each place
// and item with what the place holds now, and the file read back as movements in its order. Each row is checked as
// Record a movement checks it, against what each place will hold by then; a row with no movement is passed over.
// Hair systems move by their labels, so the file leaves them out.

import type { Sent } from "@maneman/web-kit/api";
import { MAX_NOTE } from "@rules/config/consumables.ts";
import type { paths } from "../api-schema.ts";
import type { Stock } from "../api.ts";
import { csvFields, csvText } from "../lib/csv.ts";
import { holdingOf } from "./holdings.ts";

export type MovementLine = Sent<paths["/api/stock/movements"]["post"]>["movements"][number];

/** The template's columns, in order; the file is read by their names, so a column moved or added does no harm. */
const HEADS = [
  "movement",
  "place_id",
  "place",
  "item_code",
  "item",
  "on_hand",
  "quantity",
  "to_place",
  "lot_code",
  "expires_on",
  "note",
] as const;
type Head = (typeof HEADS)[number];

/** Why a row cannot be recorded, a word each in the console's copy. */
export type Why =
  "movement" | "item" | "hairSystem" | "place" | "delivery" | "quantity" | "to" | "same" | "note" | "expires" | "held";

export interface FileRow {
  /** The file's line, counting its head as the first. */
  readonly line: number;
  readonly movement: MovementLine;
}

export type MovementsRead =
  | { readonly ok: true; readonly rows: readonly FileRow[]; readonly refused: readonly Refused[] }
  | { readonly ok: false; readonly reason: "header" | "empty" };

export interface Refused {
  readonly line: number;
  readonly why: Why;
}

type Place = Stock["places"][number];

/** The template: each place in use, the warehouse first, with each item not a hair system and what it holds. */
export function movementsTemplate(stock: Stock): string {
  const items = stock.consumables.filter((each) => !each.hair_system && !each.retired);
  const places = stock.places
    .filter((each) => each.active)
    .toSorted(
      (a, b) => Number(b.kind === "warehouse") - Number(a.kind === "warehouse") || a.name.localeCompare(b.name),
    );
  const rows = places.flatMap((place) =>
    items.map((item) => {
      const held = String(holdingOf(stock, item.code, place.id)?.quantity ?? 0);
      return ["", place.id, place.name, item.code, item.name, held, "", "", "", "", ""];
    }),
  );
  return `${csvText([[...HEADS], ...rows])}\n`;
}

/** A movement's word as written: "Write-off", "write off" and "write_off" are one. */
const kindOf = (written: string): MovementLine["kind"] | null => {
  const word = written
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  return word === "delivery" || word === "transfer" || word === "count" || word === "write_off" ? word : null;
};

/** A place the cells name: by its ID, else by its name where only one place has it. */
function placeOf(stock: Stock, ...cells: readonly string[]): Place | null {
  const written = cells.filter((cell) => cell !== "");
  const byId = stock.places.find((each) => written.includes(each.id));
  if (byId !== undefined) return byId;
  for (const cell of written) {
    const named = stock.places.filter((each) => each.name.toLowerCase() === cell.toLowerCase());
    if (named.length === 1) return named[0] ?? null;
  }
  return null;
}

const WHOLE = /^\d{1,7}$/;

/** A day as the file writes it, 2026-12-01; a spreadsheet's 01/12/2026 could be read two ways. */
const isDay = (text: string) => /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(`${text}T00:00:00Z`));

interface Reading {
  readonly stock: Stock;
  /** Whether the person may record a delivery, which goes into the warehouse. */
  readonly deliveries: boolean;
  /** What each place holds of each item by the row being read, the rows before it applied. */
  readonly held: Map<string, number>;
}

const heldNow = (reading: Reading, code: string, place: string) =>
  reading.held.get(`${code} ${place}`) ?? holdingOf(reading.stock, code, place)?.quantity ?? 0;

const setHeld = (reading: Reading, code: string, place: string, quantity: number) => {
  reading.held.set(`${code} ${place}`, quantity);
};

/** One row as its movement, or why it cannot be recorded; null for a row with no movement. */
function rowOf(reading: Reading, cell: (head: Head) => string): MovementLine | Why | null {
  if (cell("movement") === "") return null;
  const kind = kindOf(cell("movement"));
  if (kind === null) return "movement";
  const { stock } = reading;
  const item = stock.consumables.find((each) => each.code === cell("item_code"));
  if (item === undefined) return "item";
  if (item.hair_system) return "hairSystem";
  const quantityText = cell("quantity");
  const quantity = Number(quantityText);
  const least = kind === "count" ? 0 : 1;
  if (!WHOLE.test(quantityText) || quantity < least || quantity > stock.max_quantity) return "quantity";
  const note = cell("note");
  if (note.length > MAX_NOTE || (kind === "write_off" && note === "")) return "note";
  const expires = cell("expires_on");
  if (expires !== "" && !isDay(expires)) return "expires";
  const lot = { lot_code: cell("lot_code") || null, expires_on: expires || null };
  const code = item.code;
  if (kind === "delivery") {
    const warehouse = stock.places.find((each) => each.kind === "warehouse");
    const named =
      cell("place_id") === "" && cell("place") === "" ? warehouse : placeOf(stock, cell("place_id"), cell("place"));
    if (!reading.deliveries || warehouse === undefined || named?.id !== warehouse.id) return "delivery";
    setHeld(reading, code, warehouse.id, heldNow(reading, code, warehouse.id) + quantity);
    return { kind, consumable_code: code, quantity, ...(note === "" ? {} : { note }), ...lot };
  }
  const place = placeOf(stock, cell("place_id"), cell("place"));
  if (place === null) return "place";
  if (kind === "count") {
    setHeld(reading, code, place.id, quantity);
    return {
      kind,
      consumable_code: code,
      place_id: place.id,
      counted: quantity,
      ...(note === "" ? {} : { note }),
      ...lot,
    };
  }
  if (heldNow(reading, code, place.id) < quantity) return "held";
  if (kind === "write_off") {
    setHeld(reading, code, place.id, heldNow(reading, code, place.id) - quantity);
    return { kind, consumable_code: code, place_id: place.id, quantity, note };
  }
  const to = placeOf(stock, cell("to_place"));
  if (to === null) return "to";
  if (to.id === place.id) return "same";
  setHeld(reading, code, place.id, heldNow(reading, code, place.id) - quantity);
  // A kit takes it at once; any other place once it is received there.
  if (to.kind === "kit") setHeld(reading, code, to.id, heldNow(reading, code, to.id) + quantity);
  return { kind, consumable_code: code, quantity, from: place.id, to: to.id };
}

/** The file as movements in its order, each row refused with why; or why it is not a movements file at all. */
export function readMovements(text: string, stock: Stock, deliveries: boolean): MovementsRead {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const head = csvFields(lines[0] ?? "").map((cell) => cell.toLowerCase());
  const at = (name: Head) => head.indexOf(name);
  if (at("movement") < 0 || at("item_code") < 0 || at("quantity") < 0) return { ok: false, reason: "header" };
  const reading: Reading = { stock, deliveries, held: new Map() };
  const rows: FileRow[] = [];
  const refused: Refused[] = [];
  lines.slice(1).forEach((text, index) => {
    if (text.trim() === "") return;
    const cells = csvFields(text);
    const row = rowOf(reading, (name) => (at(name) < 0 ? "" : (cells[at(name)] ?? "")));
    const line = index + 2;
    if (typeof row === "string") refused.push({ line, why: row });
    else if (row !== null) rows.push({ line, movement: row });
  });
  if (rows.length === 0 && refused.length === 0) return { ok: false, reason: "empty" };
  return { ok: true, rows, refused };
}

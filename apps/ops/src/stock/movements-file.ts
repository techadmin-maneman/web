// Stock movements from a file (docs/decisions/0349-stock-movements-from-a-file.md): the template, with a row for each
// place and item, and the file read back as movements, its quantities in SKUs. Each row is checked as Record a movement
// checks it, against what its place will hold by then; a row with no movement is passed over. Hair systems move by their
// labels, so the file leaves them out.

import type { Sent } from "@maneman/web-kit/api";
import { inSkus, skuName, type Sku } from "@maneman/web-kit/figures";
import { MAX_NOTE } from "@rules/config/consumables.ts";
import type { paths } from "../api-schema.ts";
import type { Stock } from "../api.ts";
import { stock as copy } from "../content/stock.ts";
import { csvFields, csvText } from "../lib/csv.ts";
import { holdingOf } from "./holdings.ts";
import { mayRecordAt, placeName, recordablePlaces } from "./StockForm.tsx";

export type MovementLine = Sent<paths["/api/stock/movements"]["post"]>["movements"][number];

/** The template's columns, in order; the file is read by their words, so a column moved or added does no harm. */
const HEADS = copy.upload.heads;
type Head = keyof typeof HEADS;
const ORDER: readonly Head[] = [
  "movement",
  "placeId",
  "place",
  "itemCode",
  "item",
  "sku",
  "onHand",
  "quantity",
  "loose",
  "toPlace",
  "lot",
  "expires",
  "note",
];

/** A column's words as a spreadsheet may give them back: "Item code", "item_code" and "ITEM CODE" are one. */
const headKey = (written: string) => written.toLowerCase().replace(/[\s_-]+/g, "");

/** Why a row cannot be recorded, a word each in the console's copy. */
type Why = keyof typeof copy.upload.whys;

export interface FileRow {
  /** The spreadsheet's row, counting its head as the first. */
  readonly line: number;
  readonly movement: MovementLine;
}

export interface Refused {
  readonly line: number;
  readonly why: Why;
}

export type MovementsRead =
  | {
      readonly ok: true;
      readonly rows: readonly FileRow[];
      readonly refused: readonly Refused[];
      /** What each row comes to, one refused as held included; null for a row that comes to none. */
      readonly comesTo: readonly (FileRow | null)[];
    }
  | { readonly ok: false; readonly reason: "header" | "empty" };

type Place = Stock["places"][number];

/**
 * The template: each place in use the caller may record at, the warehouse first, with each item not a hair system,
 * its SKU and what it holds.
 */
export function movementsTemplate(stock: Stock): string {
  const items = stock.consumables.filter((each) => !each.hair_system && !each.retired);
  const places = recordablePlaces(stock).toSorted(
    (a, b) => Number(b.kind === "warehouse") - Number(a.kind === "warehouse") || a.name.localeCompare(b.name),
  );
  const rows = places.flatMap((place) =>
    items.map((item) => {
      const filled: Partial<Record<Head, string>> = {
        placeId: place.id,
        place: placeName(stock, place.id),
        itemCode: item.code,
        item: item.name,
        sku: skuName(item),
        onHand: inSkus(holdingOf(stock, item.code, place.id)?.quantity ?? 0, item),
      };
      return ORDER.map((head) => filled[head] ?? "");
    }),
  );
  return `${csvText([ORDER.map((head) => HEADS[head]), ...rows])}\n`;
}

/** A movement's word as written: "Write-off", "write off" and "write_off" are one. */
const kindOf = (written: string): MovementLine["kind"] | null => {
  const word = written
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  return word === "delivery" || word === "transfer" || word === "count" || word === "write_off" ? word : null;
};

/** A place the cells name: by its ID, else by its name, as the template writes it or bare, where only one has it. */
function placeOf(stock: Stock, ...cells: readonly string[]): Place | null {
  const written = cells.filter((cell) => cell !== "");
  const byId = stock.places.find((each) => written.includes(each.id));
  if (byId !== undefined) return byId;
  for (const cell of written.map((each) => each.toLowerCase())) {
    const named = stock.places.filter(
      (each) => each.name.toLowerCase() === cell || placeName(stock, each.id).toLowerCase() === cell,
    );
    if (named.length === 1) return named[0] ?? null;
  }
  return null;
}

const WHOLE = /^\d{1,7}$/;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/**
 * A day as a spreadsheet in India writes it back, 2027-03-31, 31-03-2027, 31/03/2027 or 31-Mar-27, as 2027-03-31;
 * null for one that is not a day of the calendar, as 2027-02-30.
 */
export function dayOf(written: string): string | null {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(written);
  const dayFirst = /^(\d{1,2})[-/.](\d{1,2}|[A-Za-z]{3})[-/.](\d{2}|\d{4})$/.exec(written);
  const parts = iso === null ? dayFirst?.slice(1).reverse() : iso.slice(1);
  if (parts === undefined) return null;
  const [yearText = "", monthText = "", dayText = ""] = parts;
  const month = /^\d+$/.test(monthText) ? Number(monthText) : MONTHS.indexOf(monthText.toLowerCase()) + 1;
  const year = yearText.length === 2 ? 2000 + Number(yearText) : Number(yearText);
  const day = Number(dayText);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (month < 1 || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

/** A supplier's lot as Record a movement takes it: up to 40 characters; a control character is refused apart. */
const isLot = (text: string) => text.length <= 40;

/** A row its place cannot meet: the movement it comes to all the same, or null where that is wrong too. */
interface Held {
  readonly held: MovementLine | null;
}

const isHeld = (row: MovementLine | Why | Held): row is Held => typeof row === "object" && "held" in row;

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

/** How many of the item's unit a row moves or counts: its SKUs, and what is loose, either left empty for none; a delivery is of whole SKUs. */
function amountOf(stock: Stock, kind: MovementLine["kind"], item: Sku, cell: (head: Head) => string) {
  const [skus, loose] = [cell("quantity"), cell("loose")];
  if (loose !== "" && !WHOLE.test(loose)) return "loose";
  if (kind === "delivery" && Number(loose) > 0) return "deliveryLoose";
  if (skus === "" ? loose === "" : !WHOLE.test(skus)) return "quantity";
  const amount = Number(skus) * item.sku_size + Number(loose);
  return amount < (kind === "count" ? 0 : 1) || amount > stock.max_quantity ? "quantity" : amount;
}

/** A row's figures, each checked as Record a movement checks it; why not, where one is wrong. */
function figuresOf(stock: Stock, kind: MovementLine["kind"], item: Sku, cell: (head: Head) => string) {
  const quantity = amountOf(stock, kind, item, cell);
  if (typeof quantity === "string") return quantity;
  const note = cell("note");
  if (note.length > MAX_NOTE) return "noteLong";
  if (/\p{Cc}/u.test(note)) return "noteChars";
  if (kind === "write_off" && note === "") return "note";
  const lotCode = cell("lot");
  if (!isLot(lotCode)) return "lot";
  if (/\p{Cc}/u.test(lotCode)) return "lotChars";
  const expiresOn = cell("expires") === "" ? null : dayOf(cell("expires"));
  if (cell("expires") !== "" && expiresOn === null) return "expires";
  return { quantity, note, lot: { lot_code: lotCode === "" ? null : lotCode, expires_on: expiresOn } };
}

/** A delivery or a transfer as the row writes it, or why not; the place it moves from already found. */
function moved(
  reading: Reading,
  row: { readonly kind: "delivery" | "transfer"; readonly code: string; readonly quantity: number },
  cell: (head: Head) => string,
): MovementLine | Why | Held {
  const { stock } = reading;
  const { code, quantity } = row;
  if (row.kind === "delivery") {
    const warehouse = stock.places.find((each) => each.kind === "warehouse");
    const blank = cell("placeId") === "" && cell("place") === "";
    const named = blank ? warehouse : placeOf(stock, cell("placeId"), cell("place"));
    if (!reading.deliveries) return "deliveryRole";
    if (warehouse === undefined || named?.id !== warehouse.id) return "delivery";
    setHeld(reading, code, warehouse.id, heldNow(reading, code, warehouse.id) + quantity);
    return { kind: "delivery", consumable_code: code, quantity };
  }
  const place = placeOf(stock, cell("placeId"), cell("place"));
  if (place === null) return "place";
  if (!mayRecordAt(stock, place.id)) return "notYours";
  const to = placeOf(stock, cell("toPlace"));
  if (heldNow(reading, code, place.id) < quantity)
    return {
      held: to === null ? null : { kind: "transfer", consumable_code: code, quantity, from: place.id, to: to.id },
    };
  if (to === null) return "to";
  if (to.id === place.id) return "same";
  if (!mayRecordAt(stock, to.id)) return "toNotYours";
  setHeld(reading, code, place.id, heldNow(reading, code, place.id) - quantity);
  // A kit takes it at once; any other place once it is received there.
  if (to.kind === "kit") setHeld(reading, code, to.id, heldNow(reading, code, to.id) + quantity);
  return { kind: "transfer", consumable_code: code, quantity, from: place.id, to: to.id };
}

/** One row as its movement, or why it cannot be recorded; null for a row with no movement. */
function rowOf(reading: Reading, cell: (head: Head) => string): MovementLine | Why | Held | null {
  if (cell("movement") === "") return null;
  const kind = kindOf(cell("movement"));
  if (kind === null) return "movement";
  const { stock } = reading;
  const item = stock.consumables.find((each) => each.code === cell("itemCode"));
  if (item === undefined) return "item";
  if (item.hair_system) return "hairSystem";
  const figures = figuresOf(stock, kind, item, cell);
  if (typeof figures === "string") return figures;
  const { quantity, note, lot } = figures;
  const code = item.code;
  const noted = note === "" ? {} : { note };
  if (kind === "delivery") {
    const delivery = moved(reading, { kind, code, quantity }, cell);
    return typeof delivery === "string" || isHeld(delivery) ? delivery : { ...delivery, ...noted, ...lot };
  }
  if (kind === "transfer") return moved(reading, { kind, code, quantity }, cell);
  const place = placeOf(stock, cell("placeId"), cell("place"));
  if (place === null) return "place";
  if (!mayRecordAt(stock, place.id)) return "notYours";
  if (kind === "count") {
    setHeld(reading, code, place.id, quantity);
    return { kind, consumable_code: code, place_id: place.id, counted: quantity, ...noted, ...lot };
  }
  const lost: MovementLine = { kind, consumable_code: code, place_id: place.id, quantity, note };
  if (heldNow(reading, code, place.id) < quantity) return { held: lost };
  setHeld(reading, code, place.id, heldNow(reading, code, place.id) - quantity);
  return lost;
}

/** The file as movements in its order, each row refused with why; or why it is not a movements file at all. */
export function readMovements(text: string, stock: Stock, deliveries: boolean): MovementsRead {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const head = csvFields(lines[0] ?? "").map(headKey);
  const at = (name: Head) => head.indexOf(headKey(HEADS[name]));
  if (at("movement") < 0 || at("itemCode") < 0 || at("quantity") < 0) return { ok: false, reason: "header" };
  // A template from before SKUs, whose quantities are in the unit it names.
  if (head.includes("unit")) return { ok: false, reason: "header" };
  const reading: Reading = { stock, deliveries, held: new Map() };
  const rows: FileRow[] = [];
  const refused: Refused[] = [];
  const comesTo: (FileRow | null)[] = [];
  lines.slice(1).forEach((text, index) => {
    if (text.trim() === "") return;
    const cells = csvFields(text);
    const row = rowOf(reading, (name) => (at(name) < 0 ? "" : (cells[at(name)] ?? "")));
    const line = index + 2;
    if (row === null) return;
    const movement = isHeld(row) ? row.held : row;
    if (typeof movement === "string" || movement === null) comesTo.push(null);
    else comesTo.push({ line, movement });
    if (isHeld(row)) refused.push({ line, why: "held" });
    else if (typeof row === "string") refused.push({ line, why: row });
    else rows.push({ line, movement: row });
  });
  if (rows.length === 0 && refused.length === 0) return { ok: false, reason: "empty" };
  return { ok: true, rows, refused, comesTo };
}

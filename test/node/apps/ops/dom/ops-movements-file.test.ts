// The stock movements file (apps/ops/src/stock/movements-file.ts): the template lists each place in use and each item
// that is not a hair system with its unit and what it holds; the file is read back in its order, whatever the case of
// its headings, a row with no movement passed over, each row checked against what its place holds by then, and every
// row refused said with its row.

import { describe, expect, it } from "vitest";
import type { Stock } from "../../../../../apps/ops/src/api.ts";
import { stock as copy } from "../../../../../apps/ops/src/content/stock.ts";
import { dayOf, movementsTemplate, readMovements } from "../../../../../apps/ops/src/stock/movements-file.ts";

const place = (id: string, name: string, kind: string, active = true) => ({
  id,
  kind,
  name,
  parent_id: kind === "warehouse" ? null : "central",
  zone: null,
  city: kind === "warehouse" ? null : "Gurgaon",
  active,
});

const item = (code: string, name: string, unit: string, hairSystem = false) => ({
  code,
  name,
  unit,
  retired: false,
  hair_system: hairSystem,
  reorder_kit: null,
  reorder_central: null,
  reorder_store: null,
});

const holding = (code: string, at: string, quantity: number) => ({
  consumable_code: code,
  place_id: at,
  quantity,
  low: false,
  counted_at: null,
  reserved: 0,
  lots: [],
});

const STOCK = {
  consumables: [
    item("tape", "Tape strips", "strip"),
    item("glue", "Glue, 30 ml", "ml"),
    item("hs_essential", "Essential", "piece", true),
  ],
  places: [
    place("kit-imran", "Imran Qureshi", "kit"),
    place("central", "Warehouse", "warehouse"),
    place("store-ggn", "Gurgaon stockroom", "stockroom"),
    place("kit-old", "Sana Mirza", "kit", false),
  ],
  other_places: [],
  holdings: [holding("tape", "central", 40), holding("tape", "kit-imran", 3)],
  movements: [],
  today: "2026-12-01",
  expiry_warning_days: 30,
  max_quantity: 100_000,
  in_transit: [],
  recordable_places: null,
  zones: [],
  cities: ["Gurgaon"],
} as unknown as Stock;

const HEAD = "Movement,Place ID,Place,Item code,Item,Unit,On hand,Quantity,To place,Lot,Expires,Note";
const file = (...rows: string[]) => [HEAD, ...rows].join("\r\n");
const whys = (text: string) => {
  const read = readMovements(text, STOCK, true);
  return read.ok ? read.refused.map((row) => [row.line, row.why]) : read.reason;
};

describe("the movements template", () => {
  it("lists each place in use, the warehouse first, with each item but hair systems, its unit and what it holds", () => {
    const lines = movementsTemplate(STOCK).trimEnd().split("\n");
    expect(lines[0]).toBe(HEAD);
    expect(lines.slice(1)).toEqual([
      ",central,Warehouse,tape,Tape strips,strip,40,,,,,",
      ',central,Warehouse,glue,"Glue, 30 ml",ml,0,,,,,',
      ",store-ggn,Gurgaon stockroom,tape,Tape strips,strip,0,,,,,",
      ',store-ggn,Gurgaon stockroom,glue,"Glue, 30 ml",ml,0,,,,,',
      ",kit-imran,Imran Qureshi,tape,Tape strips,strip,3,,,,,",
      ',kit-imran,Imran Qureshi,glue,"Glue, 30 ml",ml,0,,,,,',
    ]);
    expect(HEAD.split(",")).toEqual(Object.values(copy.upload.heads));
  });

  it("reads back as nothing to record until a row has a movement", () => {
    expect(readMovements(movementsTemplate(STOCK), STOCK, true)).toEqual({ ok: false, reason: "empty" });
  });
});

describe("a movements file read", () => {
  it("reads each kind in order, a place by its ID or its name, and passes over rows with no movement", () => {
    const read = readMovements(
      file(
        "Delivery,central,Warehouse,tape,Tape strips,strip,40,10,,LOT-7,31-08-2027,",
        ",central,Warehouse,glue,Glue,ml,0,,,,,",
        "transfer,,warehouse,tape,Tape strips,strip,50,45,Imran Qureshi,,,",
        "Count,kit-imran,Imran Qureshi,tape,Tape strips,strip,3,48,,,,Opening count",
        "Write-off,kit-imran,Imran Qureshi,tape,Tape strips,strip,3,2,,,,Torn",
      ),
      STOCK,
      true,
    );
    expect(read).toEqual({
      ok: true,
      refused: [],
      rows: [
        {
          line: 2,
          movement: {
            kind: "delivery",
            consumable_code: "tape",
            quantity: 10,
            lot_code: "LOT-7",
            expires_on: "2027-08-31",
          },
        },
        {
          line: 4,
          movement: { kind: "transfer", consumable_code: "tape", quantity: 45, from: "central", to: "kit-imran" },
        },
        {
          line: 5,
          movement: {
            kind: "count",
            consumable_code: "tape",
            place_id: "kit-imran",
            counted: 48,
            note: "Opening count",
            lot_code: null,
            expires_on: null,
          },
        },
        {
          line: 6,
          movement: { kind: "write_off", consumable_code: "tape", place_id: "kit-imran", quantity: 2, note: "Torn" },
        },
      ],
    });
  });

  it("refuses each row that cannot be recorded, by its row, against what its place holds by then", () => {
    expect(
      whys(
        file(
          "return,central,,tape,,,,1,,,,",
          "count,central,,nope,,,,1,,,,",
          "delivery,central,,hs_essential,,,,1,,,,",
          "count,nowhere,,tape,,,,1,,,,",
          "delivery,kit-imran,,tape,,,,1,,,,",
          "transfer,central,,tape,,,,1.5,kit-imran,,,",
          "transfer,central,,tape,,,,1,somewhere,,,",
          "transfer,central,,tape,,,,1,central,,,",
          "write_off,central,,tape,,,,1,,,,",
          `count,central,,tape,,,,5,,,,${"n".repeat(201)}`,
          "count,central,,tape,,,,5,,,,Tab\there",
          `count,central,,tape,,,,5,,${"L".repeat(41)},,`,
          "count,central,,tape,,,,5,,LOT\t7,,",
          "count,central,,tape,,,,5,,,30-02-2027,",
          // The rows above were refused, so the warehouse still holds 40; the transfer takes 30 and leaves 10.
          "transfer,central,,tape,,,,30,store-ggn,,,",
          "write_off,central,,tape,,,,11,,,,Lost",
        ),
      ),
    ).toEqual([
      [2, "movement"],
      [3, "item"],
      [4, "hairSystem"],
      [5, "place"],
      [6, "delivery"],
      [7, "quantity"],
      [8, "to"],
      [9, "same"],
      [10, "note"],
      [11, "noteLong"],
      [12, "noteChars"],
      [13, "lot"],
      [14, "lotChars"],
      [15, "expires"],
      [17, "held"],
    ]);
  });

  it("adds a transfer to a kit at once, and to a stockroom only once received there", () => {
    expect(
      whys(
        file(
          "transfer,central,,tape,,,,10,kit-imran,,,",
          "write_off,kit-imran,,tape,,,,13,,,,Torn",
          "transfer,central,,tape,,,,10,store-ggn,,,",
          "write_off,store-ggn,,tape,,,,1,,,,Torn",
        ),
      ),
    ).toEqual([[5, "held"]]);
  });

  it("takes a place by the name the template gives it, its headings in any case, and a day as Excel writes it", () => {
    const read = readMovements(
      [
        "MOVEMENT,place,item_code,quantity,expires",
        "count,Imran Qureshi,tape,7,31-Mar-27",
        "count,gurgaon stockroom,tape,2,2027-03-31",
      ].join("\n"),
      STOCK,
      true,
    );
    expect(read.ok && read.rows.map((row) => row.movement)).toEqual([
      expect.objectContaining({ place_id: "kit-imran", counted: 7, expires_on: "2027-03-31" }),
      expect.objectContaining({ place_id: "store-ggn", counted: 2, expires_on: "2027-03-31" }),
    ]);
  });

  it("lists and takes only the places one's role records at, of those one sees", () => {
    const theirs = { ...STOCK, recordable_places: ["kit-imran"] } as Stock;
    const lines = movementsTemplate(theirs).trimEnd().split("\n").slice(1);
    expect(lines.map((line) => line.split(",")[1])).toEqual(["kit-imran", "kit-imran"]);
    const read = readMovements(
      file(
        "count,kit-imran,,tape,,,,5,,,,",
        "count,central,,tape,,,,5,,,,",
        "transfer,kit-imran,,tape,,,,1,store-ggn,,,",
        "transfer,central,,tape,,,,1,kit-imran,,,",
      ),
      theirs,
      false,
    );
    expect(read.ok && read.refused).toEqual([
      { line: 3, why: "notYours" },
      { line: 4, why: "toNotYours" },
      { line: 5, why: "notYours" },
    ]);
  });

  it("refuses a delivery from one whose role cannot record one", () => {
    const read = readMovements(file("delivery,central,,tape,,,,1,,,,"), STOCK, false);
    expect(read.ok && read.refused).toEqual([{ line: 2, why: "deliveryRole" }]);
  });

  it("is not a movements file without its movement, item code and quantity columns", () => {
    expect(readMovements("pincode,served\n122018,yes", STOCK, true)).toEqual({ ok: false, reason: "header" });
  });
});

describe("a day as a spreadsheet writes it", () => {
  it("is read day first, as India writes it, and never as a day the calendar has not got", () => {
    expect(["2027-03-31", "31-03-2027", "31/03/2027", "31.3.27", "31-Mar-27", "1-jan-2028"].map(dayOf)).toEqual([
      "2027-03-31",
      "2027-03-31",
      "2027-03-31",
      "2027-03-31",
      "2027-03-31",
      "2028-01-01",
    ]);
    expect(["2027-02-30", "31-04-2027", "13/13/2027", "03-31-2027", "Mar 31 2027", "31-Foo-27"].map(dayOf)).toEqual([
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
  });
});

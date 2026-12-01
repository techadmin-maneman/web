// The stock movements file (apps/ops/src/stock/movements-file.ts): the template lists each place in use and each item
// that is not a hair system with what it holds; the file is read back in its order, a row with no movement passed
// over, each row checked against what its place holds by then, and every row refused said with its line.

import { describe, expect, it } from "vitest";
import type { Stock } from "../../../../../apps/ops/src/api.ts";
import { movementsTemplate, readMovements } from "../../../../../apps/ops/src/stock/movements-file.ts";

const place = (id: string, name: string, kind: string, active = true) => ({
  id,
  kind,
  name,
  parent_id: kind === "warehouse" ? null : "central",
  zone: null,
  city: kind === "warehouse" ? null : "Gurgaon",
  active,
});

const item = (code: string, name: string, hairSystem = false) => ({
  code,
  name,
  unit: "piece",
  retired: false,
  hair_system: hairSystem,
  reorder_kit: null,
  reorder_central: null,
  reorder_store: null,
});

const STOCK = {
  consumables: [item("tape", "Tape strips"), item("glue", "Glue, 30 ml"), item("hs_essential", "Essential", true)],
  places: [
    place("kit-imran", "Imran Qureshi", "kit"),
    place("central", "Warehouse", "warehouse"),
    place("store-ggn", "Gurgaon stockroom", "stockroom"),
    place("kit-old", "Sana Mirza", "kit", false),
  ],
  other_places: [],
  holdings: [
    { consumable_code: "tape", place_id: "central", quantity: 40, low: false, counted_at: null, reserved: 0, lots: [] },
    { consumable_code: "tape", place_id: "kit-imran", quantity: 3, low: true, counted_at: null, reserved: 0, lots: [] },
  ],
  movements: [],
  today: "2026-12-01",
  expiry_warning_days: 30,
  max_quantity: 100_000,
  in_transit: [],
  zones: [],
  cities: ["Gurgaon"],
} as unknown as Stock;

const HEAD = "movement,place_id,place,item_code,item,on_hand,quantity,to_place,lot_code,expires_on,note";
const file = (...rows: string[]) => [HEAD, ...rows].join("\r\n");

describe("the movements template", () => {
  it("lists each place in use, the warehouse first, with each item but hair systems and what it holds", () => {
    const lines = movementsTemplate(STOCK).trimEnd().split("\n");
    expect(lines[0]).toBe(HEAD);
    expect(lines.slice(1)).toEqual([
      ",central,Warehouse,tape,Tape strips,40,,,,,",
      ',central,Warehouse,glue,"Glue, 30 ml",0,,,,,',
      ",store-ggn,Gurgaon stockroom,tape,Tape strips,0,,,,,",
      ',store-ggn,Gurgaon stockroom,glue,"Glue, 30 ml",0,,,,,',
      ",kit-imran,Imran Qureshi,tape,Tape strips,3,,,,,",
      ',kit-imran,Imran Qureshi,glue,"Glue, 30 ml",0,,,,,',
    ]);
  });

  it("reads back as nothing to record until a row has a movement", () => {
    expect(readMovements(movementsTemplate(STOCK), STOCK, true)).toEqual({ ok: false, reason: "empty" });
  });
});

describe("a movements file read", () => {
  it("reads each kind in order, a place by its ID or its name, and passes over rows with no movement", () => {
    const read = readMovements(
      file(
        "Delivery,central,Warehouse,tape,Tape strips,40,10,,LOT-7,2027-09-01,",
        ",central,Warehouse,glue,Glue,0,,,,,",
        "transfer,,warehouse,tape,Tape strips,50,45,Imran Qureshi,,,",
        "Count,kit-imran,Imran Qureshi,tape,Tape strips,3,48,,,,Opening count",
        "Write-off,kit-imran,Imran Qureshi,tape,Tape strips,3,2,,,,Torn",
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
            expires_on: "2027-09-01",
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

  it("refuses each row that cannot be recorded, by its line, against what its place holds by then", () => {
    const read = readMovements(
      file(
        "return,central,,tape,,,1,,,,",
        "count,central,,nope,,,1,,,,",
        "delivery,central,,hs_essential,,,1,,,,",
        "count,nowhere,,tape,,,1,,,,",
        "delivery,kit-imran,,tape,,,1,,,,",
        "transfer,central,,tape,,,1.5,kit-imran,,,",
        "transfer,central,,tape,,,1,somewhere,,,",
        "transfer,central,,tape,,,1,central,,,",
        "write_off,central,,tape,,,1,,,,",
        "count,central,,tape,,,5,,,01/12/2027,",
        // The count above was refused, so the warehouse still holds 40; the transfer takes 30 and leaves 10.
        "transfer,central,,tape,,,30,store-ggn,,,",
        "write_off,central,,tape,,,11,,,,Lost",
      ),
      STOCK,
      true,
    );
    expect(read.ok && read.refused.map((row) => [row.line, row.why])).toEqual([
      [2, "movement"],
      [3, "item"],
      [4, "hairSystem"],
      [5, "place"],
      [6, "delivery"],
      [7, "quantity"],
      [8, "to"],
      [9, "same"],
      [10, "note"],
      [11, "expires"],
      [13, "held"],
    ]);
    expect(read.ok && read.rows.map((row) => row.line)).toEqual([12]);
  });

  it("refuses a delivery from one whose role cannot record one", () => {
    const read = readMovements(file("delivery,central,,tape,,,1,,,,"), STOCK, false);
    expect(read.ok && read.refused).toEqual([{ line: 2, why: "delivery" }]);
  });

  it("is not a movements file without its movement, item code and quantity columns", () => {
    expect(readMovements("pincode,served\n122018,yes", STOCK, true)).toEqual({ ok: false, reason: "header" });
  });
});

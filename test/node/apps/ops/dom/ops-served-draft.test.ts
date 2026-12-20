// The Served tab's rules (apps/ops/src/areas/served-draft.ts): only what moved is sent, a save that serves a pincode
// with people waiting is a launch, and a file shows only what it would change.

import { describe, expect, it } from "vitest";
import type { ServedPincode } from "../../../../../apps/ops/src/api.ts";
import { afterTold } from "../../../../../apps/ops/src/areas/cities-waiting.ts";
import {
  afterSave,
  badNeighbourhoods,
  changesIn,
  chosenServed,
  fileChanges,
  fileDraft,
  fileNeighbourhoodsRefused,
  launchesIn,
  readUpload,
  rowOf,
  rowSince,
  servesLater,
} from "../../../../../apps/ops/src/areas/served-draft.ts";

const TODAY = "2027-09-22";

function pincode(code: string, rest: Partial<ServedPincode> = {}): ServedPincode {
  return {
    pincode: code,
    area: "Bandra West",
    neighbourhoods: [],
    city: "Mumbai",
    served: false,
    launch_on: null,
    waiting: 0,
    to_alert: 0,
    paused_until: null,
    deletable: false,
    ...rest,
  };
}

const BANDRA = pincode("400050", { waiting: 3, to_alert: 2 });
const KHAR = pincode("400052", { area: "Khar", served: true, launch_on: "2027-01-01" });

describe("the Served tab", () => {
  it("sends only what moved, and a renamed area only once its name is trimmed and different", () => {
    const held = [BANDRA, KHAR];
    expect(changesIn(held, { "400052": rowOf(KHAR) })).toEqual([]);
    expect(changesIn(held, { "400052": { ...rowOf(KHAR), area: " Khar " } })).toEqual([]);
    expect(changesIn(held, { "400052": { ...rowOf(KHAR), area: "Khar Road" } })).toEqual([
      { pincode: "400052", served: true, launch_on: "2027-01-01", area: "Khar Road" },
    ]);
  });

  // Names the API refuses closed the drawer, lost what was typed, and said the pincode was unknown.
  it("says a pincode's neighbourhoods the API would refuse before a save, by its pincode", () => {
    expect(badNeighbourhoods("122018", "Sohna Road; Golf Course Extension Road\nMalibu Town")).toBeNull();
    expect(badNeighbourhoods("122018", null)).toBeNull();
    for (const typed of [
      "S",
      "Sector 45/46",
      "Sohna Road; Sohna Road",
      Array.from({ length: 13 }, (_, at) => `Sector ${String(at + 10)}`).join("; "),
    ]) {
      expect(badNeighbourhoods("122018", typed), typed).toContain("122018");
    }
    const file = [
      { pincode: "122011", served: true, launch_on: null, city: "", area: "", neighbourhoods: "Golf Course Road" },
      { pincode: "122018", served: true, launch_on: null, city: "", area: "", neighbourhoods: "Sector 45/46" },
    ];
    expect(fileNeighbourhoodsRefused(file)).toContain("122018");
    expect(fileNeighbourhoodsRefused(file.slice(0, 1))).toBeNull();
  });

  // The names typed, split by semicolons, go out only when they differ from those held (ADR 0347).
  it("sends a pincode's neighbourhoods as names, once they differ from those it holds", () => {
    const named = pincode("400050", { neighbourhoods: ["Bandra West"] });
    const typed = { ...rowOf(named), neighbourhoods: " Bandra West ;  ; Carter Road " };
    expect(changesIn([named], { "400050": typed })).toEqual([
      { pincode: "400050", served: false, launch_on: null, neighbourhoods: ["Bandra West", "Carter Road"] },
    ]);
    expect(changesIn([named], { "400050": { ...rowOf(named), neighbourhoods: "Bandra West; " } })).toEqual([]);
  });

  it("treats serving a pincode with people to tell as a launch, and tells them only once", () => {
    const held = [BANDRA, KHAR];
    const changes = changesIn(held, chosenServed(held, new Set(["400050", "400052"]), true));
    expect(changes.map((change) => change.pincode)).toEqual(["400050"]);
    expect(launchesIn(held, changes)).toEqual([BANDRA]);

    const saved = afterSave(held, changes);
    expect(saved[0]).toMatchObject({ served: true, to_alert: 0, waiting: 3 });
    expect(launchesIn(saved, changesIn(saved, chosenServed(saved, new Set(["400050"]), true)))).toEqual([]);
  });

  it("launches a pincode nobody waits in where people gave its city alone, until they are told", () => {
    const quiet = pincode("400053", { area: "Andheri West" });
    const changes = changesIn([quiet, KHAR], chosenServed([quiet, KHAR], new Set(["400053"]), true));
    const waiting = [
      { city: "Mumbai", waiting: 4, to_alert: 3 },
      { city: "Jaipur", waiting: 2, to_alert: 2 },
    ];
    expect(launchesIn([quiet, KHAR], changes, waiting)).toEqual([quiet]);
    const told = afterTold(waiting, ["Mumbai"]);
    expect(told).toEqual([{ city: "Mumbai", waiting: 1, to_alert: 0 }, waiting[1]]);
    expect(launchesIn([quiet, KHAR], changes, told)).toEqual([]);
  });

  it("serves or stops only the pincodes chosen", () => {
    const held = [BANDRA, KHAR];
    expect(changesIn(held, chosenServed(held, new Set(["400052"]), false))).toEqual([
      { pincode: "400052", served: false, launch_on: "2027-01-01" },
    ]);
  });

  it("refuses to serve from a day still to come, but leaves a held future date alone", () => {
    const later = { pincode: "400050", served: true, launch_on: "2027-10-01" };
    expect(servesLater([BANDRA], later, TODAY)).toBe(true);
    expect(servesLater([BANDRA], { ...later, launch_on: TODAY }, TODAY)).toBe(false);
    const heldLater = pincode("400050", { served: true, launch_on: "2027-10-01" });
    expect(servesLater([heldLater], later, TODAY)).toBe(false);
  });

  it("shows a file’s changes only for pincodes we hold that it would change, and saves them as they read", () => {
    const held = [BANDRA, KHAR];
    const rows = fileChanges(held, [
      { pincode: "400050", served: true, launch_on: null, city: "", area: "", neighbourhoods: null },
      { pincode: "400052", served: true, launch_on: "2027-01-01", city: "", area: "", neighbourhoods: null },
      { pincode: "110001", served: true, launch_on: null, city: "", area: "", neighbourhoods: null },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ pincode: BANDRA, now: { served: false }, file: { served: true } });
    expect(changesIn(held, fileDraft(held, rows))).toEqual([{ pincode: "400050", served: true, launch_on: null }]);
  });

  it("sends a colleague’s change since as it now stands, each part left as it was read, and what was typed over it", () => {
    const read = pincode("400050", { neighbourhoods: ["Carter Road"] });
    const now = { ...read, area: "Bandra", served: true, launch_on: "2027-09-01", neighbourhoods: ["Pali Hill"] };
    const typed = { served: true, launch_on: "2027-09-20", area: "Bandra W", neighbourhoods: "Bandstand" };
    const saved = (changed: Partial<typeof typed>) =>
      changesIn([now], { "400050": rowSince({ ...rowOf(read), ...changed }, read, [now]) });
    const standing = { pincode: "400050", served: true, launch_on: "2027-09-01" };

    expect(saved({})).toEqual([]);
    expect(saved({ served: true })).toEqual([]);
    expect(saved({ launch_on: typed.launch_on })).toEqual([{ ...standing, launch_on: typed.launch_on }]);
    expect(saved({ area: typed.area })).toEqual([{ ...standing, area: typed.area }]);
    expect(saved({ neighbourhoods: typed.neighbourhoods })).toEqual([{ ...standing, neighbourhoods: ["Bandstand"] }]);

    const file = { pincode: read, now: rowOf(read), file: { ...rowOf(read), launch_on: typed.launch_on } };
    expect(changesIn([now], fileDraft([now], [file]))).toEqual([{ ...standing, launch_on: typed.launch_on }]);
    // One a colleague has deleted since is sent nothing.
    expect(changesIn([KHAR], fileDraft([KHAR], [file]))).toEqual([]);
  });

  it("adds first a file's pincodes we do not hold that name a city, and leaves out one that names none", () => {
    const lines = [
      { pincode: "400050", served: true, launch_on: null, city: "Mumbai", area: "", neighbourhoods: null },
      { pincode: "411001", served: true, launch_on: null, city: "Pune", area: "Camp", neighbourhoods: null },
      { pincode: "110001", served: true, launch_on: null, city: "", area: "", neighbourhoods: null },
    ];
    const read = readUpload([BANDRA], lines);
    expect(read.adds.map((each) => each.pincode)).toEqual(["411001"]);
    expect(read.rows.map((each) => each.pincode.pincode)).toEqual(["400050"]);
    expect(read).toMatchObject({ step: "read", lines, said: null });
  });
});

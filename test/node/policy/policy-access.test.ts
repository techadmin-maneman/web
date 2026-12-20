// Where access reaches in the ops console (src/policy/access.ts, src/policy/decide.ts): a place taken in by a wider one,
// and the cities a caller's roles reach, where NCR is a zone of five cities.

import { describe, expect, it } from "vitest";
import {
  NATIONAL,
  narrowedTo,
  reachesCity,
  takesIn,
  type CallerAccess,
  type Place,
} from "../../../src/policy/access.ts";
import { reached, seen, seesClients } from "../../../src/policy/decide.ts";
import type { HeldRole } from "../../../src/policy/roles.ts";

const ZONES: ReadonlyMap<string, string> = new Map([
  ["Delhi", "NCR"],
  ["Gurgaon", "NCR"],
  ["Noida", "NCR"],
  ["Ghaziabad", "NCR"],
  ["Faridabad", "NCR"],
  ["Mumbai", "West"],
]);

const NCR: Place = { geography: "zone", name: "NCR" };
const WEST: Place = { geography: "zone", name: "West" };
const DELHI: Place = { geography: "city", name: "Delhi" };
const NOIDA: Place = { geography: "city", name: "Noida" };
const MUMBAI: Place = { geography: "city", name: "Mumbai" };
const PUNE: Place = { geography: "city", name: "Pune" };

type Level = "view" | "act" | "manage";

/** A role reaching Clients & Care, or another area, at a level, given at a place. */
const care = (level: Level, place: Place): HeldRole => ({ levels: { clients_care: level }, place });
const money = (level: Level, place: Place): HeldRole => ({ levels: { money: level }, place });

const person = (...roles: HeldRole[]): CallerAccess => ({
  enforced: true,
  caller: { kind: "person", active: true },
  zoneOf: ZONES,
  roles,
});

const careNeed = (level: Level) => ({ level, area: "clients_care", ownPlaces: true }) as const;

const citiesOf = (access: CallerAccess, level: Level = "view") => {
  const reach = reached(access, careNeed(level));
  return reach.kind === "everywhere" ? "everywhere" : [...reach.cities].sort();
};

describe("a place", () => {
  it("is taken in nationally, by its own zone, or by itself", () => {
    expect(takesIn(NATIONAL, DELHI, ZONES)).toBe(true);
    expect(takesIn(NATIONAL, NCR, ZONES)).toBe(true);
    expect(takesIn(NCR, DELHI, ZONES)).toBe(true);
    expect(takesIn(NCR, NCR, ZONES)).toBe(true);
    expect(takesIn(DELHI, DELHI, ZONES)).toBe(true);
  });

  it("is not taken in by a smaller place, another zone, or another city", () => {
    expect(takesIn(NCR, NATIONAL, ZONES)).toBe(false);
    expect(takesIn(DELHI, NCR, ZONES)).toBe(false);
    expect(takesIn(WEST, DELHI, ZONES)).toBe(false);
    expect(takesIn(DELHI, NOIDA, ZONES)).toBe(false);
    // A city in no zone is reached only nationally or by its own name.
    expect(takesIn(NCR, PUNE, ZONES)).toBe(false);
  });
});

describe("the places a caller reaches", () => {
  it("are everywhere for a role given nationally, and for anyone while the list is not enforced", () => {
    expect(citiesOf(person(care("act", NATIONAL)))).toBe("everywhere");
    expect(reached({ ...person(), enforced: false }, careNeed("manage"))).toEqual({ kind: "everywhere" });
  });

  it("are a zone's cities and each city a role is given in, in the area at the level or above", () => {
    const lead = person(care("view", NCR), care("manage", PUNE), money("manage", MUMBAI));
    expect(citiesOf(lead)).toEqual(["Delhi", "Faridabad", "Ghaziabad", "Gurgaon", "Noida", "Pune"]);
    expect(citiesOf(lead, "act")).toEqual(["Pune"]);
  });

  it("are none for a person switched off, or a service token not on the list", () => {
    const off: CallerAccess = { ...person(care("view", DELHI)), caller: { kind: "person", active: false } };
    expect(citiesOf(off)).toEqual([]);
    expect(citiesOf({ ...person(), caller: { kind: "service", allowed: false } })).toEqual([]);
    expect(citiesOf({ ...person(), caller: { kind: "service", allowed: true } })).toBe("everywhere");
  });

  it("take in a record in one of their cities, and one in no city only everywhere", () => {
    const delhi = reached(person(care("view", DELHI)), careNeed("view"));
    expect(reachesCity(delhi, "Delhi")).toBe(true);
    expect(reachesCity(delhi, "Noida")).toBe(false);
    expect(reachesCity(delhi, null)).toBe(false);
    expect(reachesCity({ kind: "everywhere" }, null)).toBe(true);
  });
});

describe("the cities the console offers a caller to narrow to", () => {
  const seenBy = (access: CallerAccess) => {
    const reach = seen(access);
    return reach.kind === "everywhere" ? "everywhere" : [...reach.cities].sort();
  };

  it("are a city manager's one city, and a zone's every city of the zone, in any area", () => {
    expect(seenBy(person({ levels: { dispatch: "manage" }, place: DELHI }))).toEqual(["Delhi"]);
    expect(seenBy(person(money("view", NCR), care("act", MUMBAI)))).toEqual([
      "Delhi",
      "Faridabad",
      "Ghaziabad",
      "Gurgaon",
      "Mumbai",
      "Noida",
    ]);
  });

  it("are everywhere where any role is given nationally", () => {
    expect(
      seenBy(person({ levels: { dispatch: "view" }, place: DELHI }, { levels: { growth: "view" }, place: NATIONAL })),
    ).toBe("everywhere");
  });

  it("narrow a reach to the one city asked, never past it", () => {
    const ncr = seen(person(money("view", NCR)));
    expect(narrowedTo(ncr, "Delhi")).toEqual({ kind: "cities", cities: new Set(["Delhi"]) });
    expect(narrowedTo(ncr, "Mumbai")).toEqual({ kind: "cities", cities: new Set() });
    expect(narrowedTo(ncr, undefined)).toBe(ncr);
    expect(narrowedTo({ kind: "everywhere" }, "Pune")).toEqual({ kind: "cities", cities: new Set(["Pune"]) });
  });
});

describe("the cities a caller sees clients in", () => {
  const leadsIn = (place: Place, clients: Level = "view"): HeldRole => ({
    levels: { growth: "act", clients_care: clients },
    place,
  });
  const seenBy = (...roles: HeldRole[]) => seesClients(person(...roles));

  it("are none by a role that follows up leads and only views Clients & Care", () => {
    expect(seenBy(leadsIn(NATIONAL))).toEqual({ kind: "cities", cities: new Set() });
  });

  it("are those of every other role that views Clients & Care, or of one that works in both", () => {
    expect(seenBy(leadsIn(NATIONAL), care("view", DELHI))).toEqual({ kind: "cities", cities: new Set(["Delhi"]) });
    expect(seenBy(leadsIn(NATIONAL, "act"))).toEqual({ kind: "everywhere" });
  });

  it("are all of them while the list is not enforced", () => {
    expect(seesClients({ ...person(leadsIn(NATIONAL)), enforced: false })).toEqual({ kind: "everywhere" });
  });
});

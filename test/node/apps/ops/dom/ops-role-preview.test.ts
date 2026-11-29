// What a person's roles let them see (apps/ops/src/lib/role-preview.ts): the sections and Settings groups each role
// opens at each place, the money there, and what a role given or taken back adds or takes away, worked out as the API
// will decide once roles do (src/policy/roles.ts).

import { describe, expect, it } from "vitest";
import type { RolesBook } from "../../../../../apps/ops/src/api.ts";
import {
  changeOf,
  heldRoles,
  lossesOf,
  settingsSaid,
  sightAt,
  sightsOf,
} from "../../../../../apps/ops/src/lib/role-preview.ts";
import { NATIONAL } from "../../../../../src/policy/access.ts";
import { BUILT_IN_ROLES } from "../../../../../src/policy/roles.ts";

const BOOK: RolesBook = {
  built_in: Object.entries(BUILT_IN_ROLES).map(([key, role]) => ({ key, name: role.name, levels: role.levels })),
  custom: [
    { id: "night", name: "Night desk", levels: { dispatch: "act" } },
    { id: "team", name: "Team desk", levels: { settings_team: "view" } },
    { id: "till", name: "Till", levels: { money: "view" } },
  ],
  held: [],
  model: "grants",
  roles_since: null,
};

const GURGAON = { geography: "city", name: "Gurgaon" } as const;
const ZONE_OF = new Map([
  ["Gurgaon", "NCR"],
  ["Pune", "West"],
]);
const PUNE = { geography: "city", name: "Pune" } as const;

const given = (role: string, geography: "national" | "zone" | "city" = "national", place: string | null = null) => ({
  role,
  geography,
  place,
});

describe("what a person's roles let them see", () => {
  it("opens a Viewer's sections nationally, with no money, and only the Settings pages kept in their areas", () => {
    const sight = sightAt(heldRoles(BOOK, [given("viewer")]), NATIONAL, ZONE_OF);
    expect(sight.entries).toEqual(expect.arrayContaining(["today", "tasks", "dispatch", "clients", "inventory"]));
    expect(sight.entries).not.toContain("money");
    // Areas and Words are Growth's, and the Care team Clients and Care's.
    expect(settingsSaid(sight.settings)).toEqual(
      expect.arrayContaining([{ tab: "areas" }, { tab: "words" }, { tab: "care-team" }]),
    );
    expect(settingsSaid(sight.settings)).not.toContainEqual({ group: "business" });
    expect(sight.money).toBeNull();
  });

  it("opens a City manager's work and money in their city alone, and no Reports, which hold no place", () => {
    const roles = heldRoles(BOOK, [given("city_manager", "city", "Gurgaon")]);
    const inCity = sightAt(roles, GURGAON, ZONE_OF);
    expect(inCity.entries).toEqual(expect.arrayContaining(["dispatch", "clients", "money"]));
    expect(inCity.entries).not.toContain("reports");
    // Their city's Business, Scheduling and Visits; Targets alone reads every place at once (ADR 0337).
    expect(settingsSaid(inCity.settings)).toEqual(
      expect.arrayContaining([{ group: "scheduling" }, { group: "visits" }, { group: "prices" }]),
    );
    expect(settingsSaid(inCity.settings)).not.toContainEqual({ group: "business" });
    expect(inCity.money).toBe("manage");
    expect(sightAt(roles, NATIONAL, ZONE_OF).entries).not.toContain("dispatch");
  });

  it("opens Finance's Settings · Prices and Money, and Settings · Inventory for its purchase-order rules", () => {
    const sight = sightAt(heldRoles(BOOK, [given("finance")]), NATIONAL, ZONE_OF);
    expect(settingsSaid(sight.settings)).toEqual(expect.arrayContaining([{ group: "prices" }, { tab: "purchasing" }]));
    expect(sight.entries).toContain("money");
    expect(sight.money).toBe("manage");
  });

  it("says, at a narrower place, only what it adds to the places wider than it", () => {
    const roles = heldRoles(BOOK, [given("supply_chain"), given("city_manager", "city", "Gurgaon")]);
    const [national, city] = sightsOf(roles, ZONE_OF);
    expect(national?.place).toEqual(NATIONAL);
    expect(national?.entries).toContain("inventory");
    expect(national?.money).toBeNull();
    expect(city?.place).toEqual(GURGAON);
    // Supply chain already views Dispatch nationally.
    expect(city?.entries).toEqual(expect.arrayContaining(["clients", "money"]));
    expect(city?.entries).not.toContain("dispatch");
    expect(city?.entries).not.toContain("inventory");
    expect(city?.money).toBe("manage");
  });

  it("reaches a zone's cities through a Zone manager's role", () => {
    const roles = heldRoles(BOOK, [given("zone_manager", "zone", "NCR")]);
    expect(sightAt(roles, GURGAON, ZONE_OF).money).toBe("manage");
    expect(sightAt(roles, { geography: "city", name: "Pune" }, ZONE_OF).money).toBeNull();
  });

  it("reads one of the business's own roles by its id", () => {
    const sight = sightAt(heldRoles(BOOK, [given("night")]), NATIONAL, ZONE_OF);
    expect(sight.entries).toContain("dispatch");
    expect(sight.entries).not.toContain("clients");
  });

  it("says what a role given adds, and what taking it back takes away", () => {
    const viewer = heldRoles(BOOK, [given("viewer")]);
    const withFinance = heldRoles(BOOK, [given("viewer"), given("finance")]);
    const giving = changeOf(viewer, withFinance, ZONE_OF);
    expect(giving.takes).toEqual([]);
    expect(giving.adds).toEqual([
      {
        place: NATIONAL,
        entries: ["money"],
        settings: expect.arrayContaining(["packages", "purchasing"]) as unknown,
        money: { was: null, now: "manage" },
      },
    ]);
    const taking = changeOf(withFinance, viewer, ZONE_OF);
    expect(taking.adds).toEqual([]);
    expect(taking.takes[0]?.entries).toEqual(["money"]);
    expect(taking.takes[0]?.money).toEqual({ was: "manage", now: null });
  });

  it("says a change of money's level alone, where nothing else opens", () => {
    const till = heldRoles(BOOK, [given("till", "city", "Gurgaon"), given("city_manager", "city", "Gurgaon")]);
    const tillOnly = heldRoles(BOOK, [given("till", "city", "Gurgaon")]);
    const { adds } = changeOf(tillOnly, till, ZONE_OF);
    expect(adds.find((change) => change.place.geography === "city")?.money).toEqual({ was: "view", now: "manage" });
  });

  it("keeps a city outside a zone they hold as a place of its own", () => {
    const roles = heldRoles(BOOK, [given("zone_manager", "zone", "NCR"), given("city_manager", "city", "Pune")]);
    const sights = sightsOf(roles, ZONE_OF);
    const pune = sights.find((each) => each.place.geography === "city");
    expect(pune?.place).toEqual(PUNE);
    expect(pune?.entries).toEqual(expect.arrayContaining(["dispatch", "money"]));
    expect(pune?.money).toBe("manage");
  });

  it("opens a read of everywhere at once only through a role given nationally", () => {
    // Activity, under Reports, reads every place's actions: a role at a city does not open it.
    const atCity = sightAt(heldRoles(BOOK, [given("team", "city", "Gurgaon")]), GURGAON, ZONE_OF);
    expect(atCity.entries).not.toContain("reports");
    const national = sightAt(heldRoles(BOOK, [given("team")]), NATIONAL, ZONE_OF);
    expect(national.entries).toContain("reports");
  });

  it("opens nothing for nobody's roles", () => {
    expect(sightsOf([], ZONE_OF)).toEqual([]);
  });

  it("says, at the switch, each area a grant reached where the roles kept give less, and what they give", () => {
    const financeView = [{ department: "finance", level: "view", place: NATIONAL }] as const;
    expect(lossesOf(financeView, heldRoles(BOOK, [given("viewer")]), ZONE_OF)).toEqual([
      { place: NATIONAL, lost: [{ area: "money", was: "view", now: null }] },
    ]);
    const lead = [{ department: "operations", level: "manage", place: GURGAON }] as const;
    const asManager = heldRoles(BOOK, [given("city_manager", "city", "Gurgaon")]);
    expect(lossesOf(lead, asManager, ZONE_OF)).toEqual([
      { place: GURGAON, lost: [{ area: "supply_chain", was: "manage", now: "act" }] },
    ]);
    expect(lossesOf(financeView, heldRoles(BOOK, [given("finance")]), ZONE_OF)).toEqual([]);
  });
});

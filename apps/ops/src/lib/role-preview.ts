// What a person's roles let them open, worked out as the API will once roles decide (docs/decisions/0335-roles.md):
// each section of the navigation and each page of Settings, at each place they hold a role, and the money they see.
// Staff shows it on a person's record, and before a role is given or taken back, as what that adds or takes away.

import {
  LEVELS,
  NATIONAL,
  takesIn,
  type Grant,
  type Level,
  type Place,
  type ZoneOfCity,
} from "@rules/policy/access.ts";
import { DEPARTMENT_AREAS } from "@rules/policy/decide.ts";
import { AREAS, SETTING_AREAS, type Area } from "@rules/policy/areas.ts";
import { ROUTE_NEEDS, SIGNED_IN } from "@rules/policy/console-routes.ts";
import { BY_RULE, OWN_AREAS, ROUTE_AREAS } from "@rules/policy/route-areas.ts";
import { rolesAllow, type HeldRole, type RoleLevels } from "@rules/policy/roles.ts";
import type { RolesBook, StaffList } from "../api.ts";
import {
  NAV,
  SETTINGS_GROUPS,
  SETTINGS_PAGES,
  sectionOf,
  type NavKey,
  type SettingsGroup,
  type SettingsPage,
  type SettingsTab,
} from "../route.ts";
import { RULE_GROUPS } from "../settings/rule-groups.ts";

type HeldRow = RolesBook["held"][number];

/** What a person opens at one place: the navigation's entries and Settings' pages, in their order. */
export interface Sight {
  readonly entries: readonly NavKey[];
  readonly settings: readonly SettingsTab[];
  /** Their level in Money there; null for none. */
  readonly money: Level | null;
}

/** One of a person's places, and what they open there beyond what they open at the places wider than it. */
export interface PlaceSight extends Sight {
  readonly place: Place;
}

const placeOfRow = (row: Pick<HeldRow, "geography" | "place">): Place =>
  row.geography === "national" || row.place === null ? NATIONAL : { geography: row.geography, name: row.place };

/** A role's levels by its key or id; empty for one no longer in the book. */
function levelsOf(book: RolesBook, role: string): RoleLevels {
  const found = book.built_in.find((each) => each.key === role) ?? book.custom.find((each) => each.id === role);
  return found?.levels ?? {};
}

export const roleName = (book: RolesBook, role: string): string =>
  (book.built_in.find((each) => each.key === role) ?? book.custom.find((each) => each.id === role))?.name ?? role;

export const heldRoles = (book: RolesBook, rows: readonly Pick<HeldRow, "role" | "geography" | "place">[]) =>
  rows.map((row): HeldRole => ({ levels: levelsOf(book, row.role), place: placeOfRow(row) }));

export function zonesOfCities(zones: StaffList["zones"]): ZoneOfCity {
  return new Map(zones.flatMap((zone) => zone.cities.map((city) => [city, zone.name] as const)));
}

/**
 * What a read asks, as ROUTE_NEEDS lists it: its level, and whether it reads everywhere at once and so wants a role
 * given nationally (ADR 0334 keeps those reads national). View, anywhere, for one anyone signed in may make.
 */
function needOfRead(read: string): { readonly level: Level; readonly national: boolean } {
  const need = ROUTE_NEEDS[read];
  if (need === undefined || need === SIGNED_IN) return { level: "view", national: false };
  return { level: need.level, national: need.ownPlaces !== true };
}

/** The areas a page of rules reads: each of its rules'. */
const ruleAreas = (page: SettingsPage): Area[] =>
  "rules" in page
    ? RULE_GROUPS.filter((group) => (page.rules as readonly string[]).includes(group.id)).flatMap((group) =>
        group.rules.map((rule) => SETTING_AREAS[rule]),
      )
    : [];

/** Where roles are asked: a place, and the zone each city is in. */
interface At {
  readonly where: Place;
  readonly zoneOf: ZoneOfCity;
}

/** The areas a read is made in: its own, a page of rules' own, or any; null for one anyone signed in may make. */
function areasOfRead(read: string, rules: readonly Area[]): readonly Area[] | null {
  const area = ROUTE_AREAS[read];
  if (area === undefined) return null;
  if (area === OWN_AREAS) return AREAS;
  return area === BY_RULE ? rules : [area];
}

/** Whether the roles open a page that opens with this read, at the place. */
function opens(roles: readonly HeldRole[], read: string, rules: readonly Area[], at: At): boolean {
  const areas = areasOfRead(read, rules);
  const { level, national } = needOfRead(read);
  const where = national ? NATIONAL : at.where;
  return areas === null || areas.some((area) => rolesAllow(roles, { area, level, where, zoneOf: at.zoneOf }));
}

function moneyAt(roles: readonly HeldRole[], at: At): Level | null {
  return [...LEVELS].reverse().find((level) => rolesAllow(roles, { area: "money", level, ...at })) ?? null;
}

export function sightAt(roles: readonly HeldRole[], where: Place, zoneOf: ZoneOfCity): Sight {
  const at = { where, zoneOf };
  const entries = NAV.filter((entry) => entry.pages.some((page) => opens(roles, sectionOf(page).reads, [], at))).map(
    (entry) => entry.entry,
  );
  const settings = SETTINGS_PAGES.filter((page) => opens(roles, page.reads, ruleAreas(page), at)).map(
    (page) => page.tab,
  );
  return { entries, settings, money: moneyAt(roles, at) };
}

/** A group of Settings, all its pages open, or one page of a group only partly open. */
type SettingsSaid = { readonly group: SettingsGroup } | { readonly tab: SettingsTab };

/** Settings' pages as said: a group where every page of it is among them, its pages one by one where some are. */
export function settingsSaid(tabs: readonly SettingsTab[]): SettingsSaid[] {
  return SETTINGS_GROUPS.flatMap((group): SettingsSaid[] => {
    const pages = SETTINGS_PAGES.filter((page) => page.group === group).map((page) => page.tab);
    const among = pages.filter((tab) => tabs.includes(tab));
    if (among.length === 0) return [];
    return among.length === pages.length ? [{ group }] : among.map((tab) => ({ tab }));
  });
}

const WIDTH: Readonly<Record<Place["geography"], number>> = { national: 0, zone: 1, city: 2 };

const placeKey = (place: Place): string =>
  place.geography === "national" ? "national" : `${place.geography}:${place.name}`;

/** The places the roles are held at, widest first, each once. */
function placesOf(roles: readonly HeldRole[]): Place[] {
  const byKey = new Map(roles.map((role) => [placeKey(role.place), role.place] as const));
  return [...byKey.values()].sort(
    (one, other) => WIDTH[one.geography] - WIDTH[other.geography] || placeKey(one).localeCompare(placeKey(other)),
  );
}

/** The others of the places that hold this one: national for any, a zone for its cities. */
const widerThan = <Each extends { readonly place: Place }>(each: Each, all: readonly Each[], zoneOf: ZoneOfCity) =>
  all.filter((other) => placeKey(other.place) !== placeKey(each.place) && takesIn(other.place, each.place, zoneOf));

/** What the roles open at each place they are held, less what a place holding it already opens. */
export function sightsOf(roles: readonly HeldRole[], zoneOf: ZoneOfCity): PlaceSight[] {
  const sights = placesOf(roles).map((place) => ({ place, ...sightAt(roles, place, zoneOf) }));
  return sights.map((sight) => {
    const wider = widerThan(sight, sights, zoneOf);
    return {
      place: sight.place,
      entries: sight.entries.filter((entry) => !wider.some((each) => each.entries.includes(entry))),
      settings: sight.settings.filter((tab) => !wider.some((each) => each.settings.includes(tab))),
      money: wider.some((each) => each.money === sight.money) ? null : sight.money,
    };
  });
}

/** Money at a place before a change and after it. */
interface MoneyMove {
  readonly was: Level | null;
  readonly now: Level | null;
}

/** What one place gains or loses: entries, Settings pages, and its level in Money where that moves. */
export interface PlaceChange {
  readonly place: Place;
  readonly entries: readonly NavKey[];
  readonly settings: readonly SettingsTab[];
  readonly money: MoneyMove | null;
}

const rank = (level: Level | null): number => (level === null ? -1 : LEVELS.indexOf(level));

const sameMove = (one: MoneyMove | null, other: MoneyMove | null) =>
  one !== null && other !== null && one.was === other.was && one.now === other.now;

/** One side of a change at each place: what `to` opens that `from` does not, and money where it moves that way. */
function gained(from: readonly Sight[], to: readonly Sight[], places: readonly Place[], up: boolean): PlaceChange[] {
  return places.map((place, at) => {
    const was = from[at];
    const now = to[at];
    const money = { was: was?.money ?? null, now: now?.money ?? null };
    const moved = up ? rank(money.now) > rank(money.was) : rank(money.now) < rank(money.was);
    return {
      place,
      entries: (up ? now : was)?.entries.filter((entry) => !(up ? was : now)?.entries.includes(entry)) ?? [],
      settings: (up ? now : was)?.settings.filter((tab) => !(up ? was : now)?.settings.includes(tab)) ?? [],
      money: moved ? money : null,
    };
  });
}

/** The changes, each place's less what a place holding it already says, and none that says nothing. */
function narrowed(changes: readonly PlaceChange[], zoneOf: ZoneOfCity): PlaceChange[] {
  return changes
    .map((change) => {
      const wider = widerThan(change, changes, zoneOf);
      return {
        place: change.place,
        entries: change.entries.filter((entry) => !wider.some((each) => each.entries.includes(entry))),
        settings: change.settings.filter((tab) => !wider.some((each) => each.settings.includes(tab))),
        money: wider.some((each) => sameMove(each.money, change.money)) ? null : change.money,
      };
    })
    .filter((change) => change.entries.length > 0 || change.settings.length > 0 || change.money !== null);
}

/** What going from one set of roles to another adds and takes away, at each place either holds a role. */
export function changeOf(before: readonly HeldRole[], after: readonly HeldRole[], zoneOf: ZoneOfCity) {
  const places = placesOf([...before, ...after]);
  const was = places.map((place) => sightAt(before, place, zoneOf));
  const now = places.map((place) => sightAt(after, place, zoneOf));
  return {
    adds: narrowed(gained(was, now, places, true), zoneOf),
    takes: narrowed(gained(was, now, places, false), zoneOf),
  };
}

/** What a person's grants reach that their roles would not: each area, the grant's level and the roles' own, by place. */
export interface Loss {
  readonly place: Place;
  readonly lost: readonly { readonly area: Area; readonly was: Level; readonly now: Level | null }[];
}

/** At the switch, each area a grant's department works in (DEPARTMENT_AREAS) where the roles kept give less. */
export function lossesOf(grants: readonly Grant[], roles: readonly HeldRole[], zoneOf: ZoneOfCity): Loss[] {
  const byPlace = new Map<string, { place: Place; lost: { area: Area; was: Level; now: Level | null }[] }>();
  for (const grant of grants) {
    for (const area of DEPARTMENT_AREAS[grant.department]) {
      const at = { area, where: grant.place, zoneOf };
      if (rolesAllow(roles, { ...at, level: grant.level })) continue;
      const now = [...LEVELS].reverse().find((level) => rolesAllow(roles, { ...at, level })) ?? null;
      const key = placeKey(grant.place);
      const entry = byPlace.get(key) ?? { place: grant.place, lost: [] };
      if (!entry.lost.some((each) => each.area === area)) entry.lost.push({ area, was: grant.level, now });
      byPlace.set(key, entry);
    }
  }
  return [...byPlace.values()];
}

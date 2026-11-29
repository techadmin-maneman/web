// What a person's roles let them open, worked out as the API will once roles decide (docs/decisions/0335-roles.md):
// each section of the navigation and each group of Settings, at each place they hold a role, and the money they see.
// Staff shows it on a person's record, and before a role is given or taken back, as what that adds or takes away.

import { NATIONAL, type Level, type Place, type ZoneOfCity } from "@rules/policy/access.ts";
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

/** The level a read asks: what ROUTE_NEEDS lists, view for one anyone signed in may make. */
function levelOfRead(read: string): Level {
  const need = ROUTE_NEEDS[read];
  return need === undefined || need === SIGNED_IN ? "view" : need.level;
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
  const level = levelOfRead(read);
  return areas === null || areas.some((area) => rolesAllow(roles, { area, level, ...at }));
}

function moneyAt(roles: readonly HeldRole[], at: At): Level | null {
  const levels: readonly Level[] = ["manage", "act", "view"];
  return levels.find((level) => rolesAllow(roles, { area: "money", level, ...at })) ?? null;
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

/** What the roles open at each place they are held, less what a wider place of theirs already opens. */
export function sightsOf(roles: readonly HeldRole[], zoneOf: ZoneOfCity): PlaceSight[] {
  const places = placesOf(roles);
  return places.map((place) => {
    const sight = sightAt(roles, place, zoneOf);
    const wider = places
      .filter((other) => other !== place && WIDTH[other.geography] < WIDTH[place.geography])
      .filter((other) => other.geography === "national" || place.geography === "city")
      .map((other) => sightAt(roles, other, zoneOf));
    const seen = (pick: (each: Sight) => readonly string[], key: string) =>
      wider.some((each) => pick(each).includes(key));
    return {
      place,
      entries: sight.entries.filter((entry) => !seen((each) => each.entries, entry)),
      settings: sight.settings.filter((tab) => !seen((each) => each.settings, tab)),
      money: wider.some((each) => each.money === sight.money) ? null : sight.money,
    };
  });
}

/** Each entry and Settings page open at each place, as "city:Gurgaon|entry:money", to compare two sets of roles. */
function openings(roles: readonly HeldRole[], places: readonly Place[], zoneOf: ZoneOfCity): Set<string> {
  return new Set(
    places.flatMap((place) => {
      const sight = sightAt(roles, place, zoneOf);
      return [
        ...sight.entries.map((entry) => `${placeKey(place)}|entry:${entry}`),
        ...sight.settings.map((tab) => `${placeKey(place)}|settings:${tab}`),
      ];
    }),
  );
}

/** What one place gains or loses: entries and Settings pages. */
export interface PlaceChange {
  readonly place: Place;
  readonly entries: readonly NavKey[];
  readonly settings: readonly SettingsTab[];
}

function byPlace(keys: readonly string[], places: readonly Place[]): PlaceChange[] {
  return places
    .map((place) => {
      const mine = keys.filter((key) => key.startsWith(`${placeKey(place)}|`)).map((key) => key.split("|")[1] ?? "");
      return {
        place,
        entries: NAV.map((each) => each.entry).filter((entry) => mine.includes(`entry:${entry}`)),
        settings: SETTINGS_PAGES.map((page) => page.tab).filter((tab) => mine.includes(`settings:${tab}`)),
      };
    })
    .filter((change) => change.entries.length > 0 || change.settings.length > 0);
}

/** What going from one set of roles to another adds and takes away, at each place either holds a role. */
export function changeOf(before: readonly HeldRole[], after: readonly HeldRole[], zoneOf: ZoneOfCity) {
  const places = placesOf([...before, ...after]);
  const was = openings(before, places, zoneOf);
  const now = openings(after, places, zoneOf);
  return {
    adds: byPlace(
      [...now].filter((key) => !was.has(key)),
      places,
    ),
    takes: byPlace(
      [...was].filter((key) => !now.has(key)),
      places,
    ),
  };
}

// What the hair systems' pages say of each, put together from their own copy (../content/hair-systems.ts) and the
// range's table (../content/site/home.ts).

import { givesAway, hairSystemPage, hairSystems, type Detail, type HairSystem } from "../content/hair-systems.ts";
import { business, range } from "../content/site.ts";

export const hairSystemPath = (slug: HairSystem["slug"]): string => `/hair-systems/${slug}`;

/** "Mane Man Active". */
export const fullName = (system: HairSystem): string => `${business.name} ${system.name}`;

/** The rows of the range's table that a page's details give too, by their place in it. */
const BASE = 1;
const LASTS = 4;
const SERVICE_VISIT = 5;

/** The details, top to bottom. */
const DETAILS = [
  "base",
  "hairline",
  "knots",
  "rim",
  "density",
  "hair",
  "tied",
  "colour",
  "length",
  "wave",
  "weight",
] as const satisfies readonly Detail[];

interface Fact {
  readonly label: string;
  readonly value: string;
}

/** A hair system's answer in one of the range's rows. */
function fromRange(row: number, system: HairSystem): Fact {
  const found = range.rows[row];
  return { label: found?.label ?? "", value: found?.cells[hairSystems.indexOf(system)] ?? "" };
}

/** One hair system's details: its own, what all four have, and the range's. */
export function detailsOf(system: HairSystem): Fact[] {
  const base = fromRange(BASE, system);
  const own = { base: base.value, ...hairSystemPage.details.everyOne, ...system.details };
  const facts = DETAILS.flatMap((detail): Fact[] => {
    const value = own[detail];
    return value === undefined ? [] : [{ label: hairSystemPage.details.labels[detail], value }];
  });
  return [...facts, fromRange(LASTS, system), fromRange(SERVICE_VISIT, system)];
}

interface Row {
  readonly label: string;
  readonly cells: readonly string[];
}

/** The range's table, with the knots, the rim and the density after the base. */
export function rangeRows(): Row[] {
  const added = (["knots", "rim", "density"] as const).map((detail) => ({
    label: hairSystemPage.details.labels[detail],
    cells: hairSystems.map((system) => system.short[detail]),
  }));
  return [...range.rows.slice(0, BASE + 1), ...added, ...range.rows.slice(BASE + 1)];
}

/** The range's table with one hair system moved to the last column, against the other three. */
export function againstOthers(system: HairSystem): { columns: string[]; rows: Row[] } {
  const order = [...hairSystems.filter((each) => each !== system), system];
  return {
    columns: order.map((each) => each.name),
    rows: range.rows.map((row) => ({
      label: row.label,
      cells: order.map((each) => row.cells[hairSystems.indexOf(each)] ?? ""),
    })),
  };
}

/** What gives a poor hair system away, against one of ours; against them all, with no page's own lines. */
export function givesAwayRows(system?: HairSystem): Row[] {
  const { hairline, knots, hair, density, edge, fit } = givesAway;
  const lines = [
    hairline,
    { ...knots, ...system?.against.knots },
    hair,
    density,
    ...(system === undefined ? [] : [{ ...edge, ...system.against.edge }]),
    fit,
  ];
  return lines.map((line) => ({ label: line.label, cells: [line.poor, line.ours] }));
}

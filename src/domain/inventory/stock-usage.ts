// Usage against expected, and shrinkage (docs/decisions/0186-usage-and-shrinkage.md): over the last weeks, what each
// technician's visits were expected to use of each consumable, by the service's expected use, beside what they used;
// and for each place what left it, what of that was lost, counted short or written off, and how often its counts
// were right the first time. Hair systems are left out of usage: a fit takes one piece, which the piece step names.

import {
  countAccuracyPercent,
  kitFlagged,
  overPercent,
  shrinkagePercent,
  technicianFlagged,
  type StockUsage,
} from "../../policy/stock-usage.ts";
import { allPlaces, type Place, type PlaceKind } from "./stock-places.ts";
import { tierOf } from "../../config/visit-types.ts";
import { read, readAll } from "../../lib/read-all.ts";

interface ItemUsage {
  readonly code: string;
  readonly name: string;
  readonly unit: string;
  readonly expected: number;
  readonly used: number;
  readonly overPercent: number | null;
}

export interface TechnicianUsage {
  readonly technicianId: string;
  readonly name: string;
  readonly visits: number;
  /** Valued at each item's cost, so items of different units add up. */
  readonly expectedValue: number;
  readonly usedValue: number;
  readonly overPercent: number | null;
  readonly flagged: boolean;
  readonly items: ItemUsage[];
}

export interface PlaceLoss {
  readonly placeId: Place;
  readonly place: string;
  readonly kind: PlaceKind;
  readonly leftValue: number;
  readonly lostValue: number;
  readonly writeOffs: number;
  readonly shrinkagePercent: number | null;
  readonly countAccuracyPercent: number | null;
  readonly flagged: boolean;
}

type VisitRow = { technician_id: string; type: string; tier: string; visits: number };
type UseRow = { visit_type: string; tier: string; code: string; quantity: number };
type UsedRow = { technician_id: string; code: string; used: number };
type ExtraRow = UsedRow & { value: number };
type ItemRow = { code: string; name: string; unit: string; unit_cost: number; hair_system: number };

/**
 * What each technician used beyond what their visits record, as they said when they asked for more (./kit-requests.ts),
 * since `?1`. It shows as a count short in their kit, which is use and no loss.
 */
const extraUse = (db: D1Database, since: string) =>
  read<ExtraRow>(
    db
      .prepare(
        `SELECT r.technician_id, c.code, SUM(j.value ->> 'extra') AS used,
           SUM((j.value ->> 'extra') * c.unit_cost) AS value
         FROM kit_requests r INDEXED BY kit_requests_used_extra, json_each(r.items) j
           JOIN consumables c ON c.code = j.value ->> 'code'
         WHERE r.reason = 'used_extra' AND r.requested_at >= ?1 AND j.value ->> 'extra' > 0 GROUP BY 1, 2`,
      )
      .bind(since),
  );

/** Each technician in the places given (null for every place) with visits done since the day, their use beside expected. */
export async function usageAgainstExpected(
  db: D1Database,
  since: string,
  within: ReadonlySet<Place> | null,
  flags: StockUsage,
): Promise<TechnicianUsage[]> {
  const { visits, usage, used, extra, items, technicians } = await readAll(db, {
    visits: read<VisitRow>(
      db
        .prepare(
          `SELECT technician_id, type, ${tierOf("tier")} AS tier, COUNT(*) AS visits
         FROM appointments INDEXED BY appointments_done_visits
         WHERE status = 'completed' AND type IN ('first_fit', 'service', 'replacement') AND deleted_at IS NULL
           AND window_start >= ?1 AND technician_id IS NOT NULL GROUP BY 1, 2, 3`,
        )
        .bind(since),
    ),
    usage: read<UseRow>(db.prepare("SELECT visit_type, tier, consumable_code AS code, quantity FROM consumable_usage")),
    used: read<UsedRow>(
      db
        .prepare(
          `SELECT technician_id, consumable_code AS code, SUM(-quantity) AS used
         FROM stock_movements INDEXED BY stock_movements_used_by_day
         WHERE reason = 'used' AND created_at >= ?1 AND technician_id IS NOT NULL GROUP BY 1, 2`,
        )
        .bind(since),
    ),
    extra: extraUse(db, since),
    items: read<ItemRow>(
      db.prepare(
        `SELECT c.code, c.name, c.unit, c.unit_cost, h.code IS NOT NULL AS hair_system
       FROM consumables c LEFT JOIN hair_systems h ON h.code = c.code`,
      ),
    ),
    technicians: read<{ id: string; name: string }>(db.prepare("SELECT id, name FROM technicians")),
  });
  const itemOf = new Map(items.map((row) => [row.code, row]));
  const nameOf = new Map(technicians.map((row) => [row.id, row.name]));
  const counted = tally(
    visits,
    usage,
    [...used, ...extra].filter((row) => itemOf.get(row.code)?.hair_system !== 1),
  );
  return [...counted]
    .filter(([technician]) => within === null || within.has(technician))
    .map(([technicianId, tallied]) =>
      usageOf(technicianId, nameOf.get(technicianId) ?? technicianId, { tallied, itemOf, flags }),
    )
    .sort(
      (a, b) => Number(b.flagged) - Number(a.flagged) || (b.overPercent ?? -Infinity) - (a.overPercent ?? -Infinity),
    );
}

interface Tallied {
  visits: number;
  readonly expected: Map<string, number>;
  readonly used: Map<string, number>;
}

/** Each technician's visits, what they were expected to use of each code, and what they used. */
function tally(visits: readonly VisitRow[], uses: readonly UseRow[], used: readonly UsedRow[]): Map<string, Tallied> {
  const counted = new Map<string, Tallied>();
  const of = (technician: string): Tallied => {
    const found = counted.get(technician) ?? {
      visits: 0,
      expected: new Map<string, number>(),
      used: new Map<string, number>(),
    };
    counted.set(technician, found);
    return found;
  };
  for (const row of visits) {
    const technician = of(row.technician_id);
    technician.visits += row.visits;
    for (const use of uses.filter((each) => each.visit_type === row.type && each.tier === row.tier)) {
      technician.expected.set(use.code, (technician.expected.get(use.code) ?? 0) + use.quantity * row.visits);
    }
  }
  for (const row of used) {
    const technician = of(row.technician_id);
    technician.used.set(row.code, (technician.used.get(row.code) ?? 0) + row.used);
  }
  return counted;
}

/** One technician's tally, valued at cost and flagged, each item with how far it ran over. */
function usageOf(
  technicianId: string,
  name: string,
  { tallied, itemOf, flags }: { tallied: Tallied; itemOf: ReadonlyMap<string, ItemRow>; flags: StockUsage },
): TechnicianUsage {
  const valueOf = (amounts: ReadonlyMap<string, number>) =>
    [...amounts].reduce((total, [code, quantity]) => total + quantity * (itemOf.get(code)?.unit_cost ?? 0), 0);
  const expectedValue = valueOf(tallied.expected);
  const usedValue = valueOf(tallied.used);
  const over = overPercent(usedValue, expectedValue);
  const codes = [...new Set([...tallied.expected.keys(), ...tallied.used.keys()])];
  return {
    technicianId,
    name,
    visits: tallied.visits,
    expectedValue,
    usedValue,
    overPercent: over,
    flagged: technicianFlagged(over, tallied.visits, flags),
    items: codes
      .map((code) => ({
        code,
        name: itemOf.get(code)?.name ?? code,
        unit: itemOf.get(code)?.unit ?? "",
        expected: tallied.expected.get(code) ?? 0,
        used: tallied.used.get(code) ?? 0,
        overPercent: overPercent(tallied.used.get(code) ?? 0, tallied.expected.get(code) ?? 0),
      }))
      .sort((a, b) => (b.overPercent ?? -Infinity) - (a.overPercent ?? -Infinity)),
  };
}

type LeftRow = { place: string; reason: string; value: number; moves: number };
type CountedRow = { place_id: string; lines: number; right: number };

const valueOfAll = (rows: readonly { readonly value: number }[]): number =>
  rows.reduce((total, row) => total + row.value, 0);

/**
 * Each place in the places given (null for every place) that anything left since the instant, or that counted. A tool
 * lost or retired is its own record's, never a loss of stock.
 */
export async function shrinkage(
  db: D1Database,
  since: string,
  within: ReadonlySet<Place> | null,
  flags: StockUsage,
): Promise<PlaceLoss[]> {
  const { left, extra, counts } = await readAll(db, {
    left: read<LeftRow>(
      db
        .prepare(
          `SELECT COALESCE(m.place_id, m.technician_id, 'central') AS place, m.reason, SUM(-m.quantity * c.unit_cost) AS value,
           COUNT(*) AS moves
         FROM stock_movements m INDEXED BY stock_movements_latest
           JOIN consumables c ON c.code = m.consumable_code AND c.tool = 0
         WHERE m.created_at >= ?1 AND m.quantity < 0 GROUP BY 1, 2`,
        )
        .bind(since),
    ),
    extra: extraUse(db, since),
    counts: read<CountedRow>(
      db
        .prepare(
          `SELECT t.place_id, COUNT(*) AS lines, SUM(l.recounted IS NULL) AS right
         FROM count_tasks t INDEXED BY count_tasks_done JOIN count_lines l ON l.task_id = t.id
         WHERE t.state = 'done' AND t.done_at >= ?1 GROUP BY 1`,
        )
        .bind(since),
    ),
  });
  const leftRows = left;
  const countRows = counts;
  return (await allPlaces(db))
    .filter((place) => within === null || within.has(place.id))
    .flatMap((place): PlaceLoss[] => {
      const rows = leftRows.filter((row) => row.place === place.id);
      const counted = countRows.find((row) => row.place_id === place.id);
      if (rows.length === 0 && counted === undefined) return [];
      const leftValue = valueOfAll(rows);
      const lost = rows.filter((row) => row.reason === "counted" || row.reason === "written_off");
      const usedExtra = extra.filter((row) => row.technician_id === place.id);
      const lostValue = Math.max(valueOfAll(lost) - valueOfAll(usedExtra), 0);
      const writeOffs = rows.find((row) => row.reason === "written_off")?.moves ?? 0;
      return [
        {
          placeId: place.id,
          place: place.name,
          kind: place.kind,
          leftValue,
          lostValue,
          writeOffs,
          shrinkagePercent: shrinkagePercent(lostValue, leftValue),
          countAccuracyPercent: countAccuracyPercent(counted?.right ?? 0, counted?.lines ?? 0),
          flagged: kitFlagged(place.kind, writeOffs, flags),
        },
      ];
    })
    .sort((a, b) => Number(b.flagged) - Number(a.flagged) || (b.shrinkagePercent ?? -1) - (a.shrinkagePercent ?? -1));
}

// What is read to say what to send or order for the visits booked (docs/decisions/0451-what-to-send-or-order.md): what
// each place holds and what is on its way or on order, beside what the visits booked in the days ahead use; the working
// out is src/policy/stock-to-send.ts, and src/policy/stock-refills.ts for a place that is low. Only what is
// free to send is counted or offered, held or on its way (src/domain/inventory/free-stock.ts), and what expires inside
// those days only for the visits it is good for; a client's next fit asks for no piece but the one made for them. What a
// visit under way uses stays in its technician's kit until its use is recorded.

import { bookedAhead, statusIn, VISIT_LIVE, VISIT_UNDER_WAY } from "../../config/statuses.ts";
import { tierOf, type VisitType } from "../../config/visit-types.ts";
import { addDays, indiaDate } from "../../lib/india-time.ts";
import { read, readAll } from "../../lib/read-all.ts";
import type { Rows } from "../../lib/rows.ts";
import type { Coming, Standing, StockMove, Terms, Use } from "../../policy/stock-moves.ts";
import { stockRefills, type Refill } from "../../policy/stock-refills.ts";
import { cityOf } from "../../policy/stock-sources.ts";
import { workedOut } from "../../policy/stock-to-send.ts";
import type { Levels } from "../../policy/stock.ts";
import { visitCity } from "../clients/places.ts";
import { freeStock, freeUntil, isUnfit, KEPT, type Free } from "../inventory/free-stock.ts";
import { allPlaces, WAREHOUSE, type StockPlace } from "../inventory/stock-places.ts";
import { codedFits, FIT_COLUMNS, weeksAhead, type FitRow } from "./stock-demand.ts";

/** A fit no stock code is known for: its client has no hair profile, or one that no stock code is made to. */
interface Unmatched {
  readonly appointmentId: string;
  readonly personId: string;
  readonly type: VisitType;
  readonly startsAt: string;
  readonly city: string | null;
  readonly why: "no_profile" | "no_code";
}

/** An open order a move is on its way as. */
interface OpenOrder {
  readonly id: string;
  readonly number: number;
  readonly state: "drafted" | "approved" | "sent" | "part_received";
  readonly expectedOn: string | null;
  readonly draftedBy: string;
  readonly draftedAt: string;
}

export interface ToSend {
  readonly moves: readonly StockMove[];
  /** The last day looked ahead to: a transfer is of nothing that expires before it, but where its move says otherwise. */
  readonly last: string;
  /** What each place that is low or out is to be sent or have ordered, a tool's aside. */
  readonly refills: readonly Refill[];
  readonly places: readonly StockPlace[];
  /** The transfers and orders the moves are on their way as, by ID. */
  readonly sent: ReadonlyMap<string, { readonly at: string; readonly by: string }>;
  readonly orders: ReadonlyMap<string, OpenOrder>;
  readonly unmatched: readonly Unmatched[];
  readonly suppliers: ReadonlyMap<string, string>;
  /** Each item in use the visits need, by city. */
  readonly used: readonly { readonly code: string; readonly city: string | null }[];
}

type VisitUse = {
  day: string;
  code: string;
  quantity: number;
  city: string | null;
  technician_id: string | null;
  allotted: number;
};
type Fit = FitRow & { technician_id: string | null; allotted: number; own_pieces: number };
type Moving = Rows["stock_transfers"] & { kept: number };
type InUse = { code: string; place: string; quantity: number };
type Until = { code: string; place: string; until: string; quantity: number };
type Carried = { transfer_id: string; until: string; quantity: number };
type Item = { code: string; sku_size: number; tool: number } & Levels;
type OrderLine = {
  id: string;
  number: number;
  state: OpenOrder["state"];
  expected_on: string | null;
  drafted_by: string;
  drafted_at: string;
  supplier_id: string;
  place: string;
  code: string;
  quantity: number;
};

/** The columns of an open order's lines of stock, still to come, `o` the order; a custom order's are its client's. */
const ORDER_LINES = `SELECT o.id, o.number, o.state, o.expected_on, o.drafted_by, o.drafted_at, o.supplier_id,
    COALESCE(o.delivery_place_id, '${WAREHOUSE}') AS place, l.consumable_code AS code,
    SUM((l.quantity - l.received_quantity) * l.sku_size) AS quantity`;
const STILL_TO_COME = "l.custom_order_id IS NULL AND l.quantity > l.received_quantity";

/** What a transfer `t` still carries of lots unfit to use, as a kit's expired stock is handed back. */
const CARRIED_UNFIT = `MAX(0, COALESCE((SELECT -SUM(lm.quantity) FROM stock_movements m INDEXED BY stock_movements_latest
    CROSS JOIN stock_lot_moves lm ON lm.movement_id = m.id CROSS JOIN stock_lots l ON l.id = lm.lot_id
    WHERE m.created_at >= t.sent_at AND m.transfer_id = t.id AND ${isUnfit("l", "?1")}), 0))`;

/** What each transfer on its way carries of each last day from `?1` and before `?2`, less the pieces kept from anyone else. */
const CARRIED_UNTIL = `SELECT t.id AS transfer_id, l.expires_on AS until, -SUM(lm.quantity)
      - (SELECT COUNT(*) FROM stock_units u INDEXED BY stock_units_by_transfer JOIN stock_lots ul ON ul.id = u.lot_id
         WHERE u.transfer_id = t.id AND u.state = 'in_transit' AND ul.expires_on = l.expires_on AND ${KEPT}) AS quantity
    FROM stock_transfers t INDEXED BY stock_transfers_in_transit
    CROSS JOIN stock_movements m INDEXED BY stock_movements_latest ON m.created_at >= t.sent_at AND m.transfer_id = t.id
    CROSS JOIN stock_lot_moves lm ON lm.movement_id = m.id CROSS JOIN stock_lots l ON l.id = lm.lot_id
    WHERE t.state = 'in_transit' AND l.expires_on >= ?1 AND l.expires_on < ?2 AND l.recalled_at IS NULL
    GROUP BY t.id, l.expires_on`;

/** The pieces made for the visit's client and not yet fitted, held fit to use or still to come: their custom orders paid for. */
const OWN_PIECES = `(SELECT COUNT(*) FROM custom_orders k WHERE k.person_id = a.person_id AND k.state = 'paid'
    AND k.refunded_at IS NULL AND NOT EXISTS (SELECT 1 FROM stock_units u INDEXED BY stock_units_reserved
      LEFT JOIN stock_lots l ON l.id = u.lot_id
      WHERE u.custom_order_id = k.id AND (u.state NOT IN ('held', 'in_transit') OR ${isUnfit("l", "?3")})))`;

/** A client's soonest fits are left out, one for each piece made for them; `fits` in the order booked. */
function withoutOwnPieces(fits: readonly Fit[]): Fit[] {
  const seen = new Map<string, number>();
  return fits.filter((fit) => {
    const nth = seen.get(fit.person_id) ?? 0;
    seen.set(fit.person_id, nth + 1);
    return nth >= fit.own_pieces;
  });
}

const ALLOTTED = "(a.technician_id IS NOT NULL AND a.technician_draft = 0) AS allotted";

/**
 * A visit `a` begun, starting before `?1`, whose use is not recorded yet: of its hair patch, or of its consumables, as
 * a fit records the one a step before the other.
 */
const underWayFor = (
  use: "patch" | "consumables",
): string => `a.window_start < ?1 AND ${statusIn("a.status", VISIT_LIVE)} AND ${statusIn("a.status", VISIT_UNDER_WAY)}
    AND a.deleted_at IS NULL AND a.technician_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM stock_movements used WHERE used.appointment_id = a.id AND used.reason = 'used'
      AND used.consumable_code ${use === "patch" ? "IN" : "NOT IN"} (SELECT code FROM hair_systems))`;

/** What the visits under way use of the consumables, and the fits among them. */
const underWay = (db: D1Database, today: string, to: string) => ({
  using: read<InUse>(
    db
      .prepare(
        `SELECT u.consumable_code AS code, a.technician_id AS place, SUM(u.quantity) AS quantity FROM appointments a
         JOIN consumable_usage u ON u.visit_type = a.type AND u.tier = ${tierOf("a.tier")}
         WHERE ${underWayFor("consumables")} AND u.quantity > 0 GROUP BY 1, 2`,
      )
      .bind(to),
  ),
  fitting: read<Fit>(
    db
      .prepare(
        `SELECT ${FIT_COLUMNS}, a.technician_id, ${ALLOTTED}, ${OWN_PIECES} AS own_pieces FROM appointments a
         WHERE ${underWayFor("patch")} AND a.type IN ('first_fit', 'replacement') ORDER BY a.window_start`,
      )
      .bind(to, null, today),
  ),
});

const standing = (db: D1Database, today: string, days: number, last: string) => {
  const { from, to } = weeksAhead(today, days);
  return readAll(db, {
    used: read<VisitUse>(
      db
        .prepare(
          `SELECT date(a.window_start, '+330 minutes') AS day, u.consumable_code AS code, SUM(u.quantity) AS quantity,
             ${visitCity("a")} AS city, a.technician_id, ${ALLOTTED}
           FROM appointments a
           JOIN consumable_usage u ON u.visit_type = a.type AND u.tier = ${tierOf("a.tier")}
           WHERE ${bookedAhead("a")} AND u.quantity > 0 GROUP BY 1, 2, 4, 5, 6`,
        )
        .bind(from, to),
    ),
    fits: read<Fit>(
      db
        .prepare(
          `SELECT ${FIT_COLUMNS}, a.technician_id, ${ALLOTTED}, ${OWN_PIECES} AS own_pieces FROM appointments a
           WHERE ${bookedAhead("a")} AND a.type IN ('first_fit', 'replacement')
           ORDER BY a.window_start`,
        )
        .bind(from, to, today),
    ),
    ...underWay(db, today, to),
    held: read<Free>(freeStock(db, today)),
    until: read<Until>(freeUntil(db, today, last)),
    carried: read<Carried>(db.prepare(CARRIED_UNTIL).bind(today, last)),
    moving: read<Moving>(
      db
        .prepare(
          `SELECT t.*, ${CARRIED_UNFIT} + (SELECT COUNT(*) FROM stock_units u INDEXED BY stock_units_by_transfer
               LEFT JOIN stock_lots l ON l.id = u.lot_id
               WHERE u.transfer_id = t.id AND u.state = 'in_transit' AND ${KEPT}
                 AND NOT ${isUnfit("l", "?1")}) AS kept
           FROM stock_transfers t INDEXED BY stock_transfers_in_transit WHERE t.state = 'in_transit' ORDER BY t.sent_at`,
        )
        .bind(today),
    ),
    ordered: read<OrderLine>(
      db.prepare(
        `${ORDER_LINES} FROM purchase_orders o INDEXED BY purchase_orders_open JOIN po_lines l ON l.po_id = o.id
         WHERE o.state IN ('approved', 'sent', 'part_received') AND ${STILL_TO_COME} GROUP BY o.id, l.consumable_code
         UNION ALL
         ${ORDER_LINES} FROM purchase_orders o INDEXED BY purchase_orders_unsent JOIN po_lines l ON l.po_id = o.id
         WHERE o.state IN ('drafted', 'approved') AND o.state = 'drafted' AND ${STILL_TO_COME}
         GROUP BY o.id, l.consumable_code`,
      ),
    ),
    terms: read<Terms>(
      db.prepare(
        `SELECT i.consumable_code AS code, i.supplier_id AS supplierId, i.unit_price AS price, i.pack_size AS packSize,
           i.minimum_order AS minimum, i.lead_time_days AS leadDays
         FROM supplier_items i JOIN suppliers s ON s.id = i.supplier_id WHERE s.retired_at IS NULL`,
      ),
    ),
    items: read<Item>(
      db
        .prepare(
          `SELECT code, sku_size, tool, reorder_kit AS reorderKit, reorder_central AS reorderCentral,
             reorder_store AS reorderStore
           FROM consumables WHERE retired_date IS NULL OR retired_date > ?1`,
        )
        .bind(today),
    ),
    suppliers: read<{ id: string; name: string }>(db.prepare("SELECT id, name FROM suppliers")),
    cities: read<{ name: string; zone: string | null }>(db.prepare("SELECT name, zone FROM cities")),
  });
};

/** What each place holds, what of it expires before the last day looked ahead to apart from the rest. */
function heldApart(held: readonly Free[], until: readonly Until[]): Standing["held"] {
  const soon = Map.groupBy(until, (row) => `${row.place}/${row.code}`);
  return held.flatMap((row) => {
    let left = row.quantity;
    const apart = (soon.get(`${row.place}/${row.code}`) ?? []).map((lot) => {
      const quantity = Math.min(left, lot.quantity);
      left -= quantity;
      return { ...row, quantity, until: lot.until };
    });
    return [...apart, { ...row, quantity: left }];
  });
}

type Read = Awaited<ReturnType<typeof standing>>;
type Coded = Awaited<ReturnType<typeof codedFits<Fit>>>;

/** What the visits booked use: their consumables, and a hair patch a fit. */
const usesOf = (used: readonly VisitUse[], fits: Coded): Use[] => [
  ...used.map((row) => ({ ...row, technicianId: row.technician_id, allotted: row.allotted === 1 })),
  ...fits.flatMap(({ fit, code }) => {
    if (code === null) return [];
    const day = indiaDate(new Date(fit.window_start));
    const { city, technician_id: technicianId } = fit;
    return [{ code, day, quantity: 1, city, technicianId, allotted: fit.allotted === 1 }];
  }),
];

/** What is on its way or on an open order. */
function comingOf(rows: Pick<Read, "moving" | "carried" | "ordered">): Coming[] {
  const carried = Map.groupBy(rows.carried, (row) => row.transfer_id);
  return [
    ...rows.moving.map((row) => ({
      kind: "transfer" as const,
      id: row.id,
      code: row.consumable_code,
      to: row.to_place,
      quantity: row.quantity,
      free: Math.max(0, row.quantity - row.kept),
      soon: carried.get(row.id) ?? [],
      from: row.from_place,
    })),
    ...rows.ordered.map((row) => ({
      kind: "order" as const,
      id: `${row.id}/${row.code}`,
      code: row.code,
      to: row.place,
      quantity: row.quantity,
      free: row.quantity,
      from: row.supplier_id,
    })),
  ];
}

const ordersOf = (ordered: readonly OrderLine[]): ToSend["orders"] =>
  new Map(
    ordered.map((row) => [
      `${row.id}/${row.code}`,
      {
        id: row.id,
        number: row.number,
        state: row.state,
        expectedOn: row.expected_on,
        draftedBy: row.drafted_by,
        draftedAt: row.drafted_at,
      },
    ]),
  );

/** The moves asked for by a city in reach. */
export const askedWithin = (moves: readonly StockMove[], within: (city: string | null) => boolean): StockMove[] =>
  moves.filter((move) => move.needs.some((need) => within(need.city)));

/** How many of those still wait to be sent or ordered: the number beside Stock. */
export const waitingCount = (moves: readonly StockMove[], within: (city: string | null) => boolean): number =>
  askedWithin(moves, within).filter((move) => move.comingId === null).length;

/** Everything to send or order for the visits booked in the days ahead from `today`, and what is on its way. */
export async function toSendAndOrder(db: D1Database, today: string, days: number): Promise<ToSend> {
  const last = addDays(today, days - 1);
  const [rows, places] = await Promise.all([standing(db, today, days, last), allPlaces(db)]);
  const coded = await codedFits(db, withoutOwnPieces([...rows.fitting, ...rows.fits]));
  const begun = new Set<Fit>(rows.fitting);
  const fits = coded.filter(({ fit }) => !begun.has(fit));
  const fitting = coded.flatMap(({ fit, code }) =>
    begun.has(fit) && code !== null && fit.technician_id !== null
      ? [{ code, place: fit.technician_id, quantity: 1 }]
      : [],
  );
  const uses = usesOf(rows.used, fits);
  const at: Standing = {
    places,
    zones: new Map(rows.cities.map((city) => [city.name, city.zone])),
    sizes: new Map(rows.items.map((item) => [item.code, item.sku_size])),
    held: heldApart(rows.held, rows.until),
    inUse: [...rows.using, ...fitting],
    coming: comingOf(rows),
    uses,
    terms: rows.terms,
  };
  const worked = workedOut(at);
  const levels = new Map(rows.items.filter((item) => item.tool === 0).map((item) => [item.code, item]));
  const offered = new Set(rows.items.map((item) => item.code));
  return {
    moves: worked.flatMap(({ moves }) => moves),
    last,
    refills: stockRefills(at, worked, levels),
    places,
    sent: new Map(rows.moving.map((row) => [row.id, { at: row.sent_at, by: row.sent_by }])),
    orders: ordersOf(rows.ordered),
    unmatched: fits.flatMap(({ fit, code, hasProfile }) =>
      code === null
        ? [
            {
              appointmentId: fit.id,
              personId: fit.person_id,
              type: fit.type,
              startsAt: fit.window_start,
              city: fit.city,
              why: hasProfile ? ("no_code" as const) : ("no_profile" as const),
            },
          ]
        : [],
    ),
    suppliers: new Map(rows.suppliers.map((row) => [row.id, row.name])),
    used: uses.filter((use) => offered.has(use.code)).map((use) => ({ code: use.code, city: cityOf(at, use) })),
  };
}

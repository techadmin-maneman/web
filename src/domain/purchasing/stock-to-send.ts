// What is read to say what to send or order for the visits booked (docs/decisions/0451-what-to-send-or-order.md): what
// each place holds and what is on its way or on order, beside what the visits booked in the days ahead use; the working
// out is src/policy/stock-to-send.ts, and src/policy/stock-refills.ts for a place that is low. Only what is
// free to send is counted or offered, held or on its way (src/domain/inventory/free-stock.ts); a client's next fit asks for
// no piece but the one made for them.

import { bookedAhead } from "../../config/statuses.ts";
import { tierOf, type VisitType } from "../../config/visit-types.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { read, readAll } from "../../lib/read-all.ts";
import type { Rows } from "../../lib/rows.ts";
import type { Coming, Standing, StockMove, Terms, Use } from "../../policy/stock-moves.ts";
import { stockRefills, type Refill } from "../../policy/stock-refills.ts";
import { cityOf } from "../../policy/stock-sources.ts";
import { workedOut } from "../../policy/stock-to-send.ts";
import type { Levels } from "../../policy/stock.ts";
import { visitCity } from "../clients/places.ts";
import { freeStock, isUnfit, KEPT, type Free } from "../inventory/free-stock.ts";
import { allPlaces, WAREHOUSE, type StockPlace } from "../inventory/stock-places.ts";
import { codedFits, FIT_COLUMNS, weeksAhead, type FitRow } from "./stock-demand.ts";

/** A fit no stock code is known for: its client has no hair profile, or one that no stock code is made to. */
export interface Unmatched {
  readonly appointmentId: string;
  readonly personId: string;
  readonly type: VisitType;
  readonly startsAt: string;
  readonly city: string | null;
  readonly why: "no_profile" | "no_code";
}

/** An open order a move is on its way as. */
export interface OpenOrder {
  readonly id: string;
  readonly number: number;
  readonly state: "drafted" | "approved" | "sent" | "part_received";
  readonly expectedOn: string | null;
  readonly draftedBy: string;
  readonly draftedAt: string;
}

export interface ToSend {
  readonly moves: readonly StockMove[];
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

const standing = (db: D1Database, today: string, days: number) => {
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
    held: read<Free>(freeStock(db, today)),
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

/** The moves asked for by a city in reach. */
export const askedWithin = (moves: readonly StockMove[], within: (city: string | null) => boolean): StockMove[] =>
  moves.filter((move) => move.needs.some((need) => within(need.city)));

/** How many of those still wait to be sent or ordered: the number beside Stock. */
export const waitingCount = (moves: readonly StockMove[], within: (city: string | null) => boolean): number =>
  askedWithin(moves, within).filter((move) => move.comingId === null).length;

/** Everything to send or order for the visits booked in the days ahead from `today`, and what is on its way. */
export async function toSendAndOrder(db: D1Database, today: string, days: number): Promise<ToSend> {
  const [rows, places] = await Promise.all([standing(db, today, days), allPlaces(db)]);
  const fits = await codedFits(db, withoutOwnPieces(rows.fits));
  const uses: Use[] = [
    ...rows.used.map((row) => ({ ...row, technicianId: row.technician_id, allotted: row.allotted === 1 })),
    ...fits.flatMap(({ fit, code }) => {
      if (code === null) return [];
      const day = indiaDate(new Date(fit.window_start));
      const { city, technician_id: technicianId } = fit;
      return [{ code, day, quantity: 1, city, technicianId, allotted: fit.allotted === 1 }];
    }),
  ];
  const coming: Coming[] = [
    ...rows.moving.map((row) => ({
      kind: "transfer" as const,
      id: row.id,
      code: row.consumable_code,
      to: row.to_place,
      quantity: row.quantity,
      free: Math.max(0, row.quantity - row.kept),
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
  const at: Standing = {
    places,
    zones: new Map(rows.cities.map((city) => [city.name, city.zone])),
    sizes: new Map(rows.items.map((item) => [item.code, item.sku_size])),
    held: rows.held,
    coming,
    uses,
    terms: rows.terms,
  };
  const worked = workedOut(at);
  const levels = new Map(rows.items.filter((item) => item.tool === 0).map((item) => [item.code, item]));
  const offered = new Set(rows.items.map((item) => item.code));
  return {
    moves: worked.flatMap(({ moves }) => moves),
    refills: stockRefills(at, worked, levels),
    places,
    sent: new Map(rows.moving.map((row) => [row.id, { at: row.sent_at, by: row.sent_by }])),
    orders: new Map(
      rows.ordered.map((row) => [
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
    ),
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

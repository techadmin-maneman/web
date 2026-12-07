// The Tasks board's queues for technicians' kits (docs/decisions/0378-tools-and-kits.md): items a technician asked for,
// items they did not receive or cannot find, and the kit of one who joined. Each leaves the board as the thing is done.

import type { TaskGroup } from "../../policy/tasks.ts";
import { hasKit } from "./kit-issued.ts";
import { WAREHOUSE } from "./stock-places.ts";

interface KitQueue {
  readonly group: TaskGroup;
  readonly sql: string;
}

const KIT_REQUEST: KitQueue = {
  group: "kit_request",
  sql: `SELECT 'kit_request' AS "group", r.id AS id, NULL AS person_id, NULL AS person_name, t.name AS detail,
         json_object('technician_id', t.id, 'technician', t.name, 'reason', r.reason, 'note', r.note,
           'items', (SELECT json_group_array(json_object('code', c.code, 'name', c.name, 'unit', c.unit,
                       'sku', COALESCE(c.sku, c.unit), 'sku_size', c.sku_size, 'quantity', j.value ->> 'quantity',
                       'held', COALESCE((SELECT quantity FROM stock_balances
                         WHERE consumable_code = c.code AND place = t.id), 0),
                       'in_warehouse', COALESCE((SELECT quantity FROM stock_balances
                         WHERE consumable_code = c.code AND place = '${WAREHOUSE}'), 0)))
                     FROM json_each(r.items) j JOIN consumables c ON c.code = j.value ->> 'code')) AS facts,
         r.requested_at AS since, NULL AS due_by, '' AS episode
    FROM kit_requests r INDEXED BY kit_requests_open JOIN technicians t ON t.id = r.technician_id
   WHERE r.settled_at IS NULL`,
};

/** Marked not received, until ops settle it; and tools a technician could not find at a check, until they are. */
const ITEMS_MISSING: KitQueue = {
  group: "items_missing",
  sql: `SELECT 'items_missing' AS "group", t.id AS id, NULL AS person_id, NULL AS person_name, t.name AS detail,
         json_object('technician', t.name, 'items', json_group_array(json_object('name', m.name, 'label', m.label,
           'quantity', m.quantity, 'unit', m.unit, 'sku', m.sku, 'sku_size', m.sku_size))) AS facts,
         MIN(m.since) AS since, NULL AS due_by, MIN(m.since) AS episode
    FROM (SELECT x.to_place AS technician_id, c.name, NULL AS label, x.quantity - x.received_quantity AS quantity,
            c.unit, COALESCE(c.sku, c.unit) AS sku, c.sku_size, x.settled_at AS since
            FROM stock_transfers x INDEXED BY stock_transfers_short JOIN consumables c ON c.code = x.consumable_code
           WHERE x.shortfall = 'open'
          UNION ALL
          SELECT u.place, c.name, u.code, 1, c.unit, c.unit, 1, u.missed_at
            FROM stock_units u INDEXED BY stock_units_missed JOIN consumables c ON c.code = u.consumable_code
           WHERE u.missed_at IS NOT NULL AND u.state = 'held') m
    JOIN technicians t ON t.id = m.technician_id
   GROUP BY t.id`,
};

const KIT_TO_ISSUE: KitQueue = {
  group: "kit_to_issue",
  sql: `SELECT 'kit_to_issue' AS "group", t.id AS id, NULL AS person_id, NULL AS person_name, t.name AS detail,
         json_object('technician', t.name) AS facts, p.created_at AS since, NULL AS due_by, '' AS episode
    FROM technicians t JOIN stock_places p ON p.id = t.id
   WHERE t.active = 1 AND t.test_record = 0 AND NOT ${hasKit("t.id")}`,
};

export const KIT_QUEUES = [KIT_REQUEST, ITEMS_MISSING, KIT_TO_ISSUE] as const;

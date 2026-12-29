// Suppliers (docs/decisions/0165-suppliers.md): who we buy stock from, on what terms, and for each stock code they
// supply their code, price, GST, pack, minimum order and the lead time they promise, its price and amounts per SKU
// (docs/decisions/0372-skus-and-supplier-gst.md). Each change is written with its audit entry in one batch. A supplier
// is retired, never deleted, since orders and bills will name it.

import { auditStatement, type AuditAction, type Written, opsEntry } from "../platform/audit.ts";
import { auditIfChanged, dayPutBack, type PutBack, putBackAsTaken, type TakenOff } from "../platform/put-back.ts";
import { type Refusal, refusal } from "../../lib/refusal.ts";

export interface SupplierItem {
  readonly code: string;
  readonly theirCode: string | null;
  /** One SKU's price before GST, in the supplier's currency, in its smallest unit. Null until ops fill it in. */
  readonly unitPrice: number | null;
  /** The GST charged on it; nought for none. */
  readonly gstPercent: number;
  readonly packSize: number;
  readonly minimumOrder: number;
  /** Null until ops fill it in. */
  readonly leadTimeDays: number | null;
}

export interface SupplierFields {
  readonly name: string;
  readonly gstin: string | null;
  readonly country: string;
  readonly currency: string;
  readonly contactName: string | null;
  readonly contactPhone: string | null;
  readonly contactEmail: string | null;
  readonly paymentTermsDays: number;
  readonly warrantyDays: number;
}

export interface Supplier extends SupplierFields {
  readonly id: string;
  readonly retiredAt: string | null;
  readonly items: readonly SupplierItem[];
}

type SupplierRow = {
  id: string;
  name: string;
  gstin: string | null;
  country: string;
  currency: string;
  contact_name: string | null;
  contact_phone: string | null;
  contact_email: string | null;
  payment_terms_days: number;
  warranty_days: number;
  retired_at: string | null;
};

type ItemRow = {
  supplier_id: string;
  consumable_code: string;
  their_code: string | null;
  unit_price: number | null;
  gst_percent: number;
  pack_size: number;
  minimum_order: number;
  lead_time_days: number | null;
};

const SUPPLIER_COLUMNS = `id, name, gstin, country, currency, contact_name, contact_phone, contact_email,
  payment_terms_days, warranty_days, retired_at`;

const ITEM_COLUMNS =
  "supplier_id, consumable_code, their_code, unit_price, pack_size, minimum_order, lead_time_days, gst_percent";

/** Every supplier, by name, each with what it supplies. */
export async function allSuppliers(db: D1Database): Promise<Supplier[]> {
  const [suppliers, items] = await Promise.all([
    db.prepare(`SELECT ${SUPPLIER_COLUMNS} FROM suppliers ORDER BY name COLLATE NOCASE`).all<SupplierRow>(),
    db.prepare(`SELECT ${ITEM_COLUMNS} FROM supplier_items ORDER BY consumable_code`).all<ItemRow>(),
  ]);
  return suppliers.results.map((row) => ({
    id: row.id,
    name: row.name,
    gstin: row.gstin,
    country: row.country,
    currency: row.currency,
    contactName: row.contact_name,
    contactPhone: row.contact_phone,
    contactEmail: row.contact_email,
    paymentTermsDays: row.payment_terms_days,
    warrantyDays: row.warranty_days,
    retiredAt: row.retired_at,
    items: items.results
      .filter((item) => item.supplier_id === row.id)
      .map((item) => ({
        code: item.consumable_code,
        theirCode: item.their_code,
        unitPrice: item.unit_price,
        gstPercent: item.gst_percent,
        packSize: item.pack_size,
        minimumOrder: item.minimum_order,
        leadTimeDays: item.lead_time_days,
      })),
  }));
}

const entry = (written: Written, action: AuditAction, id: string, detail: Record<string, string | number> = {}) =>
  opsEntry(written, action, { kind: "supplier", id }, detail);

const nameTaken = async (db: D1Database, name: string, except: string | null) =>
  (await db
    .prepare("SELECT 1 FROM suppliers WHERE name = ?1 COLLATE NOCASE AND (?2 IS NULL OR id <> ?2)")
    .bind(name, except)
    .first()) !== null;

const valuesOf = (fields: SupplierFields) => [
  fields.name,
  fields.gstin,
  fields.country,
  fields.currency,
  fields.contactName,
  fields.contactPhone,
  fields.contactEmail,
  fields.paymentTermsDays,
  fields.warrantyDays,
];

/** A new supplier; refused, naming `name`, where another has its name. */
export async function addSupplier(
  db: D1Database,
  fields: SupplierFields,
  written: Written,
): Promise<{ readonly ok: true; readonly id: string } | Refusal<"invalid_request">> {
  if (await nameTaken(db, fields.name, null)) return refusal("invalid_request", ["name"]);
  const id = crypto.randomUUID();
  const at = written.now.toISOString();
  await db.batch([
    auditStatement(db, entry(written, "supplier.add", id), written.now),
    db
      .prepare(
        `INSERT INTO suppliers (id, name, gstin, country, currency, contact_name, contact_phone, contact_email,
           payment_terms_days, warranty_days, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11)`,
      )
      .bind(id, ...valuesOf(fields), at),
  ]);
  return { ok: true, id };
}

/** A supplier's record changed; refused for no such supplier, or a name another has. */
export async function changeSupplier(
  db: D1Database,
  id: string,
  fields: SupplierFields,
  written: Written,
): Promise<{ readonly ok: true } | Refusal<"invalid_request">> {
  if (await nameTaken(db, fields.name, id)) return refusal("invalid_request", ["name"]);
  const [, changed] = await db.batch([
    auditStatement(db, entry(written, "supplier.change", id), written.now),
    db
      .prepare(
        `UPDATE suppliers SET name = ?2, gstin = ?3, country = ?4, currency = ?5, contact_name = ?6, contact_phone = ?7,
           contact_email = ?8, payment_terms_days = ?9, warranty_days = ?10, updated_at = ?11
         WHERE id = ?1`,
      )
      .bind(id, ...valuesOf(fields), written.now.toISOString()),
  ]);
  return changed?.meta.changes === 1 ? { ok: true } : refusal("invalid_request", ["id"]);
}

/**
 * A supplier retired from new orders, or restored; "not_found" for no such supplier. The time a retirement wrote is
 * answered, for its Undo; null where it changed nothing.
 */
export async function retireSupplier(
  db: D1Database,
  id: string,
  retire: boolean,
  written: Written,
): Promise<"not_found" | TakenOff | null> {
  const at = written.now.toISOString();
  const [changed, , stands] = await db.batch([
    db
      .prepare(
        "UPDATE suppliers SET retired_at = ?2, updated_at = ?3 WHERE id = ?1 AND (?2 IS NULL) <> (retired_at IS NULL)",
      )
      .bind(id, retire ? at : null, at),
    auditIfChanged(db, entry(written, retire ? "supplier.retire" : "supplier.restore", id), written.now),
    db.prepare("SELECT 1 FROM suppliers WHERE id = ?1").bind(id),
  ]);
  if (stands?.results.length !== 1) return "not_found";
  return retire && changed?.meta.changes === 1 ? { from: at, was: null } : null;
}

/** Takes one retirement of a supplier back, and no other made since. */
export const undoSupplierRetirement = (
  db: D1Database,
  id: string,
  undo: TakenOff,
  written: Written,
): Promise<PutBack> =>
  dayPutBack(db, {
    table: "suppliers",
    key: { id },
    took: "supplier.retire",
    undo,
    entry: entry(written, "supplier.restore", id),
    now: written.now,
  });

/** What an item's price was agreed for: its pack, by name and size, and the supplier's currency. */
export interface PricedFor {
  readonly sku: string;
  readonly sku_size: number;
  readonly currency: string;
}

/** An item's figures as they are kept. */
interface Figures {
  readonly their_code: string | null;
  readonly unit_price: number | null;
  readonly pack_size: number;
  readonly minimum_order: number;
  readonly lead_time_days: number | null;
  readonly gst_percent: number;
}

const FIGURES = "i.their_code, i.unit_price, i.pack_size, i.minimum_order, i.lead_time_days, i.gst_percent";
const PRICED_FOR = "COALESCE(c.sku, c.unit) AS sku, c.sku_size, s.currency";

/** A stock code taken off a supplier's list, answering every figure it had, for its Undo; null where it was not on it. */
export async function takeOffSupplierItem(
  db: D1Database,
  { supplierId, code }: { readonly supplierId: string; readonly code: string },
  written: Written,
): Promise<{ readonly figures: Figures; readonly pricedFor: PricedFor } | null> {
  const [held, gone] = await db.batch<PricedFor & Figures>([
    db
      .prepare(
        `SELECT ${FIGURES}, ${PRICED_FOR} FROM supplier_items i JOIN suppliers s ON s.id = i.supplier_id
           JOIN consumables c ON c.code = i.consumable_code WHERE i.supplier_id = ?1 AND i.consumable_code = ?2`,
      )
      .bind(supplierId, code),
    db.prepare("DELETE FROM supplier_items WHERE supplier_id = ?1 AND consumable_code = ?2").bind(supplierId, code),
    auditIfChanged(db, entry(written, "supplier.item_remove", supplierId, { consumable: code }), written.now),
  ]);
  const took = held?.results[0];
  if (gone?.meta.changes !== 1 || took === undefined) return null;
  const { sku, sku_size, currency, ...figures } = took;
  return { figures, pricedFor: { sku, sku_size, currency } };
}

/** An item taken off, listed again with the figures it had, where it is not listed since and they are for the same pack. */
export function putBackSupplierItem(
  db: D1Database,
  back: { readonly supplierId: string; readonly item: SupplierItem; readonly for: PricedFor },
  written: Written,
): Promise<PutBack> {
  const { supplierId, item, for: priced } = back;
  const figures = [
    item.theirCode,
    item.unitPrice,
    item.packSize,
    item.minimumOrder,
    item.leadTimeDays,
    item.gstPercent,
  ];
  const same = FIGURES.split(", ").map((name, at) => `${name} IS ?${String(at + 3)}`);
  return putBackAsTaken(db, {
    update: db
      .prepare(
        `INSERT INTO supplier_items (${ITEM_COLUMNS}, updated_at)
         SELECT s.id, c.code, ?3, ?4, ?5, ?6, ?7, ?8, ?9 FROM suppliers s JOIN consumables c
          WHERE s.id = ?1 AND c.code = ?2 AND COALESCE(c.sku, c.unit) = ?10 AND c.sku_size = ?11 AND s.currency = ?12
         ON CONFLICT DO NOTHING`,
      )
      .bind(supplierId, item.code, ...figures, written.now.toISOString(), priced.sku, priced.sku_size, priced.currency),
    stands: db
      .prepare(
        `SELECT i.supplier_id IS NOT NULL AND ${same.join(" AND ")} AS same FROM suppliers s JOIN consumables c
           LEFT JOIN supplier_items i ON i.supplier_id = s.id AND i.consumable_code = c.code
          WHERE s.id = ?1 AND c.code = ?2`,
      )
      .bind(supplierId, item.code, ...figures),
    entry: entry(written, "supplier.item_set", supplierId, {
      consumable: item.code,
      gst_percent: item.gstPercent,
      ...(item.unitPrice === null ? {} : { unit_price: item.unitPrice }),
    }),
    now: written.now,
  });
}

/**
 * What a supplier supplies of one stock code, set afresh. Refused, naming the field, for no such supplier or stock code.
 */
export async function setSupplierItem(
  db: D1Database,
  set: { readonly supplierId: string; readonly code: string; readonly item: Omit<SupplierItem, "code"> },
  written: Written,
): Promise<{ readonly ok: true } | Refusal<"invalid_request">> {
  const supplier = await db.prepare("SELECT 1 FROM suppliers WHERE id = ?1").bind(set.supplierId).first();
  if (supplier === null) return refusal("invalid_request", ["id"]);
  const known = await db.prepare("SELECT 1 FROM consumables WHERE code = ?1").bind(set.code).first();
  if (known === null) return refusal("invalid_request", ["consumable_code"]);
  const { item } = set;
  const detail = {
    consumable: set.code,
    gst_percent: item.gstPercent,
    ...(item.unitPrice === null ? {} : { unit_price: item.unitPrice }),
  };
  const audit = auditStatement(db, entry(written, "supplier.item_set", set.supplierId, detail), written.now);
  await db.batch([
    audit,
    db
      .prepare(
        `INSERT INTO supplier_items (${ITEM_COLUMNS}, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
         ON CONFLICT (supplier_id, consumable_code) DO UPDATE SET their_code = excluded.their_code,
           unit_price = excluded.unit_price, pack_size = excluded.pack_size, minimum_order = excluded.minimum_order,
           lead_time_days = excluded.lead_time_days, gst_percent = excluded.gst_percent, updated_at = excluded.updated_at`,
      )
      .bind(
        set.supplierId,
        set.code,
        item.theirCode,
        item.unitPrice,
        item.packSize,
        item.minimumOrder,
        item.leadTimeDays,
        item.gstPercent,
        written.now.toISOString(),
      ),
  ]);
  return { ok: true };
}

/** The GST most of what we buy carries, which an item added without its figures starts at. */
const USUAL_GST_PERCENT = 18;

/**
 * Stock codes put on a supplier's list together, their price and lead time left for ops to fill in, a pack of one, a
 * minimum order of one and the usual GST. A code already on the list keeps its figures. Refused, naming the field,
 * for no such supplier or an unknown stock code.
 */
export async function addSupplierItems(
  db: D1Database,
  add: { readonly supplierId: string; readonly codes: readonly string[] },
  written: Written,
): Promise<{ readonly ok: true } | Refusal<"invalid_request">> {
  const supplier = await db.prepare("SELECT 1 FROM suppliers WHERE id = ?1").bind(add.supplierId).first();
  if (supplier === null) return refusal("invalid_request", ["id"]);
  const known = await db
    .prepare("SELECT COUNT(*) AS n FROM consumables WHERE code IN (SELECT value FROM json_each(?1))")
    .bind(JSON.stringify(add.codes))
    .first<{ n: number }>();
  if (known?.n !== add.codes.length) return refusal("invalid_request", ["consumable_codes"]);
  const listed = await db
    .prepare("SELECT consumable_code AS code FROM supplier_items WHERE supplier_id = ?1")
    .bind(add.supplierId)
    .all<{ code: string }>();
  const already = new Set(listed.results.map((row) => row.code));
  const fresh = add.codes.filter((code) => !already.has(code));
  if (fresh.length === 0) return { ok: true };
  const at = written.now.toISOString();
  await db.batch(
    fresh.flatMap((code) => [
      auditStatement(db, entry(written, "supplier.item_set", add.supplierId, { consumable: code }), written.now),
      db
        .prepare(
          `INSERT INTO supplier_items (${ITEM_COLUMNS}, updated_at) VALUES (?1, ?2, NULL, NULL, 1, 1, NULL, ?3, ?4)
           ON CONFLICT (supplier_id, consumable_code) DO NOTHING`,
        )
        .bind(add.supplierId, code, USUAL_GST_PERCENT, at),
    ]),
  );
  return { ok: true };
}

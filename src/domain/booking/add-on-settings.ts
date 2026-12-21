// Add-ons in Settings, Services and fees (docs/decisions/0431-add-ons.md): each one as ops set it, offered or not, and
// the writes that add one with its first price and change it. Every write is audited with it (ADR 0031).

import { STANDARD_TIER } from "../../config/visit-types.ts";
import { failedUniqueOn } from "../../lib/d1-errors.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { freshCode } from "../../lib/slug.ts";
import {
  ADD_ON_MINUTES_BOUNDS,
  ADD_ON_NAME_MAX,
  ADD_ON_VISITS,
  addOnItem,
  type AddOnVisit,
} from "../../policy/add-ons.ts";
import { auditStatement, type AuditActor } from "../platform/audit.ts";
import { checkPrice, setting } from "../money/price-book.ts";

/** An add-on as ops set it, whether or not it is offered. */
export interface AddOnSetting {
  readonly code: string;
  readonly name: string;
  readonly minutes: number | null;
  readonly goes_with: readonly AddOnVisit[];
  readonly consumable: { readonly code: string; readonly name: string } | null;
  readonly offered: boolean;
  /** A service's own minutes, by "<kind>/<tier>", where they differ from the add-on's. */
  readonly own_minutes: ReadonlyMap<string, number>;
}

/** Every add-on, in the order ops added them. */
export async function addOnSettings(db: D1Database): Promise<AddOnSetting[]> {
  const [addOns, visits, minutes] = await db.batch<Record<string, string | number | null>>([
    db.prepare(
      `SELECT a.code, a.name, a.minutes, a.offered, a.consumable, c.name AS consumable_name
       FROM add_ons a LEFT JOIN consumables c ON c.code = a.consumable ORDER BY a.created_at, a.code`,
    ),
    db.prepare("SELECT add_on, kind FROM add_on_visits"),
    db.prepare("SELECT add_on, kind, tier, minutes FROM add_on_minutes"),
  ]);
  const goesWith = (code: string) =>
    ADD_ON_VISITS.filter((kind) => visits?.results.some((row) => row.add_on === code && row.kind === kind));
  const ownMinutes = (code: string) =>
    new Map(
      (minutes?.results ?? [])
        .filter((row) => row.add_on === code)
        .map((row) => [`${String(row.kind)}/${String(row.tier)}`, Number(row.minutes)]),
    );
  return (addOns?.results ?? []).map((row) => {
    const code = String(row.code);
    return {
      code,
      name: String(row.name),
      minutes: row.minutes === null ? null : Number(row.minutes),
      goes_with: goesWith(code),
      consumable: row.consumable === null ? null : { code: String(row.consumable), name: String(row.consumable_name) },
      offered: row.offered === 1,
      own_minutes: ownMinutes(code),
    };
  });
}

/** The consumables an add-on may take one of from the kit: those still offered today, by name. */
export async function kitItems(db: D1Database, today: string): Promise<{ code: string; name: string }[]> {
  const rows = await db
    .prepare(
      "SELECT code, name FROM consumables WHERE retired_date IS NULL OR retired_date > ?1 ORDER BY name COLLATE NOCASE",
    )
    .bind(today)
    .all<{ code: string; name: string }>();
  return rows.results.map(({ code, name }) => ({ code, name }));
}

/** Why an add-on was not added or changed: a field that cannot take what was sent, or no such add-on or service. */
export type AddOnRefusal =
  { readonly refused: "invalid"; readonly field: string; readonly says: string } | { readonly refused: "not_found" };

interface AddOnWrite {
  readonly actor: AuditActor;
  readonly requestId: string;
  readonly now: Date;
}

const isMinutes = (minutes: number): boolean =>
  Number.isInteger(minutes) && minutes >= ADD_ON_MINUTES_BOUNDS.min && minutes <= ADD_ON_MINUTES_BOUNDS.max;

const minutesRefused: AddOnRefusal = {
  refused: "invalid",
  field: "minutes",
  says: `Minutes run from ${String(ADD_ON_MINUTES_BOUNDS.min)} to ${String(ADD_ON_MINUTES_BOUNDS.max)}.`,
};

/** Why a consumable cannot be what an add-on takes from the kit: none of that code, or one no longer offered. */
async function consumableRefusal(db: D1Database, code: string | null, today: string): Promise<AddOnRefusal | null> {
  if (code === null) return null;
  const held = await db
    .prepare("SELECT 1 FROM consumables WHERE code = ?1 AND (retired_date IS NULL OR retired_date > ?2)")
    .bind(code, today)
    .first();
  return held === null ? { refused: "invalid", field: "consumable", says: "Choose an item in the kit." } : null;
}

export interface NewAddOn {
  readonly name: string;
  /** In paise, GST included, and the rate; its first price, from today. */
  readonly amount: number;
  readonly gst_percent: number;
  readonly minutes: number;
  readonly goes_with: readonly AddOnVisit[];
  readonly consumable: string | null;
}

const nameTaken = { refused: "invalid", field: "name", says: "An add-on has that name already." } as const;

/** A new add-on, offered, with its first price from today; its code is made from its name. */
export async function addAddOn(
  db: D1Database,
  input: AddOnWrite & { readonly addOn: NewAddOn },
): Promise<AddOnRefusal | { readonly code: string }> {
  const { addOn, actor, requestId, now } = input;
  const today = indiaDate(now);
  const name = addOn.name.trim();
  if (name === "" || name.length > ADD_ON_NAME_MAX) {
    return { refused: "invalid", field: "name", says: `A name runs to ${String(ADD_ON_NAME_MAX)} letters.` };
  }
  const { results: taken } = await db.prepare("SELECT code, name FROM add_ons").all<{ code: string; name: string }>();
  if (taken.some((row) => row.name.toLowerCase() === name.toLowerCase())) return nameTaken;
  const priced = checkPrice({ ...addOn, valid_from: today }, today);
  if (priced !== null) return { refused: "invalid", field: priced.field, says: priced.says };
  if (!isMinutes(addOn.minutes)) return minutesRefused;
  if (addOn.goes_with.length === 0) return { refused: "invalid", field: "goes_with", says: "Choose a visit." };
  const kit = await consumableRefusal(db, addOn.consumable, today);
  if (kit !== null) return kit;
  const code = freshCode(name, 40, "add_on", new Set(taken.map((row) => row.code)));
  const at = now.toISOString();
  const write = { actor, requestId, now };
  const price = { item: addOnItem(code), tier: STANDARD_TIER, ...addOn, valid_from: today };
  const statements = [
    auditStatement(
      db,
      {
        surface: "ops",
        actor,
        action: "add_on.add",
        subject: { kind: "add_on", id: code },
        requestId,
        detail: { name, minutes: addOn.minutes, goes_with: addOn.goes_with.join(","), consumable: addOn.consumable },
      },
      now,
    ),
    db
      .prepare(
        `INSERT INTO add_ons (code, name, minutes, consumable, offered, created_at, updated_by, updated_at)
         VALUES (?1, ?2, ?3, ?4, 1, ?5, ?6, ?5)`,
      )
      .bind(code, name, addOn.minutes, addOn.consumable, at, actor.id),
    ...goesWithRows(db, code, addOn.goes_with),
    ...(await setting(db, price, write)),
  ];
  try {
    await db.batch(statements);
  } catch (error) {
    // Another add took the name between the look and the write.
    if (failedUniqueOn(error, "add_ons")) return nameTaken;
    throw error;
  }
  return { code };
}

const goesWithRows = (db: D1Database, code: string, kinds: readonly AddOnVisit[]) =>
  [...new Set(kinds)].map((kind) =>
    db.prepare("INSERT INTO add_on_visits (add_on, kind) VALUES (?1, ?2)").bind(code, kind),
  );

/**
 * What may be changed on an add-on once added, each from now on: a visit already booked keeps the minutes and price it
 * was booked with, and expects the consumable set now, as its service's own use is read.
 */
export interface AddOnChange {
  readonly minutes?: number;
  readonly goes_with?: readonly AddOnVisit[];
  readonly consumable?: string | null;
  readonly offered?: boolean;
}

/** An add-on changed, audited with what each field was; null once kept, or where nothing changed. */
export async function changeAddOn(
  db: D1Database,
  input: AddOnWrite & { readonly code: string; readonly change: AddOnChange },
): Promise<AddOnRefusal | null> {
  const { code, change, actor, requestId, now } = input;
  const was = (await addOnSettings(db)).find((addOn) => addOn.code === code);
  if (was === undefined) return { refused: "not_found" };
  if (change.minutes !== undefined && !isMinutes(change.minutes)) return minutesRefused;
  if (change.goes_with?.length === 0) return { refused: "invalid", field: "goes_with", says: "Choose a visit." };
  if (change.consumable !== undefined) {
    const kit = await consumableRefusal(db, change.consumable, indiaDate(now));
    if (kit !== null) return kit;
  }
  const detail = changedFields(was, change);
  if (Object.keys(detail).length === 0) return null;
  const at = now.toISOString();
  await db.batch([
    auditStatement(
      db,
      { surface: "ops", actor, action: "add_on.change", subject: { kind: "add_on", id: code }, requestId, detail },
      now,
    ),
    db
      .prepare(
        `UPDATE add_ons SET minutes = COALESCE(?2, minutes), consumable = CASE WHEN ?3 THEN ?4 ELSE consumable END,
           offered = COALESCE(?5, offered), updated_by = ?6, updated_at = ?7 WHERE code = ?1`,
      )
      .bind(
        code,
        change.minutes ?? null,
        change.consumable === undefined ? 0 : 1,
        change.consumable ?? null,
        change.offered === undefined ? null : Number(change.offered),
        actor.id,
        at,
      ),
    ...(change.goes_with === undefined
      ? []
      : [
          db.prepare("DELETE FROM add_on_visits WHERE add_on = ?1").bind(code),
          ...goesWithRows(db, code, change.goes_with),
        ]),
  ]);
  return null;
}

/** Each field the change moves, with what it was and what it becomes, for the audit entry. */
function changedFields(was: AddOnSetting, change: AddOnChange): Record<string, string | number | boolean | null> {
  const detail: Record<string, string | number | boolean | null> = {};
  if (change.minutes !== undefined && change.minutes !== was.minutes) {
    detail.minutes_from = was.minutes;
    detail.minutes_to = change.minutes;
  }
  const goesWith =
    change.goes_with === undefined ? undefined : ADD_ON_VISITS.filter((k) => change.goes_with?.includes(k));
  if (goesWith !== undefined && goesWith.join(",") !== was.goes_with.join(",")) {
    detail.goes_with_from = was.goes_with.join(",");
    detail.goes_with_to = goesWith.join(",");
  }
  if (change.consumable !== undefined && change.consumable !== (was.consumable?.code ?? null)) {
    detail.consumable_from = was.consumable?.code ?? null;
    detail.consumable_to = change.consumable;
  }
  if (change.offered !== undefined && change.offered !== was.offered) detail.offered = change.offered;
  return detail;
}

/**
 * How long an add-on adds to one service, from now on, audited with the change: null minutes to take the add-on's own
 * again. A hold or visit made before keeps the minutes it was made with.
 */
export async function setAddOnVisitMinutes(
  db: D1Database,
  input: AddOnWrite & {
    readonly code: string;
    readonly kind: string;
    readonly tier: string;
    readonly minutes: number | null;
  },
): Promise<AddOnRefusal | null> {
  const { code, kind, tier, minutes, actor, requestId, now } = input;
  const held = await db
    .prepare(
      `SELECT (SELECT m.minutes FROM add_on_minutes m WHERE m.add_on = v.add_on AND m.kind = s.kind AND m.tier = s.tier)
         AS minutes
       FROM add_on_visits v JOIN services s ON s.kind = v.kind
       WHERE v.add_on = ?1 AND s.kind = ?2 AND s.tier = ?3`,
    )
    .bind(code, kind, tier)
    .first<{ minutes: number | null }>();
  if (held === null || !ADD_ON_VISITS.some((each) => each === kind)) return { refused: "not_found" };
  if (minutes !== null && !isMinutes(minutes)) return minutesRefused;
  if (held.minutes === minutes) return null;
  await db.batch([
    auditStatement(
      db,
      {
        surface: "ops",
        actor,
        action: "add_on.visit_minutes",
        subject: { kind: "add_on", id: code },
        requestId,
        detail: { service: `${kind}/${tier}`, from: held.minutes, to: minutes },
      },
      now,
    ),
    minutes === null
      ? db.prepare("DELETE FROM add_on_minutes WHERE add_on = ?1 AND kind = ?2 AND tier = ?3").bind(code, kind, tier)
      : db
          .prepare(
            `INSERT INTO add_on_minutes (add_on, kind, tier, minutes, updated_by, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT (add_on, kind, tier) DO UPDATE SET minutes = excluded.minutes,
               updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
          )
          .bind(code, kind, tier, minutes, actor.id, now.toISOString()),
  ]);
  return null;
}

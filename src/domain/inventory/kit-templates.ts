// Kit templates (docs/decisions/0374-tools-and-kits.md): what fills a technician's kit in one go, so many SKUs of each
// tool and consumable. A kit issued keeps its template's name (./kit-deliveries.ts), so changing or deleting one changes
// only the kits issued after.

import { type Refusal, refusal } from "../../lib/refusal.ts";
import { auditStatement, auditStatementWhen, opsEntry } from "../platform/audit.ts";
import { hasKit } from "./kit-issued.ts";
import type { Place } from "./stock-places.ts";
import type { Written } from "./stock.ts";

interface TemplateLine {
  readonly code: string;
  /** In SKUs. */
  readonly quantity: number;
}

export interface KitTemplate {
  readonly id: string;
  readonly name: string;
  readonly lines: readonly TemplateLine[];
  /** The technicians whose kit came from it, by name. */
  readonly technicians: readonly { readonly id: string; readonly name: string }[];
}

/** Every template, by name. */
export async function allTemplates(db: D1Database): Promise<KitTemplate[]> {
  const [templates, lines, issued] = await Promise.all([
    db.prepare("SELECT id, name FROM kit_templates ORDER BY name COLLATE NOCASE").all<{ id: string; name: string }>(),
    db
      .prepare(
        `SELECT l.template_id, l.consumable_code AS code, l.quantity
         FROM kit_template_lines l JOIN consumables c ON c.code = l.consumable_code
         ORDER BY c.tool DESC, c.name COLLATE NOCASE`,
      )
      .all<TemplateLine & { template_id: string }>(),
    db
      .prepare(
        `SELECT d.template_id, t.id, t.name FROM kit_deliveries d JOIN technicians t ON t.id = d.technician_id
         WHERE d.template_id IS NOT NULL AND EXISTS (SELECT 1 FROM stock_transfers x
           WHERE x.delivery_id = d.id AND x.state <> 'cancelled')
         ORDER BY t.name COLLATE NOCASE`,
      )
      .all<{ template_id: string; id: string; name: string }>(),
  ]);
  return templates.results.map(({ id, name }) => ({
    id,
    name,
    lines: lines.results
      .filter((line) => line.template_id === id)
      .map((line) => ({ code: line.code, quantity: line.quantity })),
    technicians: issued.results
      .filter((each) => each.template_id === id)
      .map((each) => ({ id: each.id, name: each.name })),
  }));
}

interface TemplateFields {
  readonly name: string;
  readonly lines: readonly TemplateLine[];
}

/** The fields refused: a name another template has, or a line for what no kit holds. */
async function refused(db: D1Database, fields: TemplateFields, except: string | null): Promise<string[]> {
  const [taken, known] = await Promise.all([
    db
      .prepare("SELECT 1 FROM kit_templates WHERE name = ?1 COLLATE NOCASE AND id IS NOT ?2")
      .bind(fields.name, except)
      .first(),
    db
      .prepare(
        `SELECT COUNT(*) AS known FROM consumables c WHERE c.code IN (SELECT value FROM json_each(?1))
           AND NOT EXISTS (SELECT 1 FROM hair_systems h WHERE h.code = c.code)`,
      )
      .bind(JSON.stringify(fields.lines.map((line) => line.code)))
      .first<number>("known"),
  ]);
  return [...(taken === null ? [] : ["name"]), ...(known === fields.lines.length ? [] : ["lines"])];
}

const linesStatement = (db: D1Database, id: string, lines: readonly TemplateLine[]): D1PreparedStatement =>
  db
    .prepare(
      `INSERT INTO kit_template_lines (template_id, consumable_code, quantity)
       SELECT ?1, value ->> 'code', value ->> 'quantity' FROM json_each(?2)
       WHERE EXISTS (SELECT 1 FROM kit_templates WHERE id = ?1)`,
    )
    .bind(id, JSON.stringify(lines));

/** A new template; refused, naming `name` or `lines`, where another has its name or a line is for what no kit holds. */
export async function addTemplate(
  db: D1Database,
  fields: TemplateFields,
  written: Written,
): Promise<{ readonly ok: true } | Refusal<"invalid_request">> {
  const wrong = await refused(db, fields, null);
  if (wrong.length > 0) return refusal("invalid_request", wrong);
  const id = crypto.randomUUID();
  await db.batch([
    db
      .prepare("INSERT INTO kit_templates (id, name, created_at, updated_at) VALUES (?1, ?2, ?3, ?3)")
      .bind(id, fields.name, written.now.toISOString()),
    linesStatement(db, id, fields.lines),
    auditStatement(
      db,
      opsEntry(written, "kit_template.add", { kind: "kit_template", id }, { name: fields.name }),
      written.now,
    ),
  ]);
  return { ok: true };
}

/** A template renamed, with all of its lines as they now are. */
export async function changeTemplate(
  db: D1Database,
  id: string,
  fields: TemplateFields,
  written: Written,
): Promise<{ readonly ok: true } | Refusal<"invalid_request"> | Refusal<"not_found">> {
  const wrong = await refused(db, fields, id);
  if (wrong.length > 0) return refusal("invalid_request", wrong);
  const [changed] = await db.batch([
    db
      .prepare("UPDATE kit_templates SET name = ?2, updated_at = ?3 WHERE id = ?1")
      .bind(id, fields.name, written.now.toISOString()),
    db.prepare("DELETE FROM kit_template_lines WHERE template_id = ?1").bind(id),
    linesStatement(db, id, fields.lines),
    auditStatementWhen(
      db,
      opsEntry(written, "kit_template.change", { kind: "kit_template", id }, { name: fields.name }),
      written.now,
      { sql: "EXISTS (SELECT 1 FROM kit_templates WHERE id = ?10)", binds: [id] },
    ),
  ]);
  return changed?.meta.changes === 1 ? { ok: true } : refusal("not_found");
}

export async function deleteTemplate(
  db: D1Database,
  id: string,
  written: Written,
): Promise<{ readonly ok: true } | Refusal<"not_found">> {
  const name = await db.prepare("SELECT name FROM kit_templates WHERE id = ?1").bind(id).first<string>("name");
  if (name === null) return refusal("not_found");
  await db.batch([
    auditStatement(db, opsEntry(written, "kit_template.delete", { kind: "kit_template", id }, { name }), written.now),
    db.prepare("DELETE FROM kit_template_lines WHERE template_id = ?1").bind(id),
    db.prepare("DELETE FROM kit_templates WHERE id = ?1").bind(id),
  ]);
  return { ok: true };
}

/** An active technician with no kit yet. */
export interface Joiner {
  readonly id: string;
  readonly name: string;
}

/** The active technicians who have no kit yet, by name. */
export async function joiners(db: D1Database): Promise<Joiner[]> {
  const { results } = await db
    .prepare(
      `SELECT t.id, t.name FROM technicians t WHERE t.active = 1 AND NOT ${hasKit("t.id")}
       ORDER BY t.name COLLATE NOCASE`,
    )
    .all<Joiner>();
  return results;
}

/** What each place holds to send, in whole SKUs: of a tool, the pieces not in repair. */
export interface HeldToSend {
  readonly place: Place;
  readonly code: string;
  readonly quantity: number;
}

/** What every place but the kits holds to send. */
export async function heldToSend(db: D1Database): Promise<HeldToSend[]> {
  const { results } = await db
    .prepare(
      `SELECT b.place, b.consumable_code AS code, MIN(b.quantity / c.sku_size, COALESCE(u.pieces, b.quantity)) AS quantity
       FROM stock_balances b JOIN stock_places p ON p.id = b.place JOIN consumables c ON c.code = b.consumable_code
         LEFT JOIN (SELECT place, consumable_code, SUM(repair_since IS NULL) AS pieces FROM stock_units
           WHERE state = 'held' GROUP BY place, consumable_code) u
           ON c.tool = 1 AND u.place = b.place AND u.consumable_code = b.consumable_code
       WHERE p.kind <> 'kit' AND b.quantity > 0`,
    )
    .all<HeldToSend>();
  return results;
}

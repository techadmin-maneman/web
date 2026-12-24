// Every foreign key in the schema is NO ACTION: deleting a row that another
// row points at fails the statement, and the whole batch it runs in. It
// stopped the cron once a revoked phone's session was due for deletion, and
// every erasure of a client with a check-in or a number change. So for each
// table the code deletes from, every reference to it must be dealt with first,
// in the same batch, and this holds the code to a written answer for each. A
// new DELETE, or a new reference to a table the code deletes from, fails here
// until it has one (docs/migrations.md).

import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { databaseThrough } from "./migrations.ts";

/** "child.column -> parent": how the rows pointing at a deleted row are dealt with first. */
/**
 * A city's row goes in a rename, after every row naming it has moved to the new one, or deleted while nothing but its
 * own settings names it (src/domain/cities/city-delete.ts).
 */
const RENAMED = "moved to a renamed city's new name first; a city one names is never deleted";
/** A city's own settings, which go with it. */
const OWN = "moved to a renamed city's new name first, or deleted first, in the batch that deletes the city";
/** A zone renamed moves what names it; one something names is never deleted (src/domain/cities/zones.ts). */
const ZONED = "moved to a renamed zone's new name first; a zone one names is never deleted";

/** A flow takes people from its first publish on, and is deleted only before it. */
const NEVER_IN_IT = "a flow anyone was in has been published, and the delete asks that it never was";

const HANDLED: Readonly<Record<string, string>> = {
  // A technician deleted with nothing worked (src/domain/dispatch/technician-roster.ts): their asks for leave first.
  "leave_requests.technician_id -> technicians": "deleted first, in the same batch",
  "leave_requests.leave_id -> technician_leave": "deleted first, in the same batch",
  "visit_positions.technician_id -> technicians": "deleted first, in the same batch",
  // An SOS is kept as a record of the technician's: one who sent any has work, and is never deleted.
  "sos_alerts.technician_id -> technicians": "a technician with an SOS has work, and the delete asks for none",
  "kit_deliveries.technician_id -> technicians": "a technician sent anything has work, and the delete asks for none",
  "kit_deliveries.from_place -> stock_places":
    "a kit is deleted with its technician, and one anything left has movements: its technician has work",
  "kit_template_lines.template_id -> kit_templates": "deleted first, in the same batch",
  "kit_requests.technician_id -> technicians": "a technician who asked for kit has work, and the delete asks for none",
  "fit_sign_offs.technician_id -> technicians":
    "a technician who asked for a sign-off has work, and the delete asks for none",
  "visit_ratings.technician_id -> technicians":
    "a technician whose visit was rated has work, and the delete asks for none",
  "reschedule_requests.technician_id -> technicians":
    "a technician who asked to move a visit has work, and the delete asks for none",
  // An erasure deletes a client's notes in one statement (src/domain/privacy/erasure-statements.ts).
  "staff_notes.replaces -> staff_notes": "deleted together, in the one statement",
  // The retention job's deletes of old rows (src/domain/privacy/retention.ts): a message held as a no-show's or a
  // move's evidence stays; a stranger's chat goes with its messages, and not while a city matter names it.
  "no_show_cases.message_id -> outbound_messages": "kept: not deleted while one names it",
  "dispatch_moves.message_id -> outbound_messages": "kept: not deleted while one names it",
  // A flow deleted before its first publish (src/domain/flows/publishing.ts).
  "flow_versions.flow_id -> flows": "deleted first, in the same batch",
  "call_wordings.flow_id -> flows": "deleted first, in the same batch",
  "flow_runs.flow_id -> flows": NEVER_IN_IT,
  "calls.flow_id -> flows": NEVER_IN_IT,
  "call_asks.flow_id -> flows": NEVER_IN_IT,
  // An erasure's runs of a flow (src/domain/privacy/erasure-statements.ts).
  "flow_steps_done.run_id -> flow_runs": "deleted first, in the same batch",
  "calls.flow_run_id -> flow_runs": "blanked first, in the same batch",
  "outbound_messages.flow_run_id -> flow_runs": "blanked first, in the same batch",
  // A flow's draft put aside (src/domain/flows/drafts.ts).
  "flow_runs.flow_id -> flow_versions": "a run names a version that went live, and only a draft that never did goes",
  "flow_runs.version -> flow_versions": "a run names a version that went live, and only a draft that never did goes",
  "chat_messages.conversation_id -> conversations": "deleted first, in the same batch",
  "city_matters.conversation_id -> conversations": "kept: not deleted while one names it",
  "client_reports.conversation_id -> conversations": "kept: not deleted while a report names it",
  // A city renamed (docs/decisions/0198-cities-as-data.md).
  "leads.city -> cities": RENAMED,
  "technicians.city -> cities": RENAMED,
  "city_blackouts.city -> cities": OWN,
  "visit_pay_rates.city -> cities": OWN,
  "spend_entries.city -> cities": RENAMED,
  "campaign_links.city -> cities": RENAMED,
  // Touches and visitors (docs/decisions/0288-attribution-and-conversions.md): retention deletes only a visitor no
  // number ever named, with the touches no person has, the touches first.
  "touches.visitor_id -> visitors": "deleted first, in the same batch",
  "leads.touch_id -> touches": "kept: retention deletes only touches no person has, and a lead's is its person's",
  "person_attribution.first_touch_id -> touches":
    "kept: retention deletes only touches no person has, and an attribution's are its person's",
  "person_attribution.last_touch_id -> touches":
    "kept: retention deletes only touches no person has, and an attribution's are its person's",
  "targets.city -> cities": RENAMED,
  "stock_places.city -> cities": RENAMED,
  "city_prices.city -> cities": OWN,
  "city_settings.city -> cities": OWN,
  "pincode_launches.city -> cities": RENAMED,
  // A zone renamed or deleted (docs/decisions/0283-changed-and-deleted-while-unused.md).
  "cities.zone -> zones": ZONED,
  "stock_places.zone -> zones": ZONED,
  // A pincode added by mistake, deleted while we do not go there and nothing names it.
  "pincode_launch_pincodes.pincode -> serviceable_pincodes":
    "src/domain/clients/pincode-delete.ts deletes a pincode only while no launch names it",
  // A pay grade goes only once nothing uses it (docs/decisions/0122-technician-pay-per-visit.md).
  "technicians.pay_grade_id -> pay_grades":
    "src/domain/field/technician-pay.ts deletes a grade only while no technician holds it",
  "technician_grades.grade_id -> pay_grades":
    "src/domain/field/technician-pay.ts deletes a grade only while no technician's grade names it",
  "technician_grades.technician_id -> technicians":
    "src/domain/dispatch/technician-roster.ts deletes their grades first",
  "visit_pay_rates.grade_id -> pay_grades":
    "src/domain/field/technician-pay.ts deletes a grade only while no rate names it",
  "technician_devices.session_id -> sessions":
    "src/scheduled/sweeper.ts clears it in the batch that deletes the session",
  "client_push_subscriptions.session_id -> sessions":
    "src/scheduled/sweeper.ts deletes it in the batch that deletes the session, before the session",
  "photos.photo_set_id -> photo_sets": "src/domain/privacy/erasure.ts deletes a set's photographs first",
  "checkins.address_id -> addresses":
    "src/domain/privacy/erasure.ts blanks an address a check-in points at, and keeps it",
  "otp_challenges.number_change_id -> number_change_requests":
    "src/domain/privacy/erasure.ts deletes the change's codes first",
  // A technician added by mistake goes with what is theirs alone, and never once any work of theirs is recorded.
  "otp_challenges.technician_id -> technicians":
    "src/domain/dispatch/technician-roster.ts deletes their sign-in codes first",
  "technician_devices.technician_id -> technicians":
    "src/domain/dispatch/technician-roster.ts deletes their phones first",
  "tech_alerts.technician_id -> technicians": "src/domain/dispatch/technician-roster.ts deletes their alerts first",
  "tech_alert_kinds_off.technician_id -> technicians":
    "src/domain/dispatch/technician-roster.ts deletes the kinds they turned off first",
  "push_subscriptions.device_id -> technician_devices":
    "src/domain/dispatch/technician-roster.ts deletes their phones' pushes before their phones",
  "technician_leave.technician_id -> technicians": "src/domain/dispatch/technician-roster.ts deletes their leave first",
  "technician_hours.technician_id -> technicians": "src/domain/dispatch/technician-roster.ts deletes their week first",
  "job_events.device_id -> technician_devices":
    "src/domain/dispatch/technician-roster.ts deletes no phone of a technician a job event names",
  "appointments.technician_id -> technicians":
    "src/domain/dispatch/technician-roster.ts refuses to delete a technician it names",
  // Left at a visit's close, by a technician the visit names, so never one the roster deletes.
  "client_alerts.technician_id -> technicians":
    "src/domain/dispatch/technician-roster.ts refuses to delete a technician a visit names",
  "handoff_notes.technician_id -> technicians":
    "src/domain/dispatch/technician-roster.ts refuses to delete a technician a visit names",
  "slot_holds.technician_id -> technicians":
    "src/domain/dispatch/technician-roster.ts refuses to delete a technician it names",
  "checkins.technician_id -> technicians":
    "src/domain/dispatch/technician-roster.ts refuses to delete a technician it names",
  "job_events.technician_id -> technicians":
    "src/domain/dispatch/technician-roster.ts refuses to delete a technician it names",
  "dispatch_moves.was_technician_id -> technicians":
    "src/domain/dispatch/technician-roster.ts refuses to delete a technician it names",
  "dispatch_moves.now_technician_id -> technicians":
    "src/domain/dispatch/technician-roster.ts refuses to delete a technician it names",
  "move_proposals.technician_id -> technicians":
    "src/domain/dispatch/technician-roster.ts refuses to delete a technician it names",
  "slot_claims.technician_id -> technicians":
    "src/domain/dispatch/technician-roster.ts refuses to delete a technician it names",
  "stock_movements.technician_id -> technicians":
    "src/domain/dispatch/technician-roster.ts refuses to delete a technician it names",
  "stock_transfers.from_place -> stock_places":
    "src/domain/dispatch/technician-roster.ts deletes only a kit nothing has moved, which no transfer names",
  "stock_transfers.to_place -> stock_places":
    "src/domain/dispatch/technician-roster.ts deletes only a kit nothing has moved, which no transfer names",
  "stock_places.parent_id -> stock_places":
    "src/domain/dispatch/technician-roster.ts deletes only a kit, which no place hangs from",
  "stock_movements.place_id -> stock_places":
    "src/domain/dispatch/technician-roster.ts deletes only a kit, which no row names by place_id",
  "purchase_orders.delivery_place_id -> stock_places":
    "src/domain/dispatch/technician-roster.ts deletes only a kit, and an order is never delivered to a kit",
  "plan_lines.from_place -> stock_places":
    "src/domain/dispatch/technician-roster.ts deletes only a kit, and a plan line moves stock only between stockrooms and the warehouse",
  "plan_lines.to_place -> stock_places":
    "src/domain/dispatch/technician-roster.ts deletes only a kit, and a plan line moves stock only between stockrooms and the warehouse",
  "hair_profiles.technician_id -> technicians":
    "src/domain/dispatch/technician-roster.ts: the key itself refuses the batch, and nothing is deleted",
  // A package added by mistake goes with its services, and with an add-on's own minutes on them.
  "add_on_minutes.kind -> services": "src/domain/booking/packages-console.ts deletes an add-on's minutes on them first",
  "add_on_minutes.tier -> services": "src/domain/booking/packages-console.ts deletes an add-on's minutes on them first",
  // A consumable added by mistake goes with what services were set to use of it, and never once anything else names it.
  "consumable_usage.consumable_code -> consumables":
    "src/domain/inventory/consumables.ts deletes each service's use of it first",
  "hair_systems.code -> consumables": "src/domain/inventory/consumables.ts deletes a hair system's spec first",
  "add_ons.consumable -> consumables":
    "src/domain/inventory/consumables.ts: the key itself refuses the batch, answered as in use, and nothing is deleted",
  "stock_movements.consumable_code -> consumables":
    "src/domain/inventory/consumables.ts refuses to delete one it names",
  "stock_balances.consumable_code -> consumables": "src/domain/inventory/consumables.ts refuses to delete one it names",
  "stock_transfers.consumable_code -> consumables":
    "src/domain/inventory/consumables.ts refuses to delete one a movement names, and a transfer comes only with one",
  "po_lines.consumable_code -> consumables": "src/domain/inventory/consumables.ts refuses to delete one an order names",
  "count_lines.consumable_code -> consumables":
    "src/domain/inventory/consumables.ts refuses to delete one a count line names: the foreign key refuses its batch, answered in_use",
  "kit_template_lines.consumable_code -> consumables":
    "src/domain/inventory/consumables.ts refuses to delete one a template holds: the foreign key refuses its batch, answered in_use",
  "plan_lines.consumable_code -> consumables":
    "src/domain/inventory/consumables.ts refuses to delete one a plan line names: the foreign key refuses its batch, answered in_use",
  "forecast_lines.run_id -> forecast_runs":
    "src/domain/purchasing/forecast.ts deletes an old run's lines before the run",
  "custom_orders.consumable_code -> consumables":
    "src/domain/inventory/consumables.ts refuses to delete one an order names, and a custom order's code is named by its order's line",
  "supplier_claims.consumable_code -> consumables":
    "src/domain/inventory/consumables.ts refuses to delete one an order names, and a claim comes only from an order's line",
  "supplier_items.consumable_code -> consumables":
    "src/domain/inventory/consumables.ts refuses to delete one a supplier lists",
  "stock_units.consumable_code -> consumables":
    "src/domain/inventory/consumables.ts refuses to delete one a movement names, and a unit comes only with stock that moved",
  "stock_lots.consumable_code -> consumables":
    "src/domain/inventory/consumables.ts refuses to delete one a movement names, and a lot comes only with a delivery",
  "consumables_used.consumable_code -> consumables":
    "src/domain/inventory/consumables.ts refuses to delete one it names",
  // A discount code made by mistake, and never once a booking has taken it.
  "discount_code_uses.code_id -> discount_codes":
    "src/domain/money/discount-codes.ts refuses to delete a code a use names",
  "referral_channels.discount_code_id -> discount_codes":
    "src/domain/money/discount-codes.ts refuses to delete a code a partner names",
  "campaign_links.discount_code_id -> discount_codes":
    "src/domain/money/discount-codes.ts refuses to delete a code a campaign link names",
  // A campaign link made by mistake, and never once anything came through it or was spent on it.
  "touches.link_id -> campaign_links": "src/domain/growth/campaign-links.ts refuses to delete a link a touch names",
  "person_attribution.tagged_link_id -> campaign_links":
    "src/domain/growth/campaign-link-delete.ts refuses to delete a link someone is tagged to",
  "spend_entries.link_id -> campaign_links":
    "src/domain/growth/campaign-links.ts refuses to delete a link a spend entry names",
  "library_versions.file_id -> library_files":
    "src/domain/calls/library-files.ts deletes only a file no item took; one an item had keeps its row",
  // Someone who only wrote to us, marked not a client: a WhatsApp lead goes, and a try-on names its own lead.
  "tryon_jobs.lead_id -> leads": "src/domain/clients/not-a-client.ts deletes only a lead whose source is WhatsApp",
  // A member of staff taken off the list.
  "staff_push_subscriptions.email -> staff": "src/domain/ops/staff.ts deletes their phones first",
  "staff_roles.email -> staff": "src/domain/ops/staff.ts deletes their roles first",
  "role_levels.role_id -> roles": "src/domain/ops/roles.ts deletes a role's levels first",
};

function sourceFiles(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = `${folder}/${entry.name}`;
    if (entry.isDirectory()) return sourceFiles(path);
    return path.endsWith(".ts") ? [path] : [];
  });
}

/** Every table a statement in src/ deletes rows from. */
function deletedFrom(): Set<string> {
  const tables = new Set<string>();
  for (const file of sourceFiles("src")) {
    for (const match of readFileSync(file, "utf8").matchAll(/\bDELETE\s+FROM\s+(\w+)/gi)) tables.add(match[1] ?? "");
  }
  return tables;
}

/** Every foreign key in the migrated schema, as "child.column -> parent". */
function references(): { key: string; parent: string }[] {
  const db = databaseThrough();
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[];
  return tables.flatMap(({ name }) => {
    const keys = db.prepare(`PRAGMA foreign_key_list("${name}")`).all() as { table: string; from: string }[];
    return keys.map((key) => ({ key: `${name}.${key.from} -> ${key.table}`, parent: key.table }));
  });
}

describe("deleting rows that other rows point at", () => {
  const deleted = deletedFrom();
  const pointing = references().filter((reference) => deleted.has(reference.parent));

  it("finds the deletes it guards", () => {
    expect([...deleted]).toEqual(expect.arrayContaining(["sessions", "addresses", "number_change_requests"]));
  });

  it("deals with every reference to a table the code deletes from", () => {
    expect(pointing.map((reference) => reference.key).filter((key) => !(key in HANDLED))).toEqual([]);
  });

  it("names no reference that has gone, or that points at a table nothing deletes from", () => {
    const live = new Set(pointing.map((reference) => reference.key));
    expect(Object.keys(HANDLED).filter((key) => !live.has(key))).toEqual([]);
  });
});

// No statement on the five-minute cron's path, or on the requests made while a
// client pays, reads a whole table that keeps growing. The cron runs 288 times
// a day in each environment, and past 5 million rows read a day D1 refuses
// every query until midnight UTC (ADR 0009, migration 0037).
//
// Each statement is read out of the source, where it is passed to .prepare(),
// and planned by SQLite against every migration. It passes when every table it
// scans is one of the few that stay small, or when it walks a partial index,
// which holds only the rows still waiting. The cron's path is every module
// cron.ts imports, followed import by import, so a module joins it without
// being listed. test/worker/jobs/cron-reads.test.ts measures the same thing from the
// other side, over a history that must hold a row in every growing table the
// path names, which is checked here too.

import { readFileSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import * as STATUSES from "../../../src/config/statuses.ts";
import { secondDemoSql, stillToHappen } from "../../../src/domain/booking/availability.ts";
import {
  graceEnds,
  heldOnLink,
  keepingItsTime,
  ownUnpaid,
  paidNotBooked,
} from "../../../src/domain/booking/hold-stages.ts";
import { dayBefore, putBackPrice } from "../../../src/domain/money/price-book.ts";
import { dayPutBack } from "../../../src/domain/platform/put-back.ts";
import { heardFailedSince, oweAdvances } from "../../../src/domain/money/advance-links.ts";
import { fittedOn } from "../../../src/domain/money/custom-order-invoice.ts";
import { paidAnotherWay } from "../../../src/domain/money/link-row.ts";
import { owed, unsettled } from "../../../src/domain/money/refunds-owed.ts";
import { attributionStatements } from "../../../src/domain/merging/merge-attribution.ts";
import { endStatements, moveStatements, upkeepStatements } from "../../../src/domain/merging/merge-records.ts";
import { openRuns } from "../../../src/domain/flows/open-runs.ts";
import { NO_PLACE, placeSet, stepOf } from "../../../src/domain/flows/run-places.ts";
import { callWeek, kindWeeks } from "../../../src/domain/calls/call-weeks.ts";
import { callsToReview } from "../../../src/domain/calls/reviewing-calls.ts";
import { callsToUsLines } from "../../../src/domain/timeline/call-lines.ts";
import { consentLines } from "../../../src/domain/timeline/consent-lines.ts";
import { callMarksOf } from "../../../src/domain/visits/call-marks.ts";
import { consentRecordsOf } from "../../../src/domain/clients/profile.ts";
import { figuresOf, serveTimed } from "../../../src/domain/flows/timed.ts";
import { hasHairQuestionsSql } from "../../../src/domain/clients/hair-profiles.ts";
import { notAClientSql, onlyWroteSql } from "../../../src/domain/clients/not-a-client.ts";
import { isAskedBefore } from "../../../src/domain/visits/hair-questions.ts";
import { creditSpentOn } from "../../../src/domain/visits/visit-facts.ts";
import { missedDayOver } from "../../../src/domain/visits/visit-begun.ts";
import { wroteSince } from "../../../src/domain/care/chat-opened.ts";
import { lastReplyAt, priorityColumns, waitsOnUs } from "../../../src/domain/care/waiting-chats.ts";
import { idWithinReach, visitCity } from "../../../src/domain/clients/places.ts";
import { addressThen } from "../../../src/domain/dispatch/day-drives.ts";
import { tierOf } from "../../../src/config/visit-types.ts";
import { indiaDateSql } from "../../../src/lib/india-time.ts";
import { hasNumberSql } from "../../../src/lib/mobile.ts";
import {
  numbersOfSql,
  personOfNumberSql,
  recordsOfSql,
  signInNumberSql,
  standingRecordSql,
  whoCalledSql,
} from "../../../src/lib/second-numbers.ts";
import { createLogger } from "../../../src/log.ts";
import { CREDIT_REMINDER_DAYS } from "../../../src/policy/credit-reminders.ts";
import { CHECK_IN_DAYS } from "../../../src/policy/follow-ups.ts";
import { DAY_BEFORE_REMINDER_HOUR } from "../../../src/policy/job-visibility.ts";
import { NEXT_VISIT_DAYS } from "../../../src/policy/next-visit.ts";
import { OWN_PATCH_NUDGE_DAYS } from "../../../src/policy/own-patch.ts";
import { PERSON_LIMITS } from "../../../src/policy/person-limits.ts";
import { PROMOTION_TIMES } from "../../../src/policy/promotion-times.ts";
import { SOURCES } from "../flows/sources.ts";
import { databaseThrough } from "./migrations.ts";

/**
 * Each module the entry imports, and each one those import in turn: every statement the entry could run is in one of
 * them. A type-only import runs nothing, so it is not followed.
 */
function importedBy(entry: string): string[] {
  const seen = new Set<string>();
  const follow = (file: string): void => {
    if (seen.has(file)) return;
    seen.add(file);
    const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.ES2022, true);
    for (const statement of source.statements) {
      const imported = runtimeImport(statement);
      if (imported !== null) follow(path.posix.join(path.posix.dirname(file), imported));
    }
  };
  follow(entry);
  return [...seen].sort();
}

/** The local module an import or re-export loads when it runs; null for a package, or for types alone. */
function runtimeImport(statement: ts.Statement): string | null {
  let specifier: ts.Expression | undefined;
  if (ts.isImportDeclaration(statement) && statement.importClause?.phaseModifier !== ts.SyntaxKind.TypeKeyword) {
    specifier = statement.moduleSpecifier;
  }
  if (ts.isExportDeclaration(statement) && !statement.isTypeOnly) specifier = statement.moduleSpecifier;
  if (specifier === undefined || !ts.isStringLiteral(specifier)) return null;
  return specifier.text.startsWith(".") ? specifier.text : null;
}

/** The meter hands on each statement it is given, so it prepares none of its own. */
const NOT_STATEMENTS = new Set(["src/lib/d1-meter.ts"]);

const CRON_PATH = importedBy("src/scheduled/cron.ts").filter((file) => !NOT_STATEMENTS.has(file));

/** A payment and what it pays for: the hold page polls these while the client pays. */
const PAYMENT_PATH = [
  "src/domain/booking/bookings.ts",
  "src/domain/money/payments.ts",
  "src/domain/visits/visit-changes.ts",
  "src/domain/booking/hold-slot.ts",
  "src/domain/booking/occupancy.ts",
  "src/domain/visits/visit-times.ts",
  "src/domain/booking/services.ts",
  "src/routes/client/payments.ts",
];

/** Tables that grow with the team or the reference data, not with each client or visit. */
const SMALL_TABLES = new Set([
  // What changed about clients in a flow, each gone a minute or two after it was looked at (src/domain/flows/moving.ts).
  "flow_events",
  // The kinds of call, a version of one each time it is approved, and one agent each at the provider.
  "call_kinds",
  "call_rules",
  "call_kind_versions",
  "call_agents",
  // The PostHog cohorts Growth marks for the console: a few dozen at most.
  "usage_cohorts",
  "technicians",
  "technician_devices",
  "technician_leave",
  // A row a day of a technician's own week, seven at most each.
  "technician_hours",
  // The Care team's leave and weekly days off: a few rows a member a year, and seven days off at most each.
  "care_leave",
  "care_weekly_off",
  // One or two Frappe applications a leave, as technician_leave grows; and the hourly pass's two marks.
  "hr_leave_links",
  "hr_sync_marks",
  // A row a month sent to Frappe's payroll; and the rates a visit pays, a grade, kind and city each, by date.
  "hr_payroll_sends",
  "visit_pay_rates",
  // A row each expense report paid with salary: a few a person a month.
  "hr_reimbursements",
  // A row a Payroll Entry posted to Books, one or two a month; and payroll's work in flight, a row or two at once.
  "hr_payroll_postings",
  "hr_claims",
  "cities",
  // Each city's learned drive times: a row a city, weekday or weekend, and hour, 48 at most.
  "drive_factors",
  "zones",
  "serviceable_pincodes",
  // India Post's pincodes, refreshed a quarter, and the cron reads none of them. They are some twenty thousand, so what
  // the console reads of them is held to a ceiling in test/worker/ops/city-reads.test.ts.
  "pincode_directory",
  "ops_settings",
  "ops_settings_snapshot",
  "fsm_items",
  // A row a service, which grows with what ops sell, not with who buys it (docs/decisions/0085-services-ops-can-edit.md).
  "services",
  // A row a package, which grows with what ops sell, as services does (docs/decisions/0211-packages.md).
  "packages",
  // A row an add-on ops offer, the kinds it goes with and a service's own minutes for it, which grow with what ops sell
  // (docs/decisions/0431-add-ons.md).
  "add_ons",
  "add_on_visits",
  "add_on_minutes",
  // What ops set: prices as they change, the day's windows, closed days, the job sheet's lists and the consumables.
  "price_book",
  "slot_times",
  "visit_blackouts",
  "checklist_items",
  "partial_reasons",
  "lost_reasons",
  "not_fitted_reasons",
  "failure_reasons",
  // A row a product a time Finance set its cost.
  "standard_costs",
  // A row a city, month and measure.
  "targets",
  "consumables",
  "consumable_usage",
  // A row a hair system stock code ops range, or a custom order's spec: the catalogue, as consumables is.
  "hair_systems",
  // A row a planning period, let go after the learning days: a few dozen at most.
  "forecast_runs",
  // An erasure Care have still to finish in the CRM, gone once they close its task: a handful a day at most.
  "erasure_follow_ups",
  // A row a place stock is kept: the warehouse, each hub and stockroom, and a kit a technician.
  "stock_places",
  // What Growth sets on the Words page, a row an edit: it grows with ops' work, not with clients.
  "word_versions",
  // A row a version of a WhatsApp template, and one a language it is in.
  "message_template_versions",
  "message_template_texts",
  // A row a new wording ops give a message, and one a language: they grow with ops' work, not with clients.
  "message_wordings",
  "message_wording_texts",
  // A row a message ops write themselves: they grow with ops' work, not with clients.
  "flow_messages",
  // A row a flow of messages, and one a version of it: they grow with ops' work, not with clients.
  "flows",
  "flow_versions",
  // One row for each Zoho product.
  "zoho_access_tokens",
  "cron_jobs",
  "cron_runs",
  // One row, how far the pass that closes expired credits has got.
  "credit_expiry_cursor",
  // One row, what the apps' buckets hold (docs/decisions/0093-the-storage-meter.md).
  "storage_meter",
  // One row, the dispatch board's version.
  "board_version",
  // The Staff list, and the names the Care team go by: a row a member of staff, not a client.
  "staff",
  // A row a link Growth make, for an ad or a society's day.
  "campaign_links",
  // The phones that take a Care person's lead pushes: a few for each of the Care team.
  "staff_push_subscriptions",
  "care_names",
  // What a city sets apart (docs/decisions/0198-cities-as-data.md): a row a city and rule, a city's price as it
  // changes, and a GST registration a state.
  "city_settings",
  "city_prices",
  "gst_registrations",
]);

/** Statements that do read a whole table, each with why that is all right. */
const ALLOWED = [
  // The newest publish alone, the first row of its index by time.
  { file: "src/domain/words/publish.ts", sql: "FROM site_word_publishes" },
  // What one pass of a flow came to, handed over as JSON lists (docs/decisions/0439-the-flow-engine.md): at most 500
  // runs entered, and the few steps of a pass; each row they name is found by its key.
  { file: "src/domain/flows/runs.ts", sql: "FROM json_each(?2) entered JOIN flow_runs r" },
  { file: "src/domain/flows/runs.ts", sql: "FROM json_each(?1) s" },
  { file: "src/domain/messages/queued-messages.ts", sql: "FROM json_each(?1) m JOIN flow_steps_done d" },
  {
    // A paid custom order's purchase order, drafted once: the guard reads the custom order by its key. The scan is SQLite's
    // look for custom orders pointing at the new purchase order, which it skips while no foreign key is broken.
    file: "src/domain/purchasing/custom-order-po.ts",
    sql: "WHERE EXISTS (SELECT 1 FROM custom_orders WHERE id = ?8 AND po_id IS NULL AND state = 'paid')",
  },
  {
    // A visit booked without FSM, written only while its hold waits: the guard reads the hold by its key. The scan is
    // SQLite's look for holds pointing at the new visit, which it skips while no foreign key is broken.
    file: "src/domain/booking/bookings.ts",
    sql: "WHERE EXISTS (SELECT 1 FROM slot_holds WHERE id = ?12 AND state = 'held')",
  },
  // The cities of India: each steps from one name to the next by the index, and the scans are of the names it has found.
  { file: "src/domain/clients/india-cities.ts", sql: "WITH RECURSIVE districts (state, district) AS" },
  { file: "src/domain/clients/india-cities.ts", sql: "WITH RECURSIVE states (name) AS" },
  // The console's own lists, in modules the cron imports for something else; the cron never runs them.
  { file: "src/domain/booking/waitlist.ts", sql: "FROM waitlist_entries w LEFT JOIN serviceable_pincodes p" },
  // Those staff have said are in a city, as ops switch it off: never the cron's, whose launches only switch one on.
  { file: "src/domain/booking/city-waitlist.ts", sql: "FROM people p WHERE p.said_city = ?1 AND" },
  // The Care team page's clients a member, which the HR sync's module imports for the Care team's leave.
  { file: "src/domain/care/cover.ts", sql: "SELECT email, COUNT(*) AS clients FROM care_owners GROUP BY email" },
  { file: "src/domain/booking/waitlist.ts", sql: "FROM waitlist_entries w JOIN people p ON p.id = w.person_id WHERE" },
  { file: "src/domain/no-shows/no-shows.ts", sql: "FROM no_show_cases n JOIN checkins c ON c.id = n.checkin_id" },
  { file: "src/domain/money/discount-codes.ts", sql: "AS uses, (SELECT COALESCE(SUM(u.amount_off), 0)" },
  // A custom order refunded from the console, in a module the cron imports for the refund message; the cron never runs it.
  { file: "src/domain/money/custom-order-refunds.ts", sql: "JOIN supplier_claims c ON c.receipt_line_id = r.id" },
  { file: "src/domain/care/remedies.ts", sql: "FROM remedies r JOIN people p ON p.id = r.person_id" },
  // The weekly backup's list of tables, indexes and triggers, and each table's keys: SQLite's own catalogue, a row a
  // table, index or trigger.
  { file: "src/domain/platform/backups.ts", sql: "FROM sqlite_master m LEFT JOIN pragma_foreign_key_list(m.name) f" },
  // The reporting copy reads every client, visit and payment, once a night in the hour from 3 am in India
  // (docs/decisions/0146-the-nightly-analytics-copy.md).
  { file: "src/domain/analytics/nightly.ts", sql: "SELECT id FROM people WHERE test_record = 0 AND erased_at IS NULL" },
  { file: "src/domain/analytics/rows.ts", sql: "FROM people p WHERE p.test_record = 0 AND p.erased_at IS NULL" },
  { file: "src/domain/analytics/rows.ts", sql: "FROM appointments a JOIN people p ON p.id = a.person_id" },
  { file: "src/domain/analytics/rows.ts", sql: "FROM payments y JOIN people p ON p.id = y.person_id" },
  { file: "src/domain/analytics/care-cases.ts", sql: "FROM grievances g JOIN people p ON p.id = g.person_id" },
  { file: "src/domain/analytics/care-cases.ts", sql: "FROM task_spans s" },
  { file: "src/domain/analytics/leads.ts", sql: "FROM leads l LEFT JOIN addresses d ON d.person_id = l.person_id" },
  { file: "src/domain/analytics/pieces.ts", sql: "FROM pieces c JOIN people p ON p.id = c.person_id" },
  { file: "src/domain/analytics/client-months.ts", sql: "FROM appointments a JOIN people p ON p.id = a.person_id" },
  { file: "src/domain/analytics/credits.ts", sql: "FROM credit_ledger c JOIN people p ON p.id = c.person_id" },
  {
    file: "src/domain/analytics/stock.ts",
    sql: "FROM stock_movements m JOIN consumables c ON c.code = m.consumable_code",
  },
  { file: "src/domain/analytics/stock.ts", sql: "FROM appointments a JOIN technicians t ON t.id = a.technician_id" },
  { file: "src/domain/analytics/spend.ts", sql: "FROM partner_payouts WHERE amount > 0" },
  { file: "src/domain/analytics/spend.ts", sql: "FROM credit_ledger r JOIN credit_ledger g ON g.id = r.grant_id" },
  // The new tasks a night's look at the board found, handed over as a JSON list (docs/decisions/0147-task-spans.md).
  { file: "src/domain/ops/task-spans.ts", sql: "FROM json_each(?1) t WHERE NOT EXISTS" },
  // The tasks an action or a look found gone, handed over as a JSON list (docs/decisions/0434-task-exits.md).
  { file: "src/domain/ops/task-exits.ts", sql: "FROM json_each(?1) t" },
  { file: "src/domain/ops/task-spans.ts", sql: "FROM json_each(?1) t JOIN task_spans s ON s.id =" },
];

/**
 * Statements with a part only known when they run, which SQLite cannot plan from the source, each with why it reads
 * no growing table from end to end.
 */
const UNPLANNED = [
  // A flow's runs entered and read, over its source's own SQL: planned as a pass builds them, below.
  { file: "src/domain/flows/runs.ts", source: "FROM (${starts.sql}) s" },
  { file: "src/domain/flows/open-runs.ts", source: "FROM flow_runs r JOIN people p ON p.id = r.person_id" },
  // The days closed or opened again: some dates of one small table, the closed days.
  { file: "src/domain/platform/audit.ts", source: "FROM (${over.rows}) HAVING COUNT(*) > 0" },
  // The weekly backup reads every table whole, a page at a time, once a week in the hour from 3 am in India.
  { file: "src/domain/platform/backups.ts", source: "SELECT * FROM ${quoted(table.name)}" },
  { file: "src/domain/platform/backups.ts", source: "SELECT rowid AS backup_rowid, * FROM ${quoted(table.name)}" },
  // An entry written only if the row it is about was: that row, by its key.
  { file: "src/domain/platform/audit.ts", source: "SELECT 1 FROM ${written.table} WHERE id = ?10" },
  // Deleting a technician added by mistake, from the console alone: each statement of theirs, by their ID, while
  // nothing records work of theirs. The HR sync imports the module for adding and switching off.
  { file: "src/domain/dispatch/technician-roster.ts", source: "${statement} AND NOT ${HAS_WORK}" },
  { file: "src/domain/platform/audit.ts", source: "SELECT 1 FROM ${deleted.table} WHERE ${deleted.column} = ?10" },
  { file: "src/domain/platform/audit.ts", source: "SELECT 1 FROM ${ruled.table} WHERE id = ?10 AND ruling_id = ?11" },
  {
    file: "src/domain/platform/audit.ts",
    source: "SELECT 1 FROM ${stamped.table} WHERE id = ?10 AND ${stamped.column} = ?1",
  },
  {
    file: "src/domain/no-shows/ruling-claims.ts",
    source: "SELECT 1 FROM ${ruled.table} WHERE id = ?6 AND ruling_id = ?7",
  },
  // The person's latest consent for the purpose, by consents_by_person; the person, the call and their stops by index too.
  { file: "src/domain/privacy/consents.ts", source: "${ruleCondition(answer.rule, person, givenAt.sql)}" },
  // A client's versions, by hair_profiles_by_person; a version written, by its key, the client found by theirs.
  { file: "src/domain/clients/hair-profiles.ts", source: 'latestIdQuery("?1")' },
  { file: "src/domain/clients/hair-profiles.ts", source: "UPDATE hair_profiles SET ${blanked} WHERE person_id = ?1" },
  { file: "src/domain/clients/hair-profiles.ts", source: "SELECT ${placeholders} WHERE ${NOT_ERASED}" },
  // A record's city, for the console: the record by its key, its city by indexed lookups. The cron never runs it.
  { file: "src/domain/clients/places.ts", source: "FROM ${table} record WHERE record.id = ?1" },
  // The Tasks board, read once a night by the task spans job, as the console reads it at each look
  // (docs/decisions/0147-task-spans.md), each queue kept to the caller's cities by each task's record, by its key.
  { file: "src/domain/ops/tasks.ts", source: "read(arms, kept)" },
  // One reason list's row, by its code (docs/decisions/0149-lost-reasons.md).
  { file: "src/domain/field/job-sheet-settings.ts", source: "INSERT INTO ${REASON_LISTS[which.list].table}" },
  // A week of each kind of call, over the calls and the counts a team sees (./calls-counted.ts): planned as it is read, below.
  { file: "src/domain/calls/call-weeks.ts", source: "WITH ${COUNTED}" },
  { file: "src/domain/calls/call-weeks.ts", source: "FROM call_kinds k WHERE ${PLACED_BEFORE}" },
  // One kind's agent, by its key, while the job has it: the columns a step came to.
  { file: "src/domain/calls/keeping-agents.ts", source: "UPDATE call_agents SET ${sets} WHERE kind_id = ?1" },
  // A person written once for their number, by its key, or left as they are.
  { file: "src/domain/clients/people.ts", source: "ON CONFLICT (mobile_e164) ${held}" },
  // A price or a retirement put back by its Undo, by the thing's key: planned as each is built, below.
  { file: "src/domain/money/price-book.ts", source: "FROM ${table} WHERE ${DAYS_OF[table]}" },
  { file: "src/domain/money/price-book.ts", source: "INSERT INTO ${table} (item, tier," },
  { file: "src/domain/money/price-book.ts", source: "SELECT EXISTS (SELECT 1 FROM ${table} WHERE ${which}" },
  { file: "src/domain/platform/put-back.ts", source: "UPDATE ${table} SET ${column} = ?1" },
  { file: "src/domain/platform/put-back.ts", source: "SELECT ${column} IS ?1 AS same FROM ${table}" },
  // Two records merged, and what came late to one: each statement handed to one prepare, and planned as it is built below.
  { file: "src/domain/clients/merged-address.ts", source: "sql" },
  { file: "src/domain/clients/merged-people.ts", source: "sql" },
  { file: "src/domain/merging/merge-attribution.ts", source: '${answers.join(", ")}' },
  { file: "src/domain/merging/merge-invites.ts", source: "sql" },
  { file: "src/domain/merging/merge-records.ts", source: "sql" },
  // One row inserted from an object's columns, its conflict clause at most reading the row's own key.
  { file: "src/lib/sql.ts", source: 'tail === "" ? sql : `${sql} ${tail}`' },
];

/** Where test/worker/jobs/cron-reads.test.ts keeps the history a cron run is measured against. */
const CRON_HISTORY = [
  { file: "test/worker/jobs/cron-reads.test.ts", name: "HISTORY" },
  { file: "test/worker/jobs/more-history.ts", name: "moreHistory" },
];

interface Statement {
  readonly where: string;
  readonly sql: string | null;
  /** What is passed to .prepare(), as written, its spaces collapsed. */
  readonly source: string;
}

const collapsed = (text: string): string => text.replace(/\s+/g, " ");

/** The SQL fragments the queries share, written out as each call site's arguments ask. */
const FRAGMENTS: Readonly<Record<string, (...names: never[]) => string>> = {
  addressThen,
  bookedAhead: STATUSES.bookedAhead,
  creditSpentOn,
  fittedOn,
  graceEnds,
  hasHairQuestionsSql,
  hasNumberSql,
  heardFailedSince,
  heldOnLink,
  idWithinReach,
  indiaDateSql,
  isAskedBefore,
  keepingItsTime,
  lastReplyAt,
  missedDayOver,
  notAClientSql,
  numbersOfSql,
  onlyWroteSql,
  oweAdvances,
  owed,
  paidAnotherWay,
  ownUnpaid,
  paidAtVisit: STATUSES.paidAtVisit,
  paidNotBooked,
  personOfNumberSql,
  placeSet,
  priorityColumns,
  recordsOfSql,
  secondDemoSql,
  signInNumberSql,
  standingRecordSql,
  stillToHappen,
  statusIn: STATUSES.statusIn,
  statusNotIn: STATUSES.statusNotIn,
  stepOf,
  tierOf,
  unsettled,
  visitCity,
  visitOwnPayment: STATUSES.visitOwnPayment,
  waitsOnUs,
  whoCalledSql,
  wroteSince,
};

/** The SQL constants a file imports, by name: those it declares are read where they stand. */
const IMPORTED = new Map<string, string>(Object.entries({ NO_PLACE }));

/** A status set a fragment is handed, by its name in src/config/statuses.ts. */
const STATUS_SETS = new Map<string, unknown>(Object.entries(STATUSES));

/** The SQL of every .prepare() in a file, with `${…}` filled from the file's own constants where it can be. */
function statementsIn(file: string): Statement[] {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.ES2022, true);
  const constants = new Map<string, ts.Expression>();
  const prepared: { where: string; argument: ts.Node | undefined }[] = [];

  const textOf = (node: ts.Node | undefined): string | null => {
    if (node === undefined) return null;
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
    if (ts.isIdentifier(node)) return textOf(constants.get(node.text)) ?? IMPORTED.get(node.text) ?? null;
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const fragment = FRAGMENTS[node.expression.text];
      // A name passed at run time, as `now`, plans the same as a parameter.
      const argumentOf = (argument: ts.Expression) =>
        (ts.isIdentifier(argument) ? STATUS_SETS.get(argument.text) : undefined) ?? textOf(argument) ?? "?";
      if (fragment !== undefined) return fragment(...(node.arguments.map(argumentOf) as never[]));
    }
    if (!ts.isTemplateExpression(node)) return null;
    // A list of placeholders built at run time plans the same as a single NULL.
    return node.templateSpans.reduce(
      (text, span) => text + (textOf(span.expression) ?? "NULL") + span.literal.text,
      node.head.text,
    );
  };

  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer !== undefined) {
      constants.set(node.name.text, node.initializer);
    }
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "prepare"
    ) {
      const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
      prepared.push({ where: `${file}:${String(line)}`, argument: node.arguments[0] });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  // Read once the whole file is walked, so a statement may use a constant declared below it.
  return prepared.map(({ where, argument }) => ({
    where,
    sql: textOf(argument),
    source: collapsed(argument?.getText() ?? ""),
  }));
}

/** Each table a statement names: by its alias where it has one, else by its own name. */
function tablesOf(sql: string): Map<string, string> {
  const tables = new Map<string, string>();
  const keywords =
    /^(ON|WHERE|JOIN|LEFT|INNER|CROSS|NATURAL|OUTER|ORDER|GROUP|HAVING|WINDOW|LIMIT|SET|USING|AND|OR|NOT|VALUES|SELECT|DEFAULT|UNION|EXCEPT|INTERSECT|RETURNING|INDEXED|DO)$/i;
  for (const match of sql.matchAll(/\b(?:FROM|JOIN|UPDATE|INTO)\s+(\w+)(?:\s+(?:AS\s+)?(\w+))?/gi)) {
    const [, table = "", alias] = match;
    const named = alias !== undefined && !keywords.test(alias) ? alias : table;
    tables.set(named, table);
  }
  return tables;
}

function isPartial(db: DatabaseSync, index: string): boolean {
  const row = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'index' AND name = ?").get(index) as
    { sql: string | null } | undefined;
  return /\bWHERE\b/i.test(row?.sql ?? "");
}

/** The tables a statement inserts into or updates. */
function writtenBy(sql: string): Set<string> {
  return new Set([...sql.matchAll(/\b(?:INTO|UPDATE)\s+(\w+)/gi)].map(([, table = ""]) => table));
}

/**
 * Whether a table the statement never reads by that name has rows pointing at one it writes. An insert whose rows
 * come from a SELECT plans a look through each table pointing at the one it writes, for rows pointing at the key it
 * writes; SQLite plans it and does not take it (test/worker/jobs/cron-reads.test.ts counts what is read). A table the
 * statement reads under an alias shows in the plan by the alias, so its own name there is the look.
 */
function pointsAtWritten(db: DatabaseSync, sql: string, table: string): boolean {
  if (tablesOf(sql).has(table)) return false;
  const written = writtenBy(sql);
  const keys = db.prepare(`PRAGMA foreign_key_list("${table}")`).all() as { table: string }[];
  return keys.some((key) => written.has(key.table));
}

/** What in a statement's plan reads a growing table from end to end; empty when nothing does. */
function fullReads(db: DatabaseSync, sql: string): string[] {
  const plan = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[];
  const tables = tablesOf(sql);
  const made = new Set([...sql.matchAll(/(?:\bWITH|,)\s+(\w+) AS \(\s*SELECT\b/g)].map(([, name]) => name));
  return plan
    .map((step) => step.detail)
    .filter((detail) => {
      const scan = /^SCAN (\S+)(?: USING (?:COVERING )?INDEX (\S+))?/.exec(detail);
      if (scan === null) return false;
      const [, name = "", index] = scan;
      // A constant, a JSON value taken apart, or a result SQLite made itself from a subquery.
      if (name === "CONSTANT" || name === "json_each" || name.startsWith("(")) return false;
      // JSON under an alias, the only virtual tables there are; and rows a statement makes as it goes, each read once.
      if (/^SCAN \S+ (?:EXISTS )?VIRTUAL TABLE/.test(detail) || made.has(tables.get(name) ?? name)) return false;
      if (new RegExp(`\\bWITH RECURSIVE ${name}\\b`).test(sql)) return false;
      if (!tables.has(name) && new RegExp(`\\)\\s+(?:AS\\s+)?${name}\\b`, "i").test(sql)) return false;
      if (SMALL_TABLES.has(tables.get(name) ?? name)) return false;
      if (pointsAtWritten(db, sql, name)) return false;
      return index === undefined || !isPartial(db, index);
    });
}

/** Each full read in a statement's plan, as a line saying where; or why SQLite could not plan it. */
function readsOf(db: DatabaseSync, statement: Statement): string[] {
  try {
    return fullReads(db, statement.sql ?? "").map((detail) => `${statement.where}: ${detail}`);
  } catch (error) {
    return [`${statement.where}: SQLite cannot plan it (${error instanceof Error ? error.message : String(error)})`];
  }
}

const allowed = (statement: Statement) =>
  ALLOWED.some(
    (entry) => statement.where.startsWith(`${entry.file}:`) && collapsed(statement.sql ?? "").includes(entry.sql),
  );

const unplanned = (statement: Statement) =>
  UNPLANNED.some((entry) => statement.where.startsWith(`${entry.file}:`) && statement.source.includes(entry.source));

/** The tables the cron-reads history puts a row in. */
const seededByCronHistory = (): Set<string> => new Set(CRON_HISTORY.flatMap((each) => [...seededIn(each)]));

function seededIn({ file, name }: (typeof CRON_HISTORY)[number]): Set<string> {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.ES2022, true);
  const declaration = source.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => statement.declarationList.declarations)
    .find((each) => ts.isIdentifier(each.name) && each.name.text === name);
  return writtenBy(declaration?.initializer?.getText() ?? "");
}

describe.each([
  ["the cron's path", CRON_PATH],
  ["a payment's path", PAYMENT_PATH],
])("%s", (_name, files) => {
  const db = databaseThrough();
  const statements = files.flatMap(statementsIn).filter((statement) => !unplanned(statement));

  it("has every statement written out where it is prepared", () => {
    expect(statements.length).toBeGreaterThan(50);
    expect(statements.filter((statement) => statement.sql === null).map((statement) => statement.where)).toEqual([]);
  });

  it("reads no growing table from end to end", () => {
    const reads = statements
      .filter((statement) => statement.sql !== null && !allowed(statement))
      .flatMap((statement) => readsOf(db, statement));
    expect(reads).toEqual([]);
  });
});

describe("the cron's path, followed from cron.ts", () => {
  it("reaches the modules its jobs call, and the ones those call", () => {
    expect(CRON_PATH).toEqual(
      expect.arrayContaining([
        "src/scheduled/sweeper.ts",
        "src/domain/platform/ops-settings.ts",
        "src/config/message-kinds.ts",
        "src/domain/booking/slot-times.ts",
        "src/domain/money/price-book.ts",
        "src/domain/platform/audit.ts",
      ]),
    );
  });

  it("has a row in every growing table it names in the history test/worker/jobs/cron-reads.test.ts measures a run against", () => {
    const db = databaseThrough();
    const real = new Set(
      (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map(
        (row) => row.name,
      ),
    );
    const named = new Set(
      CRON_PATH.flatMap(statementsIn).flatMap((statement) => [...tablesOf(statement.sql ?? "").values()]),
    );
    const seeded = seededByCronHistory();
    expect(seeded.size).toBeGreaterThan(10);

    const unseeded = [...named].filter((table) => real.has(table) && !SMALL_TABLES.has(table) && !seeded.has(table));
    expect(unseeded.sort()).toEqual([]);
  });
});

describe("what came late to a merged record", () => {
  it("is moved each hour with no growing table read from end to end", () => {
    const built: string[] = [];
    const statement = { bind: () => statement };
    const recording = {
      prepare: (sql: string) => {
        built.push(sql);
        return statement;
      },
    } as unknown as D1Database;
    const pair = { kept: "kept", merged: "merged" };
    const now = new Date("2026-12-13T09:30:00.000Z");
    const at = now.toISOString();
    moveStatements(recording, pair, at);
    endStatements(recording, pair, now);
    attributionStatements(recording, pair, at);
    upkeepStatements(recording, pair, at);
    expect(built.length).toBeGreaterThan(50);
    const db = databaseThrough();
    expect(built.flatMap((sql) => fullReads(db, sql))).toEqual([]);
  });
});

describe("what an Undo puts back", () => {
  it("is found by its key, and its removal's entry by what it is about, with no table read from end to end", async () => {
    const built: string[] = [];
    const statement = { bind: () => statement };
    const db = {
      prepare: (sql: string) => {
        built.push(sql);
        return statement;
      },
      batch: () => Promise.resolve([]),
    } as unknown as D1Database;
    const now = new Date("2026-12-13T09:30:00.000Z");
    const actor = { kind: "staff", id: "asha@example.test" } as const;
    const entry = {
      surface: "ops",
      actor,
      requestId: "r",
      action: "price.set",
      subject: { kind: "consumable", id: "x" },
    } as const;
    const undo = { from: "2026-12-14", was: null };
    const things = [
      ["consumables", { code: "x" }],
      ["services", { kind: "first_fit", tier: "x" }],
      ["referral_channels", { id: "x" }],
      ["suppliers", { id: "x" }],
    ] as const;
    for (const [table, key] of things)
      await dayPutBack(db, { table, key, took: "consumable.retire", undo, entry, now });
    const price = {
      item: "hair_system",
      tier: "x",
      amount: 1,
      gst_percent: 18,
      valid_from: "2026-12-14",
      before: null,
    } as const;
    for (const city of [null, "Delhi"]) await putBackPrice(db, { city, price, entry, now });
    dayBefore(db, "price_book", ["hair_system", "x"], "2026-12-14");
    dayBefore(db, "city_prices", ["hair_system", "x", "Delhi"], "2026-12-14");
    const real = databaseThrough();
    const plans = built.map((sql) => ({
      sql,
      steps: (real.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[]).map((step) => step.detail),
    }));
    expect(plans.length).toBeGreaterThan(15);
    // Small tables too: each is found by its key, whatever its size.
    const whole = /^SCAN (audit_log|consumables|services|referral_channels|suppliers|price_book|city_prices)\b/;
    expect(plans.filter(({ steps }) => steps.some((step) => whole.test(step)))).toEqual([]);
  });
});

/** A database read for real, `built` keeping each statement it is handed. */
function recording(db: DatabaseSync, built: string[]): D1Database {
  const prepare = (sql: string, values: SQLInputValue[] = []): unknown => ({
    bind: (...given: SQLInputValue[]) => prepare(sql, given),
    all: () => {
      built.push(sql);
      return Promise.resolve({ results: db.prepare(sql).all(...values) });
    },
    first: () => {
      built.push(sql);
      return Promise.resolve(db.prepare(sql).get(...values) ?? null);
    },
    run: () => {
      built.push(sql);
      return Promise.resolve(db.prepare(sql).run(...values));
    },
  });
  const batch = (asked: readonly { all: () => unknown }[]) => Promise.all(asked.map((each) => each.all()));
  return { prepare, batch } as unknown as D1Database;
}

describe("a pass of the timed flows", () => {
  const db = databaseThrough();

  it.each(SOURCES.map(([source]) => [`${source.flow}: ${source.waits.join(", ")}`, source] as const))(
    "enters its runs and reads them with no growing table read from end to end, %s",
    async (_, source) => {
      const built: string[] = [];
      // Eight in the evening in India: the reminder hour has come in every city.
      const pass = { now: new Date("2026-09-21T14:30:00.000Z"), log: createLogger(), hours: DAY_BEFORE_REMINDER_HOUR };
      const figures = {
        checkInDays: CHECK_IN_DAYS,
        creditReminderDays: CREDIT_REMINDER_DAYS,
        nextVisitDays: NEXT_VISIT_DAYS,
        ownPatchNudgeDays: OWN_PATCH_NUDGE_DAYS,
        personLimits: PERSON_LIMITS,
        promotionTimes: PROMOTION_TIMES,
        reminderHour: DAY_BEFORE_REMINDER_HOUR,
      };
      const { flows } = await serveTimed({ ...pass, db: recording(db, built), figures }, [source]);
      expect(flows).toMatchObject([{ id: source.flow, problems: [] }]);
      expect(built.filter((sql) => sql.includes("INSERT INTO flow_runs"))).toHaveLength(1);
      const read = () => built.filter((sql) => sql.includes("FROM flow_runs r JOIN people p"));
      expect(read()).not.toEqual([]);
      const passes = read().length;
      // A run read again as a message of its is sent, one a call held included (src/domain/flows/still-goes.ts).
      const again = {
        ...pass,
        db: recording(db, built),
        valueOf: figuresOf(figures),
        kinds: {},
        promotionTimes: PROMOTION_TIMES,
      };
      const sent = { sending: "none", writtenAt: "2026-09-21T14:00:00.000Z" };
      await openRuns(again, source, { ...sent, wasHeld: false });
      await openRuns(again, source, { ...sent, wasHeld: true });
      expect(read()).toHaveLength(passes + 2);
      expect(read().at(-1)).toContain("AS last_left");
      expect(built.flatMap((sql) => fullReads(db, sql))).toEqual([]);
    },
  );
});

describe("the weeks of each kind of call", () => {
  it("and the calls to review read no growing table from end to end, for a team everywhere or in its cities", async () => {
    const built: string[] = [];
    const db = databaseThrough();
    const read = recording(db, built);
    const seen = [
      { team: "growth", cities: null },
      { team: "care", cities: JSON.stringify(["delhi"]) },
    ];
    const kinds = db.prepare("SELECT id, team FROM call_kinds").all() as { id: string; team: string }[];
    const id = kinds.find(({ team }) => team === "growth")?.id ?? "";
    await callWeek(read, seen, { week: "2026-12-14", now: new Date("2026-12-21T03:58:00.000Z") });
    expect(await kindWeeks(read, seen, { id, week: "2026-12-14" })).not.toBeNull();
    await callsToReview(read, seen, "waiting");
    await callsToReview(read, seen, "reviewed");
    expect(built.filter((sql) => /\bcalls c\b/.test(sql)).length).toBeGreaterThanOrEqual(9);
    expect(built.flatMap((sql) => fullReads(db, sql))).toEqual([]);
    // Nor by an index that holds every call of a kind: SQLite says a search, and reads them all.
    const steps = built.flatMap((sql) => db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[]);
    const byKind = steps.map(({ detail }) => detail).filter((detail) => detail.includes("calls_by_kind"));
    expect(byKind.length).toBeGreaterThan(0);
    expect(byKind.filter((detail) => !/kind_id=\? AND <expr>[<>]\?/.test(detail))).toEqual([]);
  });
});

describe("what a client's page and the board read of calls and consents", () => {
  it("reads no growing table from end to end", async () => {
    const built: string[] = [];
    const db = databaseThrough();
    const read = recording(db, built);
    await callMarksOf(read, "p-1");
    await callsToUsLines(read, "p-1", { now: new Date("2026-12-21T03:58:00.000Z"), lapseDays: 14 });
    await consentLines(read, "p-1");
    await consentRecordsOf(read, "p-1");
    expect(built.length).toBeGreaterThanOrEqual(4);
    expect(built.flatMap((sql) => fullReads(db, sql))).toEqual([]);
  });
});

describe("the statements let through", () => {
  // An entry for a file or a statement since gone let through nothing, and hid that the list had gone stale.
  it("each name a file that is there, and a statement still in it", () => {
    const entries = [
      ...ALLOWED.map((entry) => ({ file: entry.file, text: entry.sql })),
      ...UNPLANNED.map((entry) => ({ file: entry.file, text: entry.source })),
    ];
    const gone = entries.filter(({ file, text }) => {
      try {
        return !collapsed(readFileSync(file, "utf8")).includes(collapsed(text));
      } catch {
        return true;
      }
    });
    expect(gone).toEqual([]);
  });
});

describe("the check itself", () => {
  const db = databaseThrough();

  it("catches a whole table read, and one walked along an index that holds every row", () => {
    expect(fullReads(db, "SELECT id FROM tryon_jobs WHERE result_key IS NOT NULL")).toEqual(["SCAN tryon_jobs"]);
    expect(fullReads(db, "SELECT upload_key FROM tryon_jobs GROUP BY upload_key")).toEqual([
      "SCAN tryon_jobs USING COVERING INDEX tryon_jobs_by_upload",
    ]);
  });

  // A move's proposals point at it by move_id, which no index leads with, so writing a move plans a scan of them.
  it("lets through the look a write plans for rows pointing at the key it writes", () => {
    const write = `INSERT INTO dispatch_moves (id, appointment_id, reason, actor, fsm_write_state, created_at, updated_at)
      SELECT ?1, ?2, 'client_asked', 'ops', 'none', ?3, ?3
      WHERE NOT EXISTS (SELECT 1 FROM dispatch_moves WHERE appointment_id = ?2)`;
    const plan = (db.prepare(`EXPLAIN QUERY PLAN ${write}`).all() as { detail: string }[]).map((step) => step.detail);
    expect(plan).toContain("SCAN move_proposals");
    expect(fullReads(db, write)).toEqual([]);
    // One that does read the table names it, and is caught.
    expect(fullReads(db, `${write} RETURNING (SELECT MAX(reason) FROM move_proposals)`)).toContain(
      "SCAN move_proposals",
    );
  });

  it("tells that look from the write's own read of the same table under an alias", () => {
    const write = `INSERT INTO dispatch_moves (id, appointment_id, reason, actor, fsm_write_state, created_at, updated_at)
      SELECT ?1, ?2, 'client_asked', 'ops', 'none', ?3, ?3
      WHERE EXISTS (SELECT 1 FROM move_proposals p WHERE p.id = ?4)`;
    const plan = (db.prepare(`EXPLAIN QUERY PLAN ${write}`).all() as { detail: string }[]).map((step) => step.detail);
    expect(plan).toContain("SCAN move_proposals");
    expect(fullReads(db, write)).toEqual([]);
    expect(fullReads(db, write.replace("p.id = ?4", "p.reason IS NOT NULL"))).toEqual(["SCAN p EXISTS"]);
  });

  it("lets through a result SQLite makes itself from a subquery", () => {
    const union = `SELECT asked FROM (SELECT requested_window AS asked FROM consultation_requests WHERE person_id = ?1
      UNION ALL SELECT window_label FROM slot_holds WHERE person_id = ?1) LIMIT 1`;
    expect(fullReads(db, union)).toEqual([]);
    const named = "SELECT made.id FROM (SELECT id, MAX(created_at) FROM people WHERE id = ?1 GROUP BY id) made";
    expect(fullReads(db, named)).toEqual([]);
    expect(fullReads(db, named.replace("WHERE id = ?1", "WHERE name IS NOT NULL"))).not.toEqual([]);
  });

  it("lets a partial index through, since it holds only the rows still waiting", () => {
    expect(
      fullReads(
        db,
        "SELECT upload_key FROM tryon_jobs WHERE upload_deleted_at IS NULL AND uploaded_at IS NOT NULL GROUP BY upload_key",
      ),
    ).toEqual([]);
  });

  it("says where a statement is that SQLite cannot plan, rather than stopping", () => {
    const statement = { where: "src/domain/example.ts:12", sql: "SELECT 1 FROM NULL", source: "" };
    expect(readsOf(db, statement)).toEqual([expect.stringMatching(/^src\/domain\/example\.ts:12: SQLite cannot plan/)]);
  });
});

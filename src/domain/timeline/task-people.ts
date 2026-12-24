// Whose each task is, so a client's Timeline shows the tasks about them: the record a task's id names
// (../ops/task-reach.ts) belongs to a person, or, for one about a visit, to the person it is for.

import { recordsOfSql } from "../../lib/second-numbers.ts";

/**
 * The records a task's id may name that belong to a client, as r, and whose each is. Not a call that waits for a yes,
 * which has a line of its own (./ask-lines.ts).
 */
const PEOPLES_RECORDS: readonly { readonly rows: string; readonly person: string }[] = [
  ...[
    "appointments",
    "pieces",
    "current_patches",
    "made_to_order_asks",
    "custom_orders",
    "staff_tasks",
    "number_change_requests",
    "deletion_requests",
    "conversations",
    "outbound_messages",
    "remedies",
    "client_reports",
    "consultation_requests",
    "city_matters",
    "payments",
    "no_show_disputes",
    "calls",
  ].map((table) => ({ rows: `${table} r`, person: "r.person_id" })),
  { rows: "referral_attributions r", person: "r.referred_person_id" },
  ...["dispatch_moves", "reschedule_requests", "no_show_cases"].map((table) => ({
    rows: `${table} r JOIN appointments v ON v.id = r.appointment_id`,
    person: "v.person_id",
  })),
  {
    rows: "payment_links r JOIN appointments v ON (v.id = r.appointment_id OR v.id = r.add_on_appointment_id)",
    person: "v.person_id",
  },
];

/**
 * That the task whose id is the column `subject` is about the person `person`, as SQL, or about a record merged into
 * theirs: a task keeps the record it was opened on. Each kind of record is looked in apart, as D1 takes five SELECTs at
 * most in a UNION.
 */
export const taskIsAbout = (subject: string, person: string): string =>
  `(${[
    `${subject} IN ${recordsOfSql(person)}`,
    ...PEOPLES_RECORDS.map(
      ({ rows, person: whose }) => `${subject} IN (SELECT r.id FROM ${rows} WHERE ${whose} IN ${recordsOfSql(person)})`,
    ),
  ].join("\n    OR ")})`;

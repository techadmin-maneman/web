// Each person's weekly off reaches Frappe HR (docs/hr/frappe-hr-design.md, "Holidays"), so leave over it is not
// counted. Field staff each hold one of seven holiday lists, "Field: off <day>", which holds only that weekly off
// (scripts/ops/setup-frappe.ts makes them): a technician's is the day their own week leaves out, a Care member's their
// day off on the Care team. A second day off stays in the console alone, which Frappe's one list a person cannot hold.
// Someone with no day off at all is a task for Operations: every state's shop law asks for one.

import { careTeam } from "../care/care-people.ts";
import { taskOnce } from "./tasks.ts";
import type { LeaveKind, PushContext } from "./leave-push.ts";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/** The field holiday list of a weekly off, 0 for Sunday. */
export const fieldListName = (weekday: number): string => `Field: off ${WEEKDAYS[weekday] ?? "?"}`;

/** Every field holiday list, Sunday's first. */
export const FIELD_LISTS: readonly string[] = WEEKDAYS.map((_, day) => fieldListName(day));

/** The first day the field lists cover: the first day Frappe runs payroll. */
export const FIELD_LISTS_FROM = "2026-12-01";

/** The list of the first of someone's days off; null for none. */
const fieldListFor = (offDays: readonly number[]): string | null =>
  offDays[0] === undefined ? null : fieldListName(offDays[0]);

export type WeeklyOffOutcome = "assigned" | "no_day_off" | "not_linked";

interface Person {
  readonly employeeId: string | null;
  readonly name: string;
  readonly city: string | null;
  /** 0 for Sunday, in order. */
  readonly offDays: readonly number[];
}

/** A technician's days off: those their own week leaves out; none for one who works their city's hours every day. */
async function technician(context: PushContext, id: string): Promise<Person | null> {
  const { db } = context;
  const row = await db
    .prepare("SELECT name, city, hr_employee FROM technicians WHERE id = ?1")
    .bind(id)
    .first<{ name: string; city: string | null; hr_employee: string | null }>();
  if (row === null) return null;
  const { results } = await db
    .prepare("SELECT weekday FROM technician_hours WHERE technician_id = ?1")
    .bind(id)
    .all<{ weekday: number }>();
  const worked = new Set(results.map((day) => day.weekday));
  const offDays = results.length === 0 ? [] : [0, 1, 2, 3, 4, 5, 6].filter((day) => !worked.has(day));
  return { employeeId: row.hr_employee, name: row.name, city: row.city, offDays };
}

/** A Care member's days off on the Care team, and their Frappe employee by company e-mail. */
async function careMember(context: PushContext, email: string): Promise<Person> {
  const { db, hr } = context;
  const { results } = await db
    .prepare("SELECT weekday FROM care_weekly_off WHERE email = ?1 ORDER BY weekday")
    .bind(email)
    .all<{ weekday: number }>();
  const named = await db.prepare("SELECT name FROM care_names WHERE email = ?1").bind(email).first<string>("name");
  const employee = await hr.employeeByEmail(email);
  return { employeeId: employee?.id ?? null, name: named ?? email, city: null, offDays: results.map((r) => r.weekday) };
}

/** Gives the person the field list of their weekly off from `from`, or from the first day the lists cover. */
export async function assignWeeklyOff(
  context: PushContext,
  kind: LeaveKind,
  id: string,
  from: string,
): Promise<WeeklyOffOutcome> {
  const person = kind === "technician" ? await technician(context, id) : await careMember(context, id);
  const employeeId = person?.employeeId ?? null;
  if (person === null || employeeId === null) return "not_linked";
  const list = fieldListFor(person.offDays);
  if (list === null) {
    const what = `${person.name} has no weekly day off. Give them one on their week.`;
    await taskOnce(context.db, context.now, { what, city: person.city });
    return "no_day_off";
  }
  await context.hr.assignHolidayList(employeeId, list, from < FIELD_LISTS_FROM ? FIELD_LISTS_FROM : from);
  return "assigned";
}

/**
 * Each night: every linked, active technician and every Care member holds the list of their weekly off. One Frappe
 * refuses does not keep the others from theirs; how many it refused.
 */
export async function assignAllWeeklyOffs(context: PushContext, from: string): Promise<number> {
  const { results } = await context.db
    .prepare("SELECT id FROM technicians WHERE active = 1 AND hr_employee IS NOT NULL ORDER BY hr_employee")
    .all<{ id: string }>();
  const people = [
    ...results.map(({ id }) => ["technician", id] as const),
    ...(await careTeam(context.db)).map(({ email }) => ["care", email] as const),
  ];
  let refused = 0;
  for (const [kind, id] of people) {
    await assignWeeklyOff(context, kind, id, from).catch(() => {
      refused += 1;
    });
  }
  return refused;
}

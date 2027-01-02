// Which month's payroll an expense report belongs to (hr_reimbursements, migrations/0245_hr_payroll.sql). A report
// belongs to one month before its line is asked of payroll, and leaves it only once payroll has answered that it holds
// it no more. A row says the month and no more: never that the line went, or that it stands. What payroll holds is asked
// of payroll each time it matters: the approved payslip's own sum, since a person is paid by it and not by the line,
// else the line and the draft. The rows of a person's month with its newest stamp are what the last line asked for held;
// the older ones are reports the line has since dropped.

import { HrRefused } from "../../providers/hr/index.ts";
import type { ExpenseReport } from "../../providers/expense/index.ts";
import { claimed, type Claim } from "./claims.ts";
import type { PayContext } from "./employees.ts";
import type { LineContext } from "./pay-lines.ts";

export const EXPENSES = "Expense reimbursement";
export const expensesMarker = (employeeId: string, month: string): string => `reimbursement:${employeeId}:${month}`;

/** How long after its line was asked for a report is free: a call given up on may still land before then. */
const SETTLED_MS = 10 * 60_000;

export interface SentRow {
  readonly report_id: string;
  readonly report_number: string;
  readonly employee_id: string;
  readonly month: string;
  readonly amount_paise: number;
  readonly sent_at: string;
  readonly reimbursed_at: string | null;
}

/** Each report's row, by report. */
export async function sentRows(db: D1Database, reportIds: readonly string[]): Promise<Map<string, SentRow>> {
  const { results } = await db
    .prepare("SELECT * FROM hr_reimbursements WHERE report_id IN (SELECT value FROM json_each(?1))")
    .bind(JSON.stringify(reportIds))
    .all<SentRow>();
  return new Map(results.map((row) => [row.report_id, row]));
}

/** What the person's last line of the month held: the rows with the newest stamp, and their sum. */
export async function lastAsked(db: D1Database, employeeId: string, month: string) {
  const { results } = await db
    .prepare("SELECT * FROM hr_reimbursements WHERE month = ?1 AND employee_id = ?2 ORDER BY sent_at DESC, report_id")
    .bind(month, employeeId)
    .all<SentRow>();
  const stamp = results[0]?.sent_at ?? null;
  const newest = results.filter((row) => row.sent_at === stamp);
  return { rows: results, stamp, newest, paise: newest.reduce((sum, row) => sum + row.amount_paise, 0) };
}

/** Held to its month, free of it, or "other": payroll holds a sum that says neither, for Finance to put right. */
type Fate = "held" | "free" | "other";

/** What payroll's answers say of the newest rows, and of the older ones. */
function fates(asked: number, line: number, slip: { approved: boolean; paise: number } | null): [Fate, Fate] {
  const carried = slip?.paise ?? 0;
  if (slip?.approved === true) {
    if (carried === asked) return ["held", "free"];
    return carried === 0 ? ["free", "free"] : ["other", "other"];
  }
  if (line === asked) return ["held", carried === 0 || carried === asked ? "free" : "other"];
  return line === 0 && carried === 0 ? ["free", "free"] : ["other", "other"];
}

/** What payroll holds of the person's expenses for the month, asked now. */
export async function standingOf(context: PayContext, employeeId: string, month: string) {
  const asked = await lastAsked(context.db, employeeId, month);
  const made = await context.hr.slip(employeeId, month);
  const slip = made === null ? null : { approved: made.approved, paise: made.earnings[EXPENSES] ?? 0 };
  const isApproved = slip?.approved === true;
  // Only an approved slip says it all; until then the line may yet be paid.
  const amount = isApproved ? 0 : await context.hr.payLine(employeeId, expensesMarker(employeeId, month));
  const line = Math.round((amount ?? 0) * 100);
  const [newest, older] = fates(asked.paise, line, slip);
  const isYoung = Date.parse(asked.stamp ?? "") > context.clock().getTime() - SETTLED_MS;
  const said = (row: SentRow): Fate => (row.sent_at === asked.stamp ? newest : older);
  return {
    employeeId,
    month,
    isApproved,
    rows: asked.rows,
    asked: asked.paise,
    held: isApproved ? slip.paise : Math.max(line, slip?.paise ?? 0),
    /** Refused while it can't be told: the last line asked for may still be landing. */
    fateOf(row: SentRow): Fate {
      if (said(row) === "free" && isYoung) throw new HrRefused("unavailable", `${month}'s line was just asked for`);
      return said(row);
    },
    isFree: (row: SentRow): boolean => said(row) === "free" && !isYoung,
  };
}

export type Standing = Awaited<ReturnType<typeof standingOf>>;

/**
 * The person's month as payroll holds it, once what it holds of reports that may all leave it is taken back: a draft
 * line, or one that the approved slip does not carry. A line that is still another report's is left.
 */
async function cleared(context: LineContext, employeeId: string, month: string): Promise<Standing> {
  const before = await standingOf(context, employeeId, month);
  if (!before.rows.every(before.isFree)) return before;
  await context.hr.withdrawPayLine(employeeId, expensesMarker(employeeId, month), context.mayWrite);
  // Asked again, last: HR may have made a payslip from that line meanwhile.
  return standingOf(context, employeeId, month);
}

/** A report on its way to a month, and the row it was found free in; null where it has none, or is in the month. */
export interface Going {
  readonly report: ExpenseReport;
  readonly from: SentRow | null;
}

/**
 * Those that may go to `month`, each old month cleared first under its own claim. One whose month is being sent, whose
 * answer has changed, or whose line could not be taken back stays where it is.
 */
export async function freed(context: LineContext, month: string, going: readonly Going[]): Promise<Going[]> {
  const places = new Map<string, Promise<Standing | "busy" | null>>();
  const clear = (row: SentRow) => {
    if (row.month === month) return cleared(context, row.employee_id, month);
    return claimed(context.db, `send:${row.month}`, context.clock, async (claim) =>
      cleared({ ...context, mayWrite: await claim.keep() }, row.employee_id, row.month),
    );
  };
  const may: Going[] = [];
  for (const { report, from } of going) {
    if (from === null) {
      may.push({ report, from });
      continue;
    }
    const place = `${from.month} ${from.employee_id}`;
    const standing = places.get(place) ?? clear(from).catch(() => null);
    places.set(place, standing);
    const now = await standing;
    if (now === null || now === "busy") continue;
    const row = now.rows.find((each) => each.report_id === report.id);
    if (row !== undefined && now.isFree(row)) may.push({ report, from: row });
  }
  return may;
}

/**
 * Writes every one of the reports to the person's month under one new stamp, or none of them: each has no row, one in
 * that month already, or one that stands as it was found free; and the month's claim is still this run's own. False
 * where another send has one of them, or the month.
 */
export async function hold(
  { db, clock }: PayContext,
  claim: Claim,
  to: { readonly employeeId: string; readonly month: string },
  going: readonly Going[],
): Promise<boolean> {
  const last = (await lastAsked(db, to.employeeId, to.month)).stamp;
  // Later than the month's last whatever the clock says: the newest stamp is what tells the last line's reports.
  const at = new Date(Math.max(clock().getTime(), last === null ? 0 : Date.parse(last) + 1)).toISOString();
  const each = going.map(({ report, from }) => ({
    id: report.id,
    number: report.number,
    paise: report.paise,
    from: from === null ? null : `${from.month} ${from.employee_id} ${from.sent_at}`,
  }));
  const { results } = await db
    .prepare(
      `WITH going AS (
         SELECT value ->> '$.id' AS id, value ->> '$.number' AS number, value ->> '$.paise' AS paise,
           value ->> '$.from' AS found
         FROM json_each(?1)
       )
       INSERT INTO hr_reimbursements (report_id, report_number, employee_id, month, amount_paise, sent_at)
       SELECT id, number, ?2, ?3, paise, ?4 FROM going
       WHERE EXISTS (SELECT 1 FROM hr_claims WHERE claim = ?5 AND held_until = ?6)
         AND NOT EXISTS (
           SELECT 1 FROM going g JOIN hr_reimbursements r ON r.report_id = g.id
           WHERE NOT (r.month = ?3 AND r.employee_id = ?2)
             AND (r.month || ' ' || r.employee_id || ' ' || r.sent_at) IS NOT g.found
         )
       ON CONFLICT (report_id) DO UPDATE SET employee_id = excluded.employee_id, month = excluded.month,
         amount_paise = excluded.amount_paise, sent_at = excluded.sent_at, reimbursed_at = NULL
       RETURNING report_id`,
    )
    .bind(JSON.stringify(each), to.employeeId, to.month, at, claim.what, claim.heldUntil())
    .all();
  return results.length === going.length;
}

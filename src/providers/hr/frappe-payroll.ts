// Payroll's inputs in Frappe HR (docs/hr/frappe-hr-design.md, "Visit pay and holiday pay"): the base a day's holiday
// pay is worked from, whether a month's slip is submitted, and the lines the console sends as Additional Salaries, each
// carrying the console's name for it (mm_console_ref) so a second send replaces the first rather than adding to it.

import { text, type Doc } from "./frappe-docs.ts";
import { dataOf, resource, type Site } from "./frappe-site.ts";
import { HrRefused, type HrPayLine, type HrProvider } from "./types.ts";

const paise = (rupees: unknown): number => Math.round(Number(rupees) * 100);

type PayrollInputs =
  "baseSalary" | "slipSubmitted" | "slipDrafted" | "lineElsewhere" | "payLine" | "sendPayLine" | "withdrawPayLine";

/** Whether the employee has a salary slip for the month in that state: 0 a draft, 1 submitted. */
async function slipIn(site: Site, employeeId: string, month: string, docstatus: 0 | 1): Promise<boolean> {
  await site.existing(employeeId);
  const [slip] = await site.list("salary_slip", "Salary Slip", {
    fields: ["name"],
    filters: [
      ["employee", "=", employeeId],
      ["docstatus", "=", docstatus],
      ["start_date", "=", `${month}-01`],
    ],
    limit_page_length: 1,
  });
  return slip !== undefined;
}

/** An employee has one holiday line a month, whatever marker an earlier one was sent under: they are read as one. */
const underMarker = (marker: string): unknown[] =>
  marker.startsWith("holiday-pay:")
    ? ["mm_console_ref", "like", `holiday-pay:%:${marker.slice(-7)}`]
    : ["mm_console_ref", "=", marker];

const isSubmitted = (line: Doc): boolean => Number(line.docstatus) === 1;

/**
 * Every line of the employee's under the marker, submitted or a draft that an earlier send left: a call given up on may
 * have made one beside another. Only ever the employee's own, whom the guard has checked.
 */
const linesUnder = (site: Site, employeeId: string, marker: string): Promise<Doc[]> =>
  site.list("pay_line", "Additional Salary", {
    fields: ["name", "amount", "docstatus"],
    filters: [underMarker(marker), ["employee", "=", employeeId], ["docstatus", "<", 2]],
  });

/** What payroll holds of them, in paise: a draft pays nobody. */
const standing = (lines: readonly Doc[]): number =>
  lines.filter(isSubmitted).reduce((sum, line) => sum + paise(line.amount), 0);

/** Takes each line back: cancelled where submitted, deleted where a draft. */
async function clear(site: Site, lines: readonly Doc[], started: () => void): Promise<void> {
  for (const line of lines) {
    started();
    const name = text(line.name) ?? "";
    if (isSubmitted(line)) {
      await site.method("cancel_pay_line", "frappe.client.cancel", { doctype: "Additional Salary", name });
    } else {
      await site.call("withdraw_pay_line", "DELETE", resource("Additional Salary", name));
    }
  }
}

/**
 * Runs the writes that leave the employee `wanted` paise under the marker. Where one fails, Frappe is asked at once what
 * stands: the sum wanted is an answer as good as the one lost, any other is the failure itself, and none to that either
 * is "unconfirmed". `started` is called before each write, and refuses one that starts too late.
 */
async function writing(
  site: Site,
  line: { readonly employeeId: string; readonly marker: string; readonly wanted: number },
  mayWrite: () => boolean,
  writes: (started: () => void) => Promise<void>,
): Promise<void> {
  const count = { started: 0 };
  const started = () => {
    if (!mayWrite()) throw new HrRefused("unavailable", "held up too long to write to payroll");
    count.started += 1;
  };
  try {
    await writes(started);
  } catch (error) {
    if (count.started === 0) throw error;
    const now = await linesUnder(site, line.employeeId, line.marker).catch(() => null);
    if (now === null) throw new HrRefused("unconfirmed", "Frappe did not say whether the pay line went");
    if (standing(now) !== line.wanted) throw error;
  }
}

/** Whether a line under the marker stands on another employee, as after a technician is linked to a new one. */
async function standsElsewhere(site: Site, employeeId: string, marker: string): Promise<boolean> {
  const [other] = await site.list("pay_line_elsewhere", "Additional Salary", {
    fields: ["name"],
    filters: [
      ["mm_console_ref", "=", marker],
      ["employee", "!=", employeeId],
      ["docstatus", "<", 2],
    ],
    limit_page_length: 1,
  });
  return other !== undefined;
}

/** A line taken back: cancelled where submitted, deleted where a draft. */
function withdrawal(site: Site): Pick<HrProvider, "withdrawPayLine" | "lineElsewhere"> {
  return {
    async lineElsewhere(employeeId, marker) {
      await site.existing(employeeId);
      return standsElsewhere(site, employeeId, marker);
    },
    async withdrawPayLine(employeeId, marker, mayWrite = () => true) {
      await site.existing(employeeId);
      const lines = await linesUnder(site, employeeId, marker);
      if (lines.length === 0) return "none";
      await writing(site, { employeeId, marker, wanted: 0 }, mayWrite, (started) => clear(site, lines, started));
      return "withdrawn";
    },
  };
}

export function payroll(site: Site): Pick<HrProvider, PayrollInputs> {
  return {
    ...withdrawal(site),
    async baseSalary(employeeId, on) {
      await site.existing(employeeId);
      const [assignment] = await site.list("salary_base", "Salary Structure Assignment", {
        fields: ["base"],
        filters: [
          ["employee", "=", employeeId],
          ["docstatus", "=", 1],
          ["from_date", "<=", on],
        ],
        order_by: "from_date desc",
        limit_page_length: 1,
      });
      const base = Number(assignment?.base);
      return assignment === undefined || !Number.isFinite(base) || base <= 0 ? null : base;
    },
    slipSubmitted: (employeeId, month) => slipIn(site, employeeId, month, 1),
    slipDrafted: (employeeId, month) => slipIn(site, employeeId, month, 0),
    async payLine(employeeId, marker) {
      await site.existing(employeeId);
      const lines = await linesUnder(site, employeeId, marker);
      return lines.some(isSubmitted) ? standing(lines) / 100 : null;
    },
    async sendPayLine(line: HrPayLine, mayWrite = () => true) {
      const { employeeId, marker } = line;
      const employee = await site.existing(employeeId);
      if (await standsElsewhere(site, employeeId, marker)) return "elsewhere";
      const lines = await linesUnder(site, employeeId, marker);
      const wanted = paise(line.amount);
      const isSame = lines.filter(isSubmitted).length === 1 && standing(lines) === wanted;
      const doc = {
        employee: employeeId,
        company: employee.company,
        salary_component: line.component,
        amount: line.amount,
        payroll_date: line.payrollDate,
        // Added to what the structure pays, never in place of it: none of these components is in the structure.
        overwrite_salary_structure_amount: 0,
        mm_console_ref: marker,
      };
      await writing(site, { employeeId, marker, wanted }, mayWrite, async (started) => {
        await clear(site, isSame ? lines.filter((each) => !isSubmitted(each)) : lines, started);
        if (isSame) return;
        started();
        const answer = await site.call("pay_line", "POST", resource("Additional Salary"), doc);
        const made = text((dataOf(answer) as Doc | null)?.name);
        if (made === null) throw new HrRefused("validation", "Frappe made the pay line but gave no name for it");
        started();
        await site.call("pay_line", "PUT", resource("Additional Salary", made), { ...doc, docstatus: 1 });
      });
      return isSame ? "same" : "sent";
    },
  };
}

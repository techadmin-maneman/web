// Payroll's inputs from the console (src/domain/hr/payroll-inputs.ts; docs/hr/frappe-hr-design.md, "Visit pay and
// holiday pay"): each linked technician's visit pay from the month's statement as one line, replaced while the slip is
// a draft, a rise after it is submitted as next month's arrear, a fall a task for Finance; and a day's base pay for
// each national holiday worked. Every name here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { sendPayrollInputs } from "../../../src/domain/hr/payroll-inputs.ts";
import { payrollToSend } from "../../../src/domain/hr/payroll-to-send.ts";
import type { ExpenseProvider } from "../../../src/providers/expense/index.ts";
import { markDatabase, NOW } from "../basics.ts";
import { HrRefused } from "../../../src/providers/hr/index.ts";
import { anEmployee, fakeHr, type FakeHr } from "./fake-hr.ts";
import { aCheckin, aTechnician, aVisit } from "../fixtures/index.ts";

const IMRAN = "44444444-4444-4444-8444-444444444441";
const SAMEER = "44444444-4444-4444-8444-444444444442";
const ANIL = "44444444-4444-4444-8444-444444444443";
const GRADE = "55555555-5555-4555-8555-555555555551";
const ASHA = "asha@maneman.test";
const RITU = "ritu@maneman.test";

let hr: FakeHr;
const context = () => ({ db: env.DB, hr, environment: "staging" as const, now: NOW });
const sendOf = (month: string) => sendPayrollInputs(context(), month, { by: "finance@maneman.test", expense: null });
async function send(month: string) {
  const sent = await sendOf(month);
  if (sent === "busy") throw new Error("another send held the month");
  return sent;
}

/** A visit of the technician's, closed as done, of the kind given. */
async function closed(technicianId: string, start: string, type = "service"): Promise<string> {
  const id = crypto.randomUUID();
  await aVisit({ id, technician_id: technicianId, window_start: start, type });
  await env.DB.prepare(
    "INSERT INTO visit_outcomes (id, appointment_id, outcome, updated_at) VALUES (?1, ?2, 'done', ?3)",
  )
    .bind(crypto.randomUUID(), id, start)
    .run();
  return id;
}

const financeTasks = async () =>
  (
    await env.DB.prepare("SELECT what FROM staff_tasks WHERE department = 'finance' AND done_at IS NULL").all<{
      what: string;
    }>()
  ).results.map((task) => task.what);

beforeEach(async () => {
  await markDatabase();
  hr = fakeHr();
  hr.employees.set("HR-EMP-00002", anEmployee({ technicianId: IMRAN }));
  hr.employees.set("HR-EMP-00009", anEmployee({ id: "HR-EMP-00009", name: "Sameer Bhatt", technicianId: SAMEER }));
  hr.employees.set("HR-EMP-00007", anEmployee({ id: "HR-EMP-00007", name: "Asha Rao", role: "care", email: ASHA }));
  hr.employees.set("HR-EMP-00008", anEmployee({ id: "HR-EMP-00008", name: "Ritu Sen", role: "care", email: RITU }));
  const technician = (id: string, name: string, mobile: string, employee: string | null) =>
    aTechnician({ id, name, initials: name.slice(0, 2), mobile_e164: mobile, hr_employee: employee });
  await technician(IMRAN, "Imran Qureshi", "+919810000009", "HR-EMP-00002");
  await technician(SAMEER, "Sameer Bhatt", "+919810000008", "HR-EMP-00009");
  await technician(ANIL, "Anil Kumar", "+919810000007", null);
  const at = NOW.toISOString();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO pay_grades (id, name, created_by, created_at) VALUES (?1, 'Senior', 'ops', ?2)").bind(
      GRADE,
      at,
    ),
    ...[IMRAN, SAMEER, ANIL].map((id) =>
      env.DB.prepare(
        "INSERT INTO technician_grades (technician_id, grade_id, effective_from, set_by, set_at) VALUES (?1, ?2, '2026-01-01', 'ops', ?3)",
      ).bind(id, GRADE, at),
    ),
    env.DB.prepare(
      `INSERT INTO visit_pay_rates (id, grade_id, city, visit_kind, amount, effective_from, set_by, set_at)
       VALUES (?1, ?2, NULL, 'service', 50000, '2026-01-01', 'ops', ?3)`,
    ).bind(crypto.randomUUID(), GRADE, at),
    ...[ASHA, RITU].flatMap((email) => [
      env.DB.prepare("INSERT INTO staff (email, active, added_by, added_at) VALUES (?1, 1, 'test', ?2)").bind(
        email,
        at,
      ),
      env.DB.prepare(
        `INSERT INTO staff_roles (email, role, geography, place, given_by, given_at)
         VALUES (?1, 'care_agent', 'national', NULL, 'test', ?2)`,
      ).bind(email, at),
    ]),
    // 26 January 2027 is a Tuesday: Ritu's day off.
    env.DB.prepare("INSERT INTO care_weekly_off (email, weekday, set_by, set_at) VALUES (?1, 2, 'ops', ?2)").bind(
      RITU,
      at,
    ),
  ]);
});

describe("visit pay", () => {
  it("goes as one line a linked technician, and names whose visits had no rate or no Frappe employee", async () => {
    await closed(IMRAN, "2026-11-10T05:00:00.000Z");
    await closed(IMRAN, "2026-11-11T05:00:00.000Z");
    await closed(SAMEER, "2026-11-12T05:00:00.000Z", "first_fit");
    await closed(ANIL, "2026-11-13T05:00:00.000Z");
    expect(await send("2026-11")).toEqual({
      sent: 1,
      refused: 0,
      refusedOnly: 0,
      unread: 0,
      expensesUnread: false,
      withoutRate: ["Sameer Bhatt"],
      notInFrappe: ["Anil Kumar"],
    });
    expect([...hr.payLines.values()]).toEqual([
      {
        employeeId: "HR-EMP-00002",
        component: "Visit pay",
        amount: 1000,
        payrollDate: "2026-11-30",
        marker: `visit-pay:${IMRAN}:2026-11`,
      },
    ]);
    const recorded = await env.DB.prepare("SELECT * FROM hr_payroll_sends WHERE month = '2026-11'").first();
    expect(recorded).toMatchObject({
      sent_by: "finance@maneman.test",
      lines_sent: 1,
      without_rate: '["Sameer Bhatt"]',
      not_in_frappe: '["Anil Kumar"]',
    });
  });

  it("sent again while the slip is a draft replaces the month's figure, and sends nothing unchanged", async () => {
    await closed(IMRAN, "2026-11-10T05:00:00.000Z");
    await send("2026-11");
    await closed(IMRAN, "2026-11-11T05:00:00.000Z");
    expect((await send("2026-11")).sent).toBe(1);
    expect([...hr.payLines.values()].map((line) => line.amount)).toEqual([1000]);
    expect((await send("2026-11")).sent).toBe(0);
  });

  it("risen after the slip is submitted goes with the next month as arrear", async () => {
    await closed(IMRAN, "2026-11-10T05:00:00.000Z");
    await send("2026-11");
    hr.submitted.add("HR-EMP-00002:2026-11");
    await closed(IMRAN, "2026-11-11T05:00:00.000Z");
    expect((await send("2026-11")).sent).toBe(1);
    expect(hr.payLines.get(`visit-pay:${IMRAN}:2026-11`)?.amount).toBe(500);
    expect(hr.payLines.get(`visit-pay-arrear:${IMRAN}:2026-11`)).toEqual({
      employeeId: "HR-EMP-00002",
      component: "Visit pay arrear",
      amount: 500,
      payrollDate: "2026-12-31",
      marker: `visit-pay-arrear:${IMRAN}:2026-11`,
    });
  });

  it("fallen after the slip is submitted is one task for Finance, and nothing sent", async () => {
    const visit = await closed(IMRAN, "2026-11-10T05:00:00.000Z");
    await closed(IMRAN, "2026-11-11T05:00:00.000Z");
    await send("2026-11");
    hr.submitted.add("HR-EMP-00002:2026-11");
    await env.DB.prepare("UPDATE appointments SET deleted_at = ?2 WHERE id = ?1").bind(visit, NOW.toISOString()).run();
    expect((await send("2026-11")).sent).toBe(0);
    await send("2026-11");
    expect(await financeTasks()).toEqual([
      "Imran Qureshi's visit pay for 2026-11 fell after its payroll was submitted, by Rs 500. Recover it in Frappe.",
    ]);
    expect(hr.payLines.has(`visit-pay-arrear:${IMRAN}:2026-11`)).toBe(false);
  });

  it("come to nothing while the slip is a draft takes back the line sent before", async () => {
    const visit = await closed(IMRAN, "2026-11-10T05:00:00.000Z");
    await send("2026-11");
    await env.DB.prepare("UPDATE appointments SET deleted_at = ?2 WHERE id = ?1").bind(visit, NOW.toISOString()).run();
    expect((await send("2026-11")).sent).toBe(1);
    expect(hr.payLines.has(`visit-pay:${IMRAN}:2026-11`)).toBe(false);
  });

  it("back down to the submitted figure takes back the arrear sent for a rise", async () => {
    await closed(IMRAN, "2026-11-10T05:00:00.000Z");
    await send("2026-11");
    hr.submitted.add("HR-EMP-00002:2026-11");
    const rise = await closed(IMRAN, "2026-11-11T05:00:00.000Z");
    await send("2026-11");
    await env.DB.prepare("UPDATE appointments SET deleted_at = ?2 WHERE id = ?1").bind(rise, NOW.toISOString()).run();
    await send("2026-11");
    expect(hr.payLines.has(`visit-pay-arrear:${IMRAN}:2026-11`)).toBe(false);
  });

  it("of one who left within the month is dated their last day, as Frappe takes it", async () => {
    hr.employees.set("HR-EMP-00002", anEmployee({ technicianId: IMRAN, relievingDate: "2026-11-20" }));
    await closed(IMRAN, "2026-11-10T05:00:00.000Z");
    await send("2026-11");
    expect(hr.payLines.get(`visit-pay:${IMRAN}:2026-11`)?.payrollDate).toBe("2026-11-20");
  });

  it("of one who left before the month is not sent, and Finance adds it to their settlement", async () => {
    await closed(IMRAN, "2026-11-10T05:00:00.000Z");
    await send("2026-11");
    hr.submitted.add("HR-EMP-00002:2026-11");
    hr.employees.set("HR-EMP-00002", anEmployee({ technicianId: IMRAN, relievingDate: "2026-11-30" }));
    await closed(IMRAN, "2026-11-11T05:00:00.000Z");
    expect((await send("2026-11")).sent).toBe(0);
    expect(hr.payLines.has(`visit-pay-arrear:${IMRAN}:2026-11`)).toBe(false);
    expect(await financeTasks()).toEqual([
      `Imran Qureshi left before 2026-12, so visit-pay-arrear:${IMRAN}:2026-11 was not sent to payroll: add its Rs 500 to their full and final settlement.`,
    ]);
  });

  it("of a technician linked to another Frappe employee since is left on the first, and Finance is told", async () => {
    await closed(IMRAN, "2026-11-10T05:00:00.000Z");
    await send("2026-11");
    hr.employees.set("HR-EMP-00011", anEmployee({ id: "HR-EMP-00011", technicianId: IMRAN }));
    await env.DB.prepare("UPDATE technicians SET hr_employee = 'HR-EMP-00011' WHERE id = ?1").bind(IMRAN).run();
    expect((await send("2026-11")).sent).toBe(0);
    expect(hr.payLines.get(`visit-pay:${IMRAN}:2026-11`)?.employeeId).toBe("HR-EMP-00002");
    expect(await financeTasks()).toEqual([
      `visit-pay:${IMRAN}:2026-11 stands on another Frappe employee than Imran Qureshi's: take it back there in Frappe, then send the month again.`,
    ]);
  });

  it("changed after HR drafted the month's slip tells Finance to make the draft again", async () => {
    await closed(IMRAN, "2026-11-10T05:00:00.000Z");
    await send("2026-11");
    hr.drafted.add("HR-EMP-00002:2026-11");
    await send("2026-11");
    expect(await financeTasks()).toEqual([]);
    await closed(IMRAN, "2026-11-11T05:00:00.000Z");
    await send("2026-11");
    expect(await financeTasks()).toEqual([
      "Imran Qureshi's draft payslip for 2026-11 no longer matches the console's pay lines: delete the draft and create it again from the Payroll Entry before approving it.",
    ]);
  });

  it("risen again after the next month's payroll is approved is settled by hand, the arrear left as paid", async () => {
    await closed(IMRAN, "2026-11-10T05:00:00.000Z");
    await send("2026-11");
    hr.submitted.add("HR-EMP-00002:2026-11");
    await closed(IMRAN, "2026-11-11T05:00:00.000Z");
    await send("2026-11");
    hr.submitted.add("HR-EMP-00002:2026-12");
    await closed(IMRAN, "2026-11-12T05:00:00.000Z");
    expect((await send("2026-11")).sent).toBe(0);
    expect(hr.payLines.get(`visit-pay-arrear:${IMRAN}:2026-11`)?.amount).toBe(500);
    expect(await financeTasks()).toEqual([
      "Imran Qureshi's visit pay arrear for 2026-11 changed after 2026-12's payroll was approved: it is now Rs 1000, Rs 500 was paid. Settle it in Frappe.",
    ]);
  });

  it("of a month paid to an employee the technician is no longer linked to is never sent again as arrear", async () => {
    await closed(IMRAN, "2026-11-10T05:00:00.000Z");
    await send("2026-11");
    hr.employees.set("HR-EMP-00011", anEmployee({ id: "HR-EMP-00011", technicianId: IMRAN }));
    hr.submitted.add("HR-EMP-00011:2026-11");
    await env.DB.prepare("UPDATE technicians SET hr_employee = 'HR-EMP-00011' WHERE id = ?1").bind(IMRAN).run();
    expect((await send("2026-11")).sent).toBe(0);
    expect(hr.payLines.has(`visit-pay-arrear:${IMRAN}:2026-11`)).toBe(false);
    expect(await financeTasks()).toEqual([
      `visit-pay:${IMRAN}:2026-11 stands on another Frappe employee than Imran Qureshi's: settle 2026-11's visit pay with that employee's payroll in Frappe.`,
    ]);
  });

  it("of a technician whose Frappe employee is gone is named with those not in Frappe, not refused", async () => {
    await closed(IMRAN, "2026-11-10T05:00:00.000Z");
    hr.employees.delete("HR-EMP-00002");
    expect(await send("2026-11")).toMatchObject({ refused: 0, notInFrappe: ["Imran Qureshi"] });
    expect(hr.payLines.size).toBe(0);
  });

  it("of one technician whose employee Frappe would not read is refused alone, and the rest go on", async () => {
    await closed(IMRAN, "2026-11-10T05:00:00.000Z");
    await closed(SAMEER, "2026-11-11T05:00:00.000Z");
    hr.failNext("employee", new HrRefused("unavailable", "Frappe answered 502"));
    expect(await send("2026-11")).toMatchObject({ sent: 1, refused: 1 });
    expect([...hr.payLines.values()].map((line) => line.employeeId)).toEqual(["HR-EMP-00009"]);
  });

  it("sent twice at once goes once: the second send finds the month under way", async () => {
    await closed(IMRAN, "2026-11-10T05:00:00.000Z");
    const both = await Promise.all([sendOf("2026-11"), sendOf("2026-11")]);
    expect(both.filter((sent) => sent === "busy")).toHaveLength(1);
    expect(await send("2026-11")).toMatchObject({ sent: 0 });
  });
});

describe("holiday pay", () => {
  it("is a day's base for each national holiday worked, over the days of a 31-day month", async () => {
    const visit = await closed(IMRAN, "2027-01-26T05:00:00.000Z");
    await aCheckin({ id: visit, technicianId: IMRAN }, { at: "2027-01-26T04:55:00.000Z" });
    hr.bases.set("HR-EMP-00002", 31_000);
    hr.bases.set("HR-EMP-00007", 24_800);
    hr.bases.set("HR-EMP-00008", 24_800);
    await send("2027-01");
    const holiday = [...hr.payLines.values()].filter((line) => line.component === "Holiday pay");
    expect(holiday).toEqual([
      {
        employeeId: "HR-EMP-00002",
        component: "Holiday pay",
        amount: 1000,
        payrollDate: "2027-01-31",
        marker: `holiday-pay:${IMRAN}:2027-01`,
      },
      {
        employeeId: "HR-EMP-00007",
        component: "Holiday pay",
        amount: 800,
        payrollDate: "2027-01-31",
        marker: `holiday-pay:HR-EMP-00007:2027-01`,
      },
    ]);
  });

  it("for someone Frappe holds no base for is not sent, and is a task for Finance", async () => {
    const visit = await closed(IMRAN, "2027-01-26T05:00:00.000Z");
    await aCheckin({ id: visit, technicianId: IMRAN }, { at: "2027-01-26T04:55:00.000Z" });
    await send("2027-01");
    expect([...hr.payLines.values()].filter((line) => line.component === "Holiday pay")).toEqual([]);
    expect(await financeTasks()).toContain(
      "Imran Qureshi has no base salary in Frappe, so 2027-01's holiday pay was not sent.",
    );
  });

  it("goes to no one once their slip is submitted, nor to a Care member Frappe does not know", async () => {
    const visit = await closed(IMRAN, "2027-01-26T05:00:00.000Z");
    await aCheckin({ id: visit, technicianId: IMRAN }, { at: "2027-01-26T04:55:00.000Z" });
    hr.bases.set("HR-EMP-00002", 31_000);
    hr.bases.set("HR-EMP-00007", 24_800);
    hr.submitted.add("HR-EMP-00002:2027-01");
    hr.employees.delete("HR-EMP-00008");
    expect(await send("2027-01")).toMatchObject({ refused: 0 });
    const holiday = [...hr.payLines.values()].filter((line) => line.component === "Holiday pay");
    expect(holiday.map((line) => line.employeeId)).toEqual(["HR-EMP-00007"]);
  });

  it("is not sent in a month with no national holiday", async () => {
    hr.bases.set("HR-EMP-00002", 31_000);
    await send("2026-12");
    expect(hr.calls.filter((c) => c.method === "baseSalary")).toEqual([]);
  });
});

describe("what a month's send would come to, asked before it", () => {
  /** Two approved reports of Asha's, and whether Zoho Expense answers. */
  const expensesOf = (answers = true): ExpenseProvider => ({
    approvedUnpaid: () =>
      answers
        ? Promise.resolve(
            [12_050, 20_000].map((paise, at) => ({
              id: `r${String(at)}`,
              number: `ER-0000${String(at)}`,
              submitterId: "zx-asha",
              submitterName: "Asha Rao",
              submitterEmail: ASHA,
              paise,
              approvedDate: "2027-01-20",
            })),
          )
        : Promise.reject(new Error("Zoho Expense answered 503")),
    markReimbursed: () => Promise.resolve(),
  });
  const refusal = () => new HrRefused("unavailable", "Frappe answered 502");
  const asked = (month: string, expense: ExpenseProvider | null = null) => payrollToSend(context(), month, expense);
  /** The people and paise the lines in payroll come to. */
  const written = () => {
    const lines = [...hr.payLines.values()];
    return {
      people: new Set(lines.map((line) => line.employeeId)).size,
      total: Math.round(lines.reduce((sum, line) => sum + line.amount * 100, 0)),
    };
  };
  const rowsIn = async (table: string) =>
    (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())?.n;

  it("is the lines the send then writes, a person paid three ways counted once, and writes nothing itself", async () => {
    const visit = await closed(IMRAN, "2027-01-26T05:00:00.000Z");
    await aCheckin({ id: visit, technicianId: IMRAN }, { at: "2027-01-26T04:55:00.000Z" });
    await closed(SAMEER, "2027-01-12T05:00:00.000Z", "first_fit");
    await closed(ANIL, "2027-01-13T05:00:00.000Z");
    hr.bases.set("HR-EMP-00002", 31_000);
    hr.bases.set("HR-EMP-00007", 24_800);
    const question = await asked("2027-01", expensesOf());
    expect(question).toEqual({
      people: 2,
      total: 50_000 + 100_000 + 80_000 + 32_050,
      holidayPay: 180_000,
      expenses: 32_050,
      withoutRate: ["Sameer Bhatt"],
      notInFrappe: ["Anil Kumar"],
      unread: 0,
      expensesUnread: false,
    });
    expect(hr.payLines.size).toBe(0);
    expect(await financeTasks()).toEqual([]);
    expect(await rowsIn("hr_payroll_sends")).toBe(0);
    expect(await rowsIn("hr_reimbursements")).toBe(0);
    await sendPayrollInputs(context(), "2027-01", { by: "finance@maneman.test", expense: expensesOf() });
    expect(written()).toEqual({ people: question.people, total: question.total });
    // Sent before and unchanged, it is still what the month pays.
    expect(await asked("2027-01", expensesOf())).toEqual(question);
  });

  it("is only the arrear once the slip is approved, and nothing for one who left before the line's month", async () => {
    await closed(IMRAN, "2026-11-10T05:00:00.000Z");
    await send("2026-11");
    hr.submitted.add("HR-EMP-00002:2026-11");
    expect(await asked("2026-11")).toMatchObject({ people: 0, total: 0 });
    await closed(IMRAN, "2026-11-11T05:00:00.000Z");
    expect(await asked("2026-11")).toMatchObject({ people: 1, total: 50_000 });
    hr.employees.set("HR-EMP-00002", anEmployee({ technicianId: IMRAN, relievingDate: "2026-11-20" }));
    expect(await asked("2026-11")).toMatchObject({ people: 0, total: 0 });
  });

  it("leaves out a line that stands on another employee, as the send does", async () => {
    await closed(IMRAN, "2026-11-10T05:00:00.000Z");
    await send("2026-11");
    hr.employees.set("HR-EMP-00012", anEmployee({ id: "HR-EMP-00012", technicianId: IMRAN }));
    await env.DB.prepare("UPDATE technicians SET hr_employee = 'HR-EMP-00012' WHERE id = ?1").bind(IMRAN).run();
    expect(await asked("2026-11")).toMatchObject({ people: 0, total: 0 });
  });

  it("says whom it could not read and that the expenses were not, with the rest still counted", async () => {
    await closed(IMRAN, "2026-11-10T05:00:00.000Z");
    await env.DB.prepare(
      "INSERT INTO visit_pay_rates (id, grade_id, city, visit_kind, amount, effective_from, set_by, set_at) VALUES (?1, ?2, NULL, 'first_fit', 70000, '2026-01-01', 'ops', ?3)",
    )
      .bind(crypto.randomUUID(), GRADE, NOW.toISOString())
      .run();
    await closed(SAMEER, "2026-11-11T05:00:00.000Z", "first_fit");
    hr.failNext("employee", refusal());
    const question = await asked("2026-11", expensesOf(false));
    expect(question).toMatchObject({ people: 1, total: 70_000, unread: 1, expensesUnread: true });
  });

  it("keeps staging's guard out of both: a real person is neither paid nor unread", async () => {
    await closed(IMRAN, "2026-11-10T05:00:00.000Z");
    hr.failNext("employee", new HrRefused("not_test", "not a Test employee"));
    expect(await asked("2026-11")).toMatchObject({ people: 0, total: 0, unread: 0 });
  });

  it("asks of no more than five people at once", async () => {
    let open = 0;
    let most = 0;
    for (let nth = 0; nth < 12; nth += 1) {
      const id = `44444444-4444-4444-8444-4444444445${String(nth).padStart(2, "0")}`;
      hr.employees.set(`HR-EMP-1${String(nth)}`, anEmployee({ id: `HR-EMP-1${String(nth)}`, technicianId: id }));
      await aTechnician({
        id,
        name: `Test technician ${String(nth)}`,
        initials: "TT",
        mobile_e164: `+9198100001${String(nth).padStart(2, "0")}`,
        hr_employee: `HR-EMP-1${String(nth)}`,
      });
    }
    for (let nth = 0; nth < 14; nth += 1) {
      hr.during("employee", async () => {
        open += 1;
        most = Math.max(most, open);
        await new Promise((done) => setTimeout(done, 1));
        open -= 1;
      });
    }
    await asked("2026-11");
    expect(most).toBe(5);
  });
});

describe("a send stopped, or met by a change", () => {
  it("writes no line, task or record where what was agreed to no longer holds", async () => {
    await closed(IMRAN, "2026-11-10T05:00:00.000Z");
    const sender = { by: "finance@maneman.test", expense: null };
    const stopped = await sendPayrollInputs(context(), "2026-11", sender, () => Promise.resolve("pay_changed"));
    expect(stopped).toBe("pay_changed");
    expect(hr.payLines.size).toBe(0);
    expect(await env.DB.prepare("SELECT month FROM hr_payroll_sends").first()).toBeNull();
    // The month is let go: the next send has it.
    expect(await send("2026-11")).toMatchObject({ sent: 1 });
  });

  it("sees a slip approved while the others were being read, and sends the rise as arrear", async () => {
    await closed(SAMEER, "2026-11-11T05:00:00.000Z");
    await send("2026-11");
    await closed(SAMEER, "2026-11-12T05:00:00.000Z");
    // Approved as the technician before him is worked out, after the month was asked about.
    const agreed = await payrollToSend(context(), "2026-11", null);
    expect(agreed.total).toBe(100_000);
    hr.during("withdrawPayLine", () => Promise.resolve(hr.submitted.add("HR-EMP-00009:2026-11")));
    await send("2026-11");
    expect(hr.payLines.get(`visit-pay:${SAMEER}:2026-11`)?.amount).toBe(500);
    expect(hr.payLines.get(`visit-pay-arrear:${SAMEER}:2026-11`)?.amount).toBe(500);
  });

  it("pays the holiday pay and expenses its check added up, whatever they come to since", async () => {
    let paise = 12_000;
    const expense: ExpenseProvider = {
      approvedUnpaid: () =>
        Promise.resolve([
          {
            ...{ id: "r1", number: "ER-00001", submitterId: "zx-asha", submitterName: "Asha Rao" },
            ...{ submitterEmail: ASHA, paise, approvedDate: "2027-01-20" },
          },
        ]),
      markReimbursed: () => Promise.resolve(),
    };
    hr.bases.set("HR-EMP-00007", 24_800);
    const sent = await sendPayrollInputs(
      context(),
      "2027-01",
      { by: "finance@maneman.test", expense },
      async (owed) => {
        expect(await payrollToSend(context(), "2027-01", expense, owed)).toMatchObject({ people: 1, total: 92_000 });
        hr.bases.set("HR-EMP-00007", 49_600);
        paise = 104_000;
        return null;
      },
    );
    expect(sent).toMatchObject({ sent: 2, refused: 0 });
    expect(hr.payLines.get("holiday-pay:HR-EMP-00007:2027-01")?.amount).toBe(800);
    expect(hr.payLines.get("reimbursement:HR-EMP-00007:2027-01")?.amount).toBe(120);
    expect(await env.DB.prepare("SELECT amount_paise FROM hr_reimbursements").first()).toEqual({
      amount_paise: 12_000,
    });
  });

  it("sends no expenses while another month's are going, and says so", async () => {
    await closed(IMRAN, "2026-11-10T05:00:00.000Z");
    const expense: ExpenseProvider = {
      approvedUnpaid: () =>
        Promise.resolve([
          {
            ...{ id: "r1", number: "ER-00001", submitterId: "zx-asha", submitterName: "Asha Rao" },
            ...{ submitterEmail: ASHA, paise: 12_000, approvedDate: "2026-10-20" },
          },
        ]),
      markReimbursed: () => Promise.resolve(),
    };
    const sendIt = () => sendPayrollInputs(context(), "2026-11", { by: "finance@maneman.test", expense });
    const until = new Date(NOW.getTime() + 60_000).toISOString();
    await env.DB.prepare("INSERT INTO hr_claims (claim, held_until) VALUES ('expenses', ?1)").bind(until).run();
    expect(await sendIt()).toMatchObject({ sent: 1, refused: 1, refusedOnly: 0, expensesUnread: true });
    await env.DB.prepare("DELETE FROM hr_claims WHERE claim = 'expenses'").run();
    expect(await sendIt()).toMatchObject({ sent: 1, refused: 0, expensesUnread: false });
  });

  it("leaves out whom its check could not read, though Frappe answers by then", async () => {
    await closed(IMRAN, "2026-11-10T05:00:00.000Z");
    await closed(SAMEER, "2026-11-11T05:00:00.000Z");
    hr.failNext("slipSubmitted", new HrRefused("unavailable", "Frappe answered 502"));
    const sent = await sendPayrollInputs(
      context(),
      "2026-11",
      { by: "finance@maneman.test", expense: null },
      async (owed) => {
        expect(await payrollToSend(context(), "2026-11", null, owed)).toMatchObject({ total: 50_000, unread: 1 });
        return null;
      },
    );
    expect(sent).toMatchObject({ sent: 1, refusedOnly: 0, unread: 1 });
    expect([...hr.payLines.values()].map((line) => line.amount)).toEqual([500]);
    // The next send, whose check reads everyone, has them.
    expect(await send("2026-11")).toMatchObject({ sent: 1, unread: 0 });
  });

  it("counts a person refused twice as one, and names the visits with no rate of one whose others go", async () => {
    await closed(IMRAN, "2027-01-12T05:00:00.000Z", "first_fit");
    const visit = await closed(IMRAN, "2027-01-26T05:00:00.000Z");
    await aCheckin({ id: visit, technicianId: IMRAN }, { at: "2027-01-26T04:55:00.000Z" });
    hr.bases.set("HR-EMP-00002", 31_000);
    expect(await payrollToSend(context(), "2027-01", null)).toMatchObject({
      withoutRate: ["Imran Qureshi"],
      people: 1,
    });
    const no = new HrRefused("validation", "Frappe would not take it");
    hr.failNext("sendPayLine", no);
    hr.failNext("sendPayLine", no);
    expect(await send("2027-01")).toMatchObject({ sent: 0, refused: 2, refusedOnly: 1 });
    expect(await send("2027-01")).toMatchObject({ sent: 2, refused: 0 });
    expect(hr.payLines.get(`visit-pay:${IMRAN}:2027-01`)?.amount).toBe(500);
  });

  it("tells those not read from those refused, and records them together", async () => {
    await closed(IMRAN, "2026-11-10T05:00:00.000Z");
    await closed(SAMEER, "2026-11-11T05:00:00.000Z");
    hr.failNext("employee", new HrRefused("unavailable", "Frappe answered 502"));
    hr.failNext("sendPayLine", new HrRefused("validation", "Frappe would not take it"));
    expect(await send("2026-11")).toMatchObject({ sent: 0, refused: 2, refusedOnly: 1, unread: 1 });
    expect(await env.DB.prepare("SELECT refused FROM hr_payroll_sends").first()).toEqual({ refused: 2 });
  });
});

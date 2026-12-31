// Sending a month's visit and holiday pay to Frappe HR's payroll from the Technician pay page
// (src/routes/ops/technician-payroll.ts): Finance with a national grant sends it, and the month's statement then says
// when it went and what was held back. NOW is Monday 21 September 2026. Every name here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import type { CronContext } from "../../../src/scheduled/cron.ts";
import { hrPayrollInputsJob } from "../../../src/scheduled/hr-jobs.ts";
import { appFor, fakeDependencies, LOCAL_CONFIG, markDatabase, NOW, request } from "../helpers.ts";
import { enforce, listStaff, person } from "../ops/staff-fixtures.ts";
import type { ExpenseProvider } from "../../../src/providers/expense/index.ts";
import { HrRefused } from "../../../src/providers/hr/index.ts";
import { anEmployee, fakeHr, type FakeHr } from "./fake-hr.ts";
import { aTechnician, aVisit } from "../fixtures/index.ts";

const IMRAN = "44444444-4444-4444-8444-444444444441";
const GRADE = "55555555-5555-4555-8555-555555555551";

let hr: FakeHr;

const consoleAs = (email: string, withHr = true, expense: ExpenseProvider | null = null): App => {
  const access = { verify: () => Promise.resolve({ ok: true as const, identity: person(email) }) };
  return appFor("local", fakeDependencies({ access, hr: withHr ? hr : null, expense }), {}, "ops");
};

const sendFor = (app: App, month: string, agreed?: object) =>
  request(app, "/api/technician-pay/send-to-payroll", {
    method: "POST",
    headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
    body: JSON.stringify({ month, agreed }),
  });

/** A service visit of Imran's, closed as done. */
async function closeVisit(start: string): Promise<void> {
  const visit = crypto.randomUUID();
  await aVisit({ id: visit, technician_id: IMRAN, window_start: start });
  await env.DB.prepare(
    "INSERT INTO visit_outcomes (id, appointment_id, outcome, updated_at) VALUES (?1, ?2, 'done', ?3)",
  )
    .bind(crypto.randomUUID(), visit, NOW.toISOString())
    .run();
}

beforeEach(async () => {
  await markDatabase();
  hr = fakeHr();
  hr.employees.set("HR-EMP-00002", anEmployee({ technicianId: IMRAN }));
  await aTechnician({ id: IMRAN, name: "Imran Qureshi", initials: "IQ", hr_employee: "HR-EMP-00002" });
  const at = NOW.toISOString();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO pay_grades (id, name, created_by, created_at) VALUES (?1, 'Senior', 'ops', ?2)").bind(
      GRADE,
      at,
    ),
    env.DB.prepare(
      "INSERT INTO technician_grades (technician_id, grade_id, effective_from, set_by, set_at) VALUES (?1, ?2, '2026-01-01', 'ops', ?3)",
    ).bind(IMRAN, GRADE, at),
    env.DB.prepare(
      `INSERT INTO visit_pay_rates (id, grade_id, city, visit_kind, amount, effective_from, set_by, set_at)
       VALUES (?1, ?2, NULL, 'service', 50000, '2026-01-01', 'ops', ?3)`,
    ).bind(crypto.randomUUID(), GRADE, at),
  ]);
  await closeVisit("2026-08-10T05:00:00.000Z");
  await listStaff("finance@maneman.test", ["finance:manage:national"]);
  await listStaff("finance.delhi@maneman.test", ["finance:manage:city:Delhi"]);
  await enforce();
});

describe("send to payroll", () => {
  it("sends the month for national Finance, and the statement then says when and by whom", async () => {
    const finance = consoleAs("finance@maneman.test");
    const answer = await sendFor(finance, "2026-08");
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({
      sent_at: NOW.toISOString(),
      sent_by: "finance@maneman.test",
      lines_sent: 1,
      without_rate: [],
      not_in_frappe: [],
      refused: 0,
      refused_only: 0,
      unread: 0,
      expenses_unread: false,
    });
    expect(hr.payLines.get(`visit-pay:${IMRAN}:2026-08`)?.amount).toBe(500);
    const statement = await (
      await request(finance, "/api/technician-pay/statement?month=2026-08")
    ).json<{
      payroll: { sent_by: string } | null;
    }>();
    expect(statement.payroll).toMatchObject({ sent_by: "finance@maneman.test", lines_sent: 1 });
    const other = await (
      await request(finance, "/api/technician-pay/statement?month=2026-07")
    ).json<{
      payroll: unknown;
    }>();
    expect(other.payroll).toBeNull();
    // The send is national and names technicians of every city: a city's Finance reads the month's lines alone.
    const delhi = await (
      await request(consoleAs("finance.delhi@maneman.test"), "/api/technician-pay/statement?month=2026-08")
    ).json<{ payroll: unknown }>();
    expect(delhi.payroll).toBeNull();
  });

  it("is refused to a city's Finance, for a month that is not one, and where HR is off", async () => {
    expect((await sendFor(consoleAs("finance.delhi@maneman.test"), "2026-08")).status).toBe(403);
    expect((await sendFor(consoleAs("finance@maneman.test"), "2026-13")).status).toBe(400);
    expect((await sendFor(consoleAs("finance@maneman.test", false), "2026-08")).status).toBe(503);
    expect(hr.payLines.size).toBe(0);
  });

  it("goes where the month is as it was asked, and not where the sum has moved or fewer can be read", async () => {
    const finance = consoleAs("finance@maneman.test");
    const question = await request(finance, "/api/technician-pay/payroll?month=2026-08");
    expect(await question.json()).toEqual({
      month: "2026-08",
      people: 1,
      total: 50_000,
      holiday_pay: 0,
      expenses: 0,
      without_rate: [],
      not_in_frappe: [],
      unread: 0,
      expenses_unread: false,
    });
    const agreed = { people: 1, total: 50_000, unread: 0, expenses_unread: false };
    const codeOf = async (answer: Response) => (await answer.json<{ error: { code: string } }>()).error.code;
    expect(await codeOf(await sendFor(finance, "2026-08", { ...agreed, total: 40_000 }))).toBe("pay_changed");
    expect(await codeOf(await sendFor(finance, "2026-08", { ...agreed, people: 2 }))).toBe("pay_changed");
    hr.failNext("employee", new HrRefused("unavailable", "Frappe answered 502"));
    expect(await codeOf(await sendFor(finance, "2026-08", agreed))).toBe("pay_unread");
    expect(hr.payLines.size).toBe(0);
    expect((await sendFor(finance, "2026-08", agreed)).status).toBe(200);
    expect(hr.payLines.size).toBe(1);
  });

  it("pays what was agreed to where a visit is closed while the month is checked", async () => {
    hr.during("employee", () => closeVisit("2026-08-11T05:00:00.000Z"));
    const agreed = { people: 1, total: 50_000, unread: 0, expenses_unread: false };
    expect((await sendFor(consoleAs("finance@maneman.test"), "2026-08", agreed)).status).toBe(200);
    expect(hr.payLines.get(`visit-pay:${IMRAN}:2026-08`)?.amount).toBe(500);
  });

  it("pays an expense report in one month alone, though two unsent months are sent at once", async () => {
    hr.expenseUsers.set("HR-EMP-00002", "zx-imran");
    const report = { id: "r1", number: "ER-00001", paise: 1_000_000, approvedDate: "2026-07-20" };
    const by = { submitterId: "zx-imran", submitterName: "Imran Qureshi", submitterEmail: null };
    const finance = consoleAs("finance@maneman.test", true, {
      approvedUnpaid: () => Promise.resolve([{ ...report, ...by }]),
      markReimbursed: () => Promise.resolve(),
    });
    const agreed = { people: 1, total: 1_000_000, unread: 0, expenses_unread: false };
    const july: number[] = [];
    // Sent as August's visit pay is written, once August's check has found the report unsent.
    hr.during("sendPayLine", async () => july.push((await sendFor(finance, "2026-07", agreed)).status));
    const august = await sendFor(finance, "2026-08", { ...agreed, total: 1_050_000 });
    expect(july).toEqual([200]);
    expect(await august.json()).toMatchObject({ lines_sent: 1, refused_only: 0, unread: 1 });
    const paid = [...hr.payLines.values()].filter((line) => line.component === "Expense reimbursement");
    expect(paid.map((line) => line.marker)).toEqual(["reimbursement:HR-EMP-00002:2026-07"]);
  });

  it("tells Finance where the 1st's run finds the month being sent, and pays it once", async () => {
    const cron = {
      env,
      deps: fakeDependencies({ hr }),
      config: LOCAL_CONFIG,
      inputs: () => Promise.resolve({ workingHours: null, halfDayLeaveHours: 4 }),
      slot: { start: NOW, date: "2026-09-01" },
    };
    hr.during("sendPayLine", () => hrPayrollInputsJob(cron as unknown as CronContext));
    expect((await sendFor(consoleAs("finance@maneman.test"), "2026-08")).status).toBe(200);
    expect(hr.calls.filter((call) => call.method === "sendPayLine")).toHaveLength(1);
    const told = await env.DB.prepare("SELECT what FROM staff_tasks WHERE department = 'finance'").all();
    expect(told.results).toEqual([
      { what: "2026-08's pay was already being sent on the 1st. Open Technician pay and check that it went." },
    ]);
  });

  it("is asked about by national Finance alone, and says where HR is off", async () => {
    const path = "/api/technician-pay/payroll?month=2026-08";
    expect((await request(consoleAs("finance.delhi@maneman.test"), path)).status).toBe(403);
    const off = await request(consoleAs("finance@maneman.test", false), path);
    expect(off.status).toBe(503);
    expect(await off.json()).toMatchObject({ error: { code: "hr_off" } });
  });
});

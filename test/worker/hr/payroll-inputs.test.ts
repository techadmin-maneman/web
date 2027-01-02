// Payroll's inputs from the console (src/domain/hr/payroll-inputs.ts; docs/hr/frappe-hr-design.md, "Visit pay and
// holiday pay"): each linked technician's visit pay from the month's statement as one line, replaced while the slip is
// a draft, a rise after it is submitted as next month's arrear, a fall a task for Finance; and a day's base pay for
// each national holiday worked. Every name here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { sendPayrollInputs } from "../../../src/domain/hr/payroll-inputs.ts";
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
const context = () => ({ db: env.DB, hr, environment: "staging" as const, now: NOW, clock: () => NOW });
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
    expect(await financeTasks()).toEqual([
      "Imran Qureshi (HR-EMP-00002): visit pay for 2026-11: an arrear goes with 2026-12, as its payslip is approved. If that payslip is cancelled, send 2026-11 again before the new one is approved.",
    ]);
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
      "Imran Qureshi (HR-EMP-00002): visit pay for 2026-11 fell after its payroll was approved. Recover Rs 500 in Frappe.",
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
      "Imran Qureshi (HR-EMP-00002): visit pay arrear for 2026-12: they left before it, so it was not sent. Add its Rs 500 to their full and final settlement.",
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
      "Imran Qureshi (HR-EMP-00011): visit pay for 2026-11: it stands on another Frappe employee. Take it back there, then send the month again; where its payslip is approved, settle it there.",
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
      "Imran Qureshi (HR-EMP-00002): visit pay for 2026-11: its payslip may not carry it. It should pay Rs 1000. Make the draft again before it is approved.",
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
    expect(await financeTasks()).toContain(
      "Imran Qureshi (HR-EMP-00002): visit pay for 2026-11: its arrear changed after it was paid. It should be Rs 1000, and Rs 500 was paid. Settle it in Frappe.",
    );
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
      "Imran Qureshi (HR-EMP-00011): visit pay for 2026-11: it stands on another Frappe employee. Take it back there, then send the month again; where its payslip is approved, settle it there.",
    ]);
  });

  const own = () => hr.payLines.get(`visit-pay:${IMRAN}:2026-11`)?.amount;
  /** The month's slip approved, paying this much visit pay whatever the line is. */
  const approvedAt = (rupees: number) => {
    hr.submitted.approve("HR-EMP-00002:2026-11", rupees === 0 ? {} : { "Visit pay": rupees * 100 });
  };
  const arrear = () => hr.payLines.get(`visit-pay-arrear:${IMRAN}:2026-11`)?.amount;

  it("that an approved slip paid is not sent again, though its line has been cancelled since", async () => {
    await closed(IMRAN, "2026-11-10T05:00:00.000Z");
    approvedAt(500);
    await send("2026-11");
    expect([own(), arrear()]).toEqual([undefined, undefined]);
    expect(await financeTasks()).toEqual([]);
  });

  it("that an approved slip was made without goes whole as arrear, its own line taken back", async () => {
    await closed(IMRAN, "2026-11-10T05:00:00.000Z");
    await send("2026-11");
    approvedAt(0);
    await send("2026-11");
    expect([own(), arrear()]).toEqual([undefined, 500]);
  });

  it("of a month whose slip is cancelled with an arrear out is what is owed less that arrear", async () => {
    await closed(IMRAN, "2026-11-10T05:00:00.000Z");
    await send("2026-11");
    hr.submitted.add("HR-EMP-00002:2026-11");
    await closed(IMRAN, "2026-11-11T05:00:00.000Z");
    await send("2026-11");
    hr.submitted.delete("HR-EMP-00002:2026-11");
    await closed(IMRAN, "2026-11-12T05:00:00.000Z");
    await send("2026-11");
    expect([own(), arrear()]).toEqual([1000, 500]);
  });

  it("of such a month fallen below its arrear takes the arrear back, and is the month's own line whole", async () => {
    await closed(IMRAN, "2026-11-10T05:00:00.000Z");
    const fallen = await closed(IMRAN, "2026-11-11T05:00:00.000Z");
    approvedAt(0);
    await send("2026-11");
    expect([own(), arrear()]).toEqual([undefined, 1000]);
    hr.submitted.delete("HR-EMP-00002:2026-11");
    await env.DB.prepare("UPDATE appointments SET deleted_at = ?2 WHERE id = ?1").bind(fallen, NOW.toISOString()).run();
    await send("2026-11");
    expect([own(), arrear()]).toEqual([500, undefined]);
  });

  it("keeps the other line where taking one back is refused", async () => {
    await closed(IMRAN, "2026-11-10T05:00:00.000Z");
    await send("2026-11");
    approvedAt(0);
    hr.failNext("withdrawPayLine", new HrRefused("unavailable", "Frappe answered 502"));
    hr.during("sendPayLine", () => Promise.reject(new Error("the arrear went beside the line")));
    expect(await send("2026-11")).toMatchObject({ refused: 1 });
    expect([own(), arrear()]).toEqual([500, undefined]);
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
        marker: `holiday-pay:care:staging:${ASHA}:2027-01`,
      },
    ]);
  });

  it("for someone Frappe holds no base for is not sent, and is a task for Finance", async () => {
    const visit = await closed(IMRAN, "2027-01-26T05:00:00.000Z");
    await aCheckin({ id: visit, technicianId: IMRAN }, { at: "2027-01-26T04:55:00.000Z" });
    await send("2027-01");
    expect([...hr.payLines.values()].filter((line) => line.component === "Holiday pay")).toEqual([]);
    expect(await financeTasks()).toContain(
      "Imran Qureshi (HR-EMP-00002): holiday pay for 2027-01: no base salary in Frappe, so none was sent. Add it there.",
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
    expect(await financeTasks()).toContain(
      "Imran Qureshi (HR-EMP-00002): holiday pay for 2027-01: its approved payslip has another sum. It should be Rs 1000, and it pays Rs 0. Settle it in Frappe.",
    );
  });

  it("of a Care member who is a technician too is the technician's alone, and Finance is told", async () => {
    const visit = await closed(IMRAN, "2027-01-26T05:00:00.000Z");
    await aCheckin({ id: visit, technicianId: IMRAN }, { at: "2027-01-26T04:55:00.000Z" });
    hr.employees.set("HR-EMP-00002", anEmployee({ name: "Imran Qureshi", technicianId: IMRAN, email: ASHA }));
    hr.employees.delete("HR-EMP-00007");
    hr.bases.set("HR-EMP-00002", 31_000);
    await send("2027-01");
    const holiday = [...hr.payLines.values()].filter((line) => line.component === "Holiday pay");
    expect(holiday.map((line) => line.marker)).toEqual([`holiday-pay:${IMRAN}:2027-01`]);
    expect(await financeTasks()).toContain(
      "Imran Qureshi (HR-EMP-00002): holiday pay for 2027-01 went as a technician's alone. They are on Care too: add any more it owes in Frappe.",
    );
  });

  it("of a Care member moved to another employee is left on the first, and Finance is told", async () => {
    hr.bases.set("HR-EMP-00007", 24_800);
    hr.bases.set("HR-EMP-00011", 24_800);
    await send("2027-01");
    hr.employees.set("HR-EMP-00007", anEmployee({ id: "HR-EMP-00007", name: "Asha Rao", role: "care", email: null }));
    hr.employees.set("HR-EMP-00011", anEmployee({ id: "HR-EMP-00011", name: "Asha Rao", role: "care", email: ASHA }));
    await send("2027-01");
    const holiday = [...hr.payLines.values()].filter((line) => line.component === "Holiday pay");
    expect(holiday.map((line) => line.employeeId)).toEqual(["HR-EMP-00007"]);
    expect((await financeTasks()).join()).toContain(
      "Asha Rao (HR-EMP-00011): holiday pay for 2027-01: it stands on another Frappe employee.",
    );
  });

  it("is not sent in a month with no national holiday", async () => {
    hr.bases.set("HR-EMP-00002", 31_000);
    await send("2026-12");
    expect(hr.calls.filter((c) => c.method === "baseSalary")).toEqual([]);
  });
});

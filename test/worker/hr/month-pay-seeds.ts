// Visit pay, its arrears and holiday pay over months sent in any order (src/domain/hr/payroll-inputs.ts, month-pay.ts),
// seeded runs through the real provider on a payroll of documents (./frappe-payroll-site.ts): calls to Frappe and D1 go
// wrong, a run is cut off, visits are closed and taken away between sends, HR makes, approves, cancels and remakes
// payslips, and a technician or a Care member moves to another employee. By the end each month of a technician's visits
// is paid what it is owed, in its own payslips and the next month's arrear, or Finance was told of that person's pay;
// where nobody was told it is paid to the paisa. Nobody has two holiday lines a month. Every name here is made up.

import { env } from "cloudflare:workers";
import { expect, vi } from "vitest";
import { sendPayrollInputs } from "../../../src/domain/hr/payroll-inputs.ts";
import { createLogger } from "../../../src/log.ts";
import { createFrappeHr } from "../../../src/providers/hr/frappe.ts";
import { markDatabase } from "../basics.ts";
import { aCheckin, aTechnician, aVisit } from "../fixtures/index.ts";
import { PRODUCTION } from "./fake-frappe-site.ts";
import { frappePayrollSite } from "./frappe-payroll-site.ts";
import { numbers, toldFinance, troubles } from "./payroll-seeds.ts";

const STEPS = 30;
/** 26 January is the one national holiday among them. */
const MONTHS = ["2026-12", "2027-01", "2027-02", "2027-03"] as const;
const GRADE = "55555555-5555-4555-8555-555555555551";
const RATE = 50_000;
const CARE = "asha@maneman.test";
/** Each technician, and the two employees they may be linked to; the last moves onto one who is on Care as well. */
const TECHNICIANS = [
  { id: "44444444-4444-4444-8444-444444444441", name: "Imran Qureshi", employees: ["HR-EMP-00002", "HR-EMP-00012"] },
  { id: "44444444-4444-4444-8444-444444444442", name: "Sameer Bhatt", employees: ["HR-EMP-00009", "HR-EMP-00007"] },
] as const;
const CARE_EMPLOYEES = ["HR-EMP-00007", "HR-EMP-00017"] as const;
const LINKED = ["HR-EMP-00002", "HR-EMP-00009"] as const;
const PEOPLE = ["HR-EMP-00002", "HR-EMP-00012", "HR-EMP-00009", "HR-EMP-00007", "HR-EMP-00017"] as const;

export async function setUp(): Promise<void> {
  await markDatabase();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const at = "2026-09-21T06:30:00.000Z";
  for (const [nth, { id, name, employees }] of TECHNICIANS.entries()) {
    const mobile = `+91981000000${String(nth)}`;
    await aTechnician({ id, name, initials: name.slice(0, 2), mobile_e164: mobile, hr_employee: employees[0] });
  }
  await env.DB.batch([
    env.DB.prepare("INSERT INTO pay_grades (id, name, created_by, created_at) VALUES (?1, 'Senior', 'ops', ?2)").bind(
      GRADE,
      at,
    ),
    ...TECHNICIANS.map(({ id }) =>
      env.DB.prepare(
        "INSERT INTO technician_grades (technician_id, grade_id, effective_from, set_by, set_at) VALUES (?1, ?2, '2026-01-01', 'ops', ?3)",
      ).bind(id, GRADE, at),
    ),
    env.DB.prepare(
      `INSERT INTO visit_pay_rates (id, grade_id, city, visit_kind, amount, effective_from, set_by, set_at)
       VALUES (?1, ?2, NULL, 'service', ${String(RATE)}, '2026-01-01', 'ops', ?3)`,
    ).bind(crypto.randomUUID(), GRADE, at),
    env.DB.prepare("INSERT INTO staff (email, active, added_by, added_at) VALUES (?1, 1, 'test', ?2)").bind(CARE, at),
    env.DB.prepare(
      `INSERT INTO staff_roles (email, role, geography, place, given_by, given_at)
       VALUES (?1, 'care_agent', 'national', NULL, 'test', ?2)`,
    ).bind(CARE, at),
  ]);
}

export async function runMonthPay(seed: number): Promise<void> {
  const site = frappePayrollSite();
  const trouble = troubles(numbers(seed), site);
  const { chance, pick } = trouble;
  /** In the odd seeds HR makes every draft again after a send, as Finance is told to. */
  const isHeeded = seed % 2 === 1;
  const docs = new Map(PEOPLE.map((id) => [id, site.employee(id)]));
  for (const employee of PEOPLE) {
    site.put("Salary Structure Assignment", { employee, docstatus: 1, from_date: "2026-01-01", base: 31_000 });
  }
  const careIs = (nth: 0 | 1) => {
    for (const [each, id] of CARE_EMPLOYEES.entries()) {
      Object.assign(docs.get(id) ?? {}, { company_email: each === nth ? CARE : "" });
    }
  };
  careIs(0);
  let at = Date.parse("2027-04-01T01:00:00.000Z");
  const clock = () => new Date(at);
  const later = (minutes: number) => {
    site.landAll();
    at += minutes * 60_000;
  };
  const send = (month: string) => {
    const hr = createFrappeHr(PRODUCTION, { fetch: site.fetch, log: createLogger() });
    const context = { db: trouble.db, hr, environment: "production" as const, now: clock(), clock };
    return sendPayrollInputs(context, month, { by: "finance", expense: null }).catch(() => null);
  };
  const troubled = async (work: () => Promise<unknown>) => {
    trouble.start();
    await work();
    trouble.stop();
  };

  const visits: { id: string; technician: string; month: string }[] = [];
  const closeVisit = async () => {
    const [{ id: technician }, month, id] = [
      pick(TECHNICIANS),
      pick(MONTHS.slice(0, chance(0.8) ? 2 : 3)),
      crypto.randomUUID(),
    ];
    const start = month === "2027-01" ? "2027-01-26T05:00:00.000Z" : `${month}-10T05:00:00.000Z`;
    await aVisit({ id, technician_id: technician, window_start: start, type: "service" });
    await env.DB.prepare(
      "INSERT INTO visit_outcomes (id, appointment_id, outcome, updated_at) VALUES (?1, ?2, 'done', ?3)",
    )
      .bind(crypto.randomUUID(), id, start)
      .run();
    if (month === "2027-01") await aCheckin({ id, technicianId: technician }, { at: "2027-01-26T04:55:00.000Z" });
    visits.push({ id, technician, month });
  };
  const open = new Set<string>(MONTHS);
  const payslip = () => {
    // Mostly the two technicians' own, in the months most sent, so that a slip meets its lines in every state.
    const [who, month] = [chance(0.8) ? pick(LINKED) : pick(PEOPLE), pick([...open].slice(0, chance(0.8) ? 2 : 3))];
    const slip = site.slipOf(who, month);
    if (slip === undefined) site.draftSlip(who, month);
    else if (chance(0.5)) site.approveSlip(who, month);
    else site.dropSlip(who, month);
  };
  const steps: (() => unknown)[] = [
    closeVisit,
    closeVisit,
    async () => {
      const gone =
        visits.length === 0 ? undefined : visits.splice(Math.floor(chance(0.5) ? 0 : visits.length - 1), 1)[0];
      if (gone === undefined) return;
      await env.DB.prepare("UPDATE appointments SET deleted_at = ?2 WHERE id = ?1")
        .bind(gone.id, clock().toISOString())
        .run();
    },
    payslip,
    payslip,
    async () => {
      if (!chance(0.25)) return;
      if (chance(0.5)) {
        careIs(pick([0, 1] as const));
        return;
      }
      const { id, employees } = pick(TECHNICIANS);
      await env.DB.prepare("UPDATE technicians SET hr_employee = ?2 WHERE id = ?1").bind(id, pick(employees)).run();
    },
    () => {
      later(pick([1, 4, 11, 30]));
    },
    () => troubled(() => send(pick(MONTHS.slice(0, 3)))),
    () => troubled(() => send(pick(MONTHS.slice(0, 3)))),
    () => troubled(() => Promise.all([send(MONTHS[0]), send(MONTHS[1])])),
    () => troubled(() => Promise.all([send(MONTHS[1]), send(MONTHS[1])])),
  ];
  for (let step = 0; step < STEPS; step += 1) await pick(steps)();

  // All is quiet: each month is sent, and the one before it again where HR may not heed; its payslips are approved.
  // Where HR heeds it is sent once, so that no second send puts right what the first got wrong.
  for (const [nth, month] of MONTHS.entries()) {
    later(11);
    const before = MONTHS[nth - 1];
    if (before !== undefined && !isHeeded) await send(before);
    await send(month);
    for (const who of PEOPLE) {
      if ((isHeeded || chance(0.7)) && site.slipOf(who, month)?.docstatus === 0) site.dropSlip(who, month);
      site.draftSlip(who, month);
      site.approveSlip(who, month);
    }
    open.delete(month);
  }

  const told = await toldFinance();
  // A task that only says what goes, or what a draft HR has since made again lacked, excuses no wrong sum where HR heeds.
  const settled = /fell after|another Frappe employee|[Ss]ettle|technician's alone/;
  const isTold = (name: string, employees: readonly string[], what: string) =>
    told.some(
      (task) =>
        (task.startsWith(name) || employees.some((id) => task.includes(id))) &&
        task.includes(what) &&
        (!isHeeded || settled.test(task)),
    );
  const paid = (employees: readonly string[], month: string | undefined, part: string) =>
    month === undefined ? 0 : employees.reduce((sum, id) => sum + site.paid(id, month, part), 0);
  for (const { id, name, employees } of TECHNICIANS) {
    for (const [nth, month] of MONTHS.slice(0, 3).entries()) {
      const owed = visits.filter((visit) => visit.technician === id && visit.month === month).length * RATE;
      const sum = paid(employees, month, "Visit pay") + paid(employees, MONTHS[nth + 1], "Visit pay arrear");
      const about = `seed ${String(seed)}, ${name}'s visit pay for ${month}`;
      if (sum !== owed)
        expect(isTold(name, employees, "visit pay"), `${about}: ${String(sum)}, not ${String(owed)}`).toBe(true);
    }
  }
  for (const employee of PEOPLE) {
    const lines = site
      .docs("Additional Salary")
      .filter((line) => line.docstatus === 1 && line.employee === employee && line.salary_component === "Holiday pay");
    expect(lines.length, `seed ${String(seed)}, ${employee}'s holiday lines`).toBeLessThanOrEqual(1);
  }
  // The second technician may move onto an employee who is on Care, so those two are judged together.
  const [imran, sameer] = TECHNICIANS;
  const worked = (id: string) => (visits.some((visit) => visit.technician === id && visit.month === "2027-01") ? 1 : 0);
  const holidays = [
    { name: imran.name, employees: [...imran.employees], days: worked(imran.id) },
    {
      name: sameer.name,
      employees: [...new Set([...sameer.employees, ...CARE_EMPLOYEES])],
      days: worked(sameer.id) + 1,
    },
  ];
  for (const { name, employees, days } of holidays) {
    const sum = paid(employees, "2027-01", "Holiday pay");
    const about = `seed ${String(seed)}, ${name}'s holiday pay`;
    if (sum !== days * 100_000) expect(isTold(name, employees, "holiday pay"), `${about}: ${String(sum)}`).toBe(true);
  }
}

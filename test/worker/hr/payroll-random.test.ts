// Two months' pay sent in any order, seeded runs through the real routes (src/routes/ops/technician-payroll.ts, with
// src/domain/hr/payroll-inputs.ts and reimbursements.ts): visits close, a base salary rises, expenses are approved,
// another send starts, and Frappe fails, each between a question and its send or while the send is under way. What a
// send writes is never more than was agreed to, and all of it where nothing is said to be left out; a send refused
// writes nothing; an expense report is paid once, whichever month it goes in; and once all is quiet each month stands
// at what is owed. A failure names its seed. Every name here is made up.

import { env } from "cloudflare:workers";
import { afterAll, beforeEach, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import type { ExpenseReport } from "../../../src/providers/expense/index.ts";
import { HrRefused, type HrProvider } from "../../../src/providers/hr/index.ts";
import { aTechnician, aVisit } from "../fixtures/index.ts";
import { appFor, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { enforce, listStaff, person } from "../ops/staff-fixtures.ts";
import { anEmployee, fakeHr, type FakeHr } from "./fake-hr.ts";

const SEEDS = 20;
const STEPS = 10;
/** The second holds 26 January, a national holiday the Care member works. */
const MONTHS = ["2026-12", "2027-01"] as const;
type Month = (typeof MONTHS)[number];
const GRADE = "55555555-5555-4555-8555-555555555551";
const TECHNICIANS = [
  { id: "44444444-4444-4444-8444-444444444441", employee: "HR-EMP-00002", name: "Imran Tester" },
  { id: "44444444-4444-4444-8444-444444444442", employee: "HR-EMP-00009", name: "Sameer Tester" },
] as const;
const ASHA = { employee: "HR-EMP-00007", email: "asha@maneman.test" };
const VISIT_PAISE = 50_000;

const reached = {
  ...{ whole: 0, "in part": 0, moved: 0, "more unread": 0, "same month under way": 0 },
  ...{ "met by another month": 0, "met by a change": 0, "an expense in each month": 0 },
};

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

let hr: FakeHr;
let reports: ExpenseReport[];
/** What is owed, by month: each technician's closed visits. */
let visits: Map<string, number>;
let base: number;
let finance: App;

beforeEach(async () => {
  await markDatabase();
  hr = fakeHr();
  reports = [];
  visits = new Map();
  base = 31_000;
  const at = NOW.toISOString();
  await env.DB.prepare("INSERT INTO pay_grades (id, name, created_by, created_at) VALUES (?1, 'Senior', 'ops', ?2)")
    .bind(GRADE, at)
    .run();
  await env.DB.prepare(
    `INSERT INTO visit_pay_rates (id, grade_id, city, visit_kind, amount, effective_from, set_by, set_at)
     VALUES (?1, ?2, NULL, 'service', ?3, '2026-01-01', 'ops', ?4)`,
  )
    .bind(crypto.randomUUID(), GRADE, VISIT_PAISE, at)
    .run();
  for (const [nth, { id, employee, name }] of TECHNICIANS.entries()) {
    hr.employees.set(employee, anEmployee({ id: employee, name, technicianId: id }));
    hr.expenseUsers.set(employee, employee);
    await aTechnician({ id, name, initials: "TT", mobile_e164: `+91981000010${String(nth)}`, hr_employee: employee });
    await env.DB.prepare(
      "INSERT INTO technician_grades (technician_id, grade_id, effective_from, set_by, set_at) VALUES (?1, ?2, '2026-01-01', 'ops', ?3)",
    )
      .bind(id, GRADE, at)
      .run();
  }
  hr.employees.set(
    ASHA.employee,
    anEmployee({ id: ASHA.employee, name: "Asha Tester", role: "care", email: ASHA.email }),
  );
  hr.expenseUsers.set(ASHA.employee, ASHA.employee);
  hr.bases.set(ASHA.employee, base);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO staff (email, active, added_by, added_at) VALUES (?1, 1, 'test', ?2)").bind(
      ASHA.email,
      at,
    ),
    env.DB.prepare(
      `INSERT INTO staff_roles (email, role, geography, place, given_by, given_at)
       VALUES (?1, 'care_agent', 'national', NULL, 'test', ?2)`,
    ).bind(ASHA.email, at),
  ]);
  await listStaff("finance@maneman.test", ["finance:manage:national"]);
  await enforce();
  const access = { verify: () => Promise.resolve({ ok: true as const, identity: person("finance@maneman.test") }) };
  const expense = {
    approvedUnpaid: (by: string) => Promise.resolve(reports.filter((each) => (each.approvedDate ?? "") <= by)),
    markReimbursed: () => Promise.resolve(),
  };
  finance = appFor("local", fakeDependencies({ access, hr, expense }), {}, "ops");
});

interface Agreed {
  readonly people: number;
  readonly total: number;
  readonly unread: number;
  readonly expenses_unread: boolean;
}

async function ask(month: Month): Promise<Agreed> {
  const answer = await request(finance, `/api/technician-pay/payroll?month=${month}`);
  expect(answer.status).toBe(200);
  const { people, total, unread, expenses_unread } = await answer.json<Agreed>();
  return { people, total, unread, expenses_unread };
}

/** The month's lines in payroll, in paise, by marker. */
const linesOf = (month: Month) =>
  new Map(
    [...hr.payLines.values()]
      .filter((line) => line.marker.endsWith(`:${month}`))
      .map((line) => [line.marker, Math.round(line.amount * 100)]),
  );
const sumOf = (all: Iterable<number>) => [...all].reduce((sum, each) => sum + each, 0);

/** Sends the month as agreed, and holds what it wrote against that; whether all of it went. */
async function send(month: Month, agreed: Agreed): Promise<boolean> {
  const before = linesOf(month);
  const answer = await request(finance, "/api/technician-pay/send-to-payroll", {
    method: "POST",
    headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
    body: JSON.stringify({ month, agreed }),
  });
  const after = linesOf(month);
  if (answer.status !== 200) {
    const { error } = await answer.json<{ error: { code: string } }>();
    const why = { pay_changed: "moved", pay_unread: "more unread", in_progress: "same month under way" } as const;
    expect(Object.keys(why)).toContain(error.code);
    reached[why[error.code as keyof typeof why]] += 1;
    // One met by its own month under way sees that send's lines come: nothing of it is its own to answer for.
    if (error.code !== "in_progress") expect(after, "a send refused writes nothing").toEqual(before);
    return false;
  }
  const said = await answer.json<{ refused_only: number; unread: number; expenses_unread: boolean }>();
  const changed = [...after].filter(([marker, paise]) => before.get(marker) !== paise);
  expect(sumOf(changed.map(([, paise]) => paise)), "never more than was agreed to").toBeLessThanOrEqual(agreed.total);
  const isWhole = said.refused_only === 0 && said.unread === 0 && !said.expenses_unread;
  if (isWhole) expect(sumOf(after.values()), "all that was agreed to").toBe(agreed.total);
  reached[isWhole ? "whole" : "in part"] += 1;
  return isWhole;
}

/** What each person is paid for expenses over both months never passes what they are owed for them. */
function expectNoReportTwice() {
  for (const { employee } of [...TECHNICIANS, ASHA]) {
    const paid = sumOf(MONTHS.map((month) => linesOf(month).get(`reimbursement:${employee}:${month}`) ?? 0));
    const owed = sumOf(reports.filter((report) => report.submitterId === employee).map((report) => report.paise));
    expect(paid, `${employee}'s expenses, each paid once`).toBeLessThanOrEqual(owed);
  }
}

it.each(Array.from({ length: SEEDS }, (_, seed) => seed + 1))(
  "pays what was agreed to, once, seed %i",
  async (seed) => {
    const next = numbers(seed);
    const oneOf = <T>(all: readonly T[]): T => {
      const one = all[Math.floor(next() * all.length)];
      if (one === undefined) throw new Error("nothing to choose from");
      return one;
    };

    async function closeVisit() {
      const [{ id }, month] = [oneOf(TECHNICIANS), oneOf(MONTHS)];
      const visit = crypto.randomUUID();
      const start = `${month}-${String(10 + Math.floor(next() * 10))}T05:00:00.000Z`;
      await aVisit({ id: visit, technician_id: id, window_start: start });
      await env.DB.prepare(
        "INSERT INTO visit_outcomes (id, appointment_id, outcome, updated_at) VALUES (?1, ?2, 'done', ?3)",
      )
        .bind(crypto.randomUUID(), visit, start)
        .run();
      visits.set(`${id}:${month}`, (visits.get(`${id}:${month}`) ?? 0) + 1);
    }
    function approveReport() {
      const { employee } = oneOf([...TECHNICIANS, ASHA]);
      const nth = String(reports.length + 1);
      reports.push({
        ...{ id: `r${nth}`, number: `ER-${nth}`, submitterId: employee, submitterName: employee, submitterEmail: null },
        // A power of two each, so no two sets of reports come to the same sum.
        ...{ paise: 100 * 2 ** reports.length, approvedDate: `${oneOf(MONTHS)}-05` },
      });
    }
    async function change() {
      const which = next();
      if (which < 0.4) await closeVisit();
      else if (which < 0.8) approveReport();
      else {
        base += 3_100;
        hr.bases.set(ASHA.employee, base);
      }
    }

    await closeVisit();
    approveReport();
    let isRunning = false;
    for (let step = 0; step < STEPS; step += 1) {
      if (next() < 0.5) await change();
      const month = oneOf(MONTHS);
      const agreed = await ask(month);
      if (next() < 0.1) await change();
      const failing = next();
      if (failing < 0.2)
        hr.failNext(oneOf(["employee", "slipSubmitted", "payLine", "employeeByEmail", "slipDrafted"]), down());
      else if (failing < 0.3) hr.failNext("sendPayLine", new HrRefused("validation", "Frappe would not take it"));
      // Something met on the way: in the check, as a line is written, or between two of them.
      if (next() < 0.7) {
        const at = oneOf<keyof HrProvider>(["employee", "slipSubmitted", "sendPayLine", "slipDrafted"]);
        const other = next() < 0.6 ? oneOf(MONTHS) : null;
        hr.during(at, async () => {
          // One left over from a send that never came to it is done with.
          if (!isRunning) return;
          isRunning = false;
          reached[other === null ? "met by a change" : "met by another month"] += 1;
          if (other === null) await change();
          else await send(other, await ask(other));
        });
      }
      isRunning = true;
      await send(month, agreed);
      isRunning = false;
      expectNoReportTwice();
    }

    // Quiet now: what is left to fail fails, and each month is sent until all of it goes.
    for (const month of [...MONTHS, ...MONTHS]) {
      let isWhole = false;
      for (let tries = 0; tries < 12 && !isWhole; tries += 1) isWhole = await send(month, await ask(month));
      expect(isWhole, `${month} goes whole in the end`).toBe(true);
    }
    const owed = (month: Month) => TECHNICIANS.map(({ id }) => (visits.get(`${id}:${month}`) ?? 0) * VISIT_PAISE);
    const kept = (month: Month, kind: string) =>
      sumOf([...linesOf(month)].filter(([marker]) => marker.startsWith(kind)).map(([, paise]) => paise));
    for (const month of MONTHS) expect(kept(month, "visit-pay:"), `${month}'s visits`).toBe(sumOf(owed(month)));
    expect(kept("2027-01", "holiday-pay:")).toBe(Math.round((base * 100) / 31));
    const expenses = MONTHS.map((month) => kept(month, "reimbursement:"));
    expect(sumOf(expenses), "every report paid, once").toBe(sumOf(reports.map((report) => report.paise)));
    reached["an expense in each month"] += Number(expenses.every((paise) => paise > 0));
  },
);

const down = () => new HrRefused("unavailable", "Frappe answered 502");

afterAll(() => {
  expect(Object.entries(reached).filter(([, times]) => times === 0)).toEqual([]);
});

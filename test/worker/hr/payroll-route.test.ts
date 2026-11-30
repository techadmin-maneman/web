// Sending a month's visit and holiday pay to Frappe HR's payroll from the Technician pay page
// (src/routes/ops/technician-payroll.ts): Finance with a national grant sends it, and the month's statement then says
// when it went and what was held back. NOW is Monday 21 September 2026. Every name here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { appFor, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { enforce, listStaff, person } from "../ops/staff-fixtures.ts";
import { anEmployee, fakeHr, type FakeHr } from "./fake-hr.ts";
import { aTechnician, aVisit } from "../fixtures/index.ts";

const IMRAN = "44444444-4444-4444-8444-444444444441";
const GRADE = "55555555-5555-4555-8555-555555555551";

let hr: FakeHr;

const consoleAs = (email: string, withHr = true): App => {
  const access = { verify: () => Promise.resolve({ ok: true as const, identity: person(email) }) };
  return appFor("local", fakeDependencies({ access, hr: withHr ? hr : null }), {}, "ops");
};

const sendFor = (app: App, month: string) =>
  request(app, "/api/technician-pay/send-to-payroll", {
    method: "POST",
    headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
    body: JSON.stringify({ month }),
  });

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
  const visit = crypto.randomUUID();
  await aVisit({ id: visit, technician_id: IMRAN, window_start: "2026-08-10T05:00:00.000Z" });
  await env.DB.prepare(
    "INSERT INTO visit_outcomes (id, appointment_id, outcome, updated_at) VALUES (?1, ?2, 'done', ?3)",
  )
    .bind(crypto.randomUUID(), visit, at)
    .run();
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
});

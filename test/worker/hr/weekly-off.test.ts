// Each person's weekly off reaches Frappe HR (src/domain/hr/weekly-off.ts; docs/hr/frappe-hr-design.md, "Holidays"):
// a technician's day without hours on their week, or a Care member's day off, picks the field holiday list of that
// day, so a day off is never counted as leave. NOW is Monday 21 September 2026, 12 noon in India.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { assignAllWeeklyOffs, assignWeeklyOff, fieldListName } from "../../../src/domain/hr/weekly-off.ts";
import { WORKING_HOURS } from "../../../src/policy/start-times.ts";
import { HrRefused } from "../../../src/providers/hr/index.ts";
import { markDatabase, NOW } from "../helpers.ts";
import { anEmployee, fakeHr, type FakeHr } from "./fake-hr.ts";
import { aTechnician } from "../fixtures/index.ts";

const IMRAN = "44444444-4444-4444-8444-444444444441";
const SAMEER = "44444444-4444-4444-8444-444444444442";
const CARE = "asha@maneman.test";

let hr: FakeHr;
const context = () => ({
  db: env.DB,
  hr,
  environment: "staging" as const,
  now: NOW,
  hours: WORKING_HOURS,
  halfDayMinutes: 240,
});

const week = (technicianId: string, weekdays: readonly number[]) =>
  weekdays.map((weekday) =>
    env.DB.prepare(
      "INSERT INTO technician_hours (technician_id, weekday, starts, ends, set_by, set_at) VALUES (?1, ?2, '09:00', '18:00', 'ops', ?3)",
    ).bind(technicianId, weekday, NOW.toISOString()),
  );

const assigned = () => hr.calls.filter((c) => c.method === "assignHolidayList").map((c) => c.args);

beforeEach(async () => {
  await markDatabase();
  hr = fakeHr();
  hr.employees.set("HR-EMP-00002", anEmployee({ technicianId: IMRAN }));
  hr.employees.set("HR-EMP-00009", anEmployee({ id: "HR-EMP-00009", name: "Sameer Bhatt", technicianId: SAMEER }));
  hr.employees.set("HR-EMP-00007", anEmployee({ id: "HR-EMP-00007", role: "care", email: CARE }));
  const at = NOW.toISOString();
  await aTechnician({
    id: IMRAN,
    name: "Imran Qureshi",
    initials: "IQ",
    zone: "Gurgaon",
    mobile_e164: "+919810000009",
    hr_employee: "HR-EMP-00002",
  });
  await aTechnician({
    id: SAMEER,
    name: "Sameer Bhatt",
    initials: "SB",
    zone: "Gurgaon",
    mobile_e164: "+919810000008",
    hr_employee: "HR-EMP-00009",
  });
  await env.DB.batch([
    ...week(IMRAN, [0, 1, 3, 4, 5, 6]),
    ...week(SAMEER, [0, 1, 2, 3, 4, 5, 6]),
    env.DB.prepare("INSERT INTO staff (email, active, added_by, added_at) VALUES (?1, 1, 'test', ?2)").bind(CARE, at),
    env.DB.prepare(
      `INSERT INTO staff_grants (email, department, level, geography, place, granted_by, granted_at)
       VALUES (?1, 'customer_care', 'act', 'national', NULL, 'test', ?2)`,
    ).bind(CARE, at),
    env.DB.prepare("INSERT INTO care_weekly_off (email, weekday, set_by, set_at) VALUES (?1, 0, 'ops', ?2)").bind(
      CARE,
      at,
    ),
  ]);
});

describe("a weekly off", () => {
  it("names its field list by the day", () => {
    expect(fieldListName(2)).toBe("Field: off Tuesday");
  });

  it("of a technician off on Tuesdays gives them Tuesday's list, from the day it changed", async () => {
    expect(await assignWeeklyOff(context(), "technician", IMRAN, "2026-12-14")).toBe("assigned");
    expect(assigned()).toEqual([["HR-EMP-00002", "Field: off Tuesday", "2026-12-14"]]);
  });

  it("from before the lists begin is given from their first day", async () => {
    await assignWeeklyOff(context(), "technician", IMRAN, "2026-09-21");
    expect(assigned()).toEqual([["HR-EMP-00002", "Field: off Tuesday", "2026-12-01"]]);
  });

  it("missing from a week worked every day is one task for ops, and no list", async () => {
    expect(await assignWeeklyOff(context(), "technician", SAMEER, "2026-12-14")).toBe("no_day_off");
    expect(await assignWeeklyOff(context(), "technician", SAMEER, "2026-12-15")).toBe("no_day_off");
    expect(assigned()).toEqual([]);
    const tasks = await env.DB.prepare("SELECT what FROM staff_tasks WHERE done_at IS NULL").all<{ what: string }>();
    expect(tasks.results.map((t) => t.what)).toEqual([
      "Sameer Bhatt has no weekly day off. Give them one on their week.",
    ]);
  });

  it("of a Care member follows their day off on the Care team", async () => {
    expect(await assignWeeklyOff(context(), "care", CARE, "2026-12-14")).toBe("assigned");
    expect(assigned()).toEqual([["HR-EMP-00007", "Field: off Sunday", "2026-12-14"]]);
  });

  it("of someone Frappe does not know is not sent", async () => {
    await env.DB.prepare("UPDATE technicians SET hr_employee = NULL WHERE id = ?1").bind(IMRAN).run();
    expect(await assignWeeklyOff(context(), "technician", IMRAN, "2026-12-14")).toBe("not_linked");
  });
});

describe("the nightly pass", () => {
  it("gives every linked technician and Care member the list of their weekly off", async () => {
    expect(await assignAllWeeklyOffs(context(), "2026-12-14")).toBe(0);
    expect(assigned()).toEqual([
      ["HR-EMP-00002", "Field: off Tuesday", "2026-12-14"],
      ["HR-EMP-00007", "Field: off Sunday", "2026-12-14"],
    ]);
  });

  it("goes on past someone Frappe refuses, so everyone after them still has their list", async () => {
    hr.failNext("assignHolidayList", new HrRefused("validation", "Frappe has no employee HR-EMP-00002"));
    expect(await assignAllWeeklyOffs(context(), "2026-12-14")).toBe(1);
    expect(assigned().at(-1)).toEqual(["HR-EMP-00007", "Field: off Sunday", "2026-12-14"]);
  });
});

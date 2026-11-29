// Leave recorded in the console reaches Frappe HR (src/domain/hr/leave-push.ts; docs/hr/frappe-hr-design.md, "Leave"):
// as an approved application of its type, half a day for part of a day of 4 hours or more, the days past a balance
// as unpaid leave, and taken back when the console takes it back. NOW is Monday 21 September 2026, 12 noon in India.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { addLeave } from "../../../src/domain/care/cover.ts";
import { cancelLeave, recordLeave } from "../../../src/domain/dispatch/leave.ts";
import { applyEmployee } from "../../../src/domain/hr/employees.ts";
import { halfDayOf, pushLeave, pushPending } from "../../../src/domain/hr/leave-push.ts";
import { WORKING_HOURS } from "../../../src/policy/start-times.ts";
import { HrRefused } from "../../../src/providers/hr/index.ts";
import { markDatabase, NOW } from "../helpers.ts";
import { anEmployee, fakeHr, type FakeHr } from "./fake-hr.ts";

const IMRAN = "44444444-4444-4444-8444-444444444441";
const UNLINKED = "44444444-4444-4444-8444-444444444443";
const HOUR_MS = 60 * 60 * 1000;

let hr: FakeHr;
const context = (now = NOW) => ({ db: env.DB, hr, environment: "staging" as const, now, hours: WORKING_HOURS });

const audit = {
  surface: "ops",
  actor: { kind: "staff", id: "ops@example.com" },
  action: "technician.leave",
  requestId: null,
} as const;

async function leave(
  input: { from: string; to: string; fromTime?: string; toTime?: string; type?: "casual" | "sick" | "unpaid" },
  technicianId = IMRAN,
): Promise<string> {
  const recorded = await recordLeave({
    db: env.DB,
    leave: {
      technicianId,
      from: input.from,
      to: input.to,
      fromTime: input.fromTime ?? null,
      toTime: input.toTime ?? null,
      note: "A personal note",
      actor: "ops@example.com",
      leaveType: input.type ?? "casual",
    },
    today: "2026-09-21",
    now: NOW,
    audit,
  });
  if (recorded.kind !== "recorded") throw new Error(recorded.kind);
  return recorded.id;
}

const submitted = () => [...hr.applications.values()].map((a) => a.submitted);
const row = (id: string) =>
  env.DB.prepare("SELECT hr_synced_at, hr_error FROM technician_leave WHERE id = ?1").bind(id).first<{
    hr_synced_at: string | null;
    hr_error: string | null;
  }>();
const links = (id: string) =>
  env.DB.prepare("SELECT application, part, from_frappe FROM hr_leave_links WHERE leave_id = ?1 ORDER BY part")
    .bind(id)
    .all()
    .then((r) => r.results);

beforeEach(async () => {
  await markDatabase();
  hr = fakeHr();
  hr.employees.set("HR-EMP-00002", anEmployee({ technicianId: IMRAN }));
  await env.DB.prepare(
    `INSERT INTO technicians (id, fsm_id, name, initials, active, zone, city, mobile_e164, updated_at, hr_employee)
     VALUES (?1, ?1, 'Imran Qureshi', 'IQ', 1, 'Gurgaon', 'Gurgaon', '+919810000009', ?3, 'HR-EMP-00002'),
            (?2, ?2, 'Sameer Bhatt', 'SB', 1, 'Gurgaon', 'Gurgaon', '+919810000008', ?3, NULL)`,
  )
    .bind(IMRAN, UNLINKED, NOW.toISOString())
    .run();
});

describe("a leave the console records", () => {
  it("reaches Frappe as one application of its type, and is marked sent", async () => {
    const id = await leave({ from: "2026-09-24", to: "2026-09-25", type: "sick" });
    expect(await pushLeave(context(), "technician", id)).toBe("sent");
    expect(submitted()).toEqual([
      { employeeId: "HR-EMP-00002", type: "sick", from: "2026-09-24", to: "2026-09-25", halfDayOn: null },
    ]);
    expect(await links(id)).toEqual([{ application: "HR-LAP-2026-00001", part: "typed", from_frappe: 0 }]);
    expect(await row(id)).toMatchObject({ hr_synced_at: NOW.toISOString(), hr_error: null });
  });

  it("is sent once: a second push submits nothing", async () => {
    const id = await leave({ from: "2026-09-24", to: "2026-09-24" });
    await pushLeave(context(), "technician", id);
    expect(await pushLeave(context(), "technician", id)).toBe("sent");
    expect(submitted()).toHaveLength(1);
  });

  it("is linked to the application Frappe already holds for the same days, not sent again", async () => {
    await hr.submitLeave({
      employeeId: "HR-EMP-00002",
      type: "casual",
      from: "2026-09-24",
      to: "2026-09-24",
      halfDayOn: null,
    });
    const id = await leave({ from: "2026-09-24", to: "2026-09-24" });
    expect(await pushLeave(context(), "technician", id)).toBe("sent");
    expect(submitted()).toHaveLength(1);
    expect(await links(id)).toEqual([{ application: "HR-LAP-2026-00001", part: "typed", from_frappe: 1 }]);
  });

  it("past what is left of its kind, sends the rest as unpaid leave, counting days as Frappe does", async () => {
    hr.left.set("HR-EMP-00002", 3);
    hr.daysOff.add("2026-09-27");
    const id = await leave({ from: "2026-09-24", to: "2026-09-29" });
    expect(await pushLeave(context(), "technician", id)).toBe("sent");
    expect(submitted()).toEqual([
      { employeeId: "HR-EMP-00002", type: "casual", from: "2026-09-24", to: "2026-09-26", halfDayOn: null },
      { employeeId: "HR-EMP-00002", type: "unpaid", from: "2026-09-27", to: "2026-09-29", halfDayOn: null },
    ]);
    expect((await links(id)).map((l) => l.part)).toEqual(["typed", "unpaid"]);
  });

  it("falling wholly on days off sends nothing", async () => {
    hr.daysOff.add("2026-09-27");
    const id = await leave({ from: "2026-09-27", to: "2026-09-27" });
    expect(await pushLeave(context(), "technician", id)).toBe("not_sent");
    expect(submitted()).toEqual([]);
    expect((await row(id))?.hr_synced_at).not.toBeNull();
  });

  it("taken back in the console cancels every application it is in Frappe", async () => {
    hr.left.set("HR-EMP-00002", 1);
    const id = await leave({ from: "2026-09-24", to: "2026-09-25" });
    await pushLeave(context(), "technician", id);
    await cancelLeave(env.DB, { technicianId: IMRAN, leaveId: id, actor: "ops@example.com", audit }, NOW);
    expect(await pushLeave(context(), "technician", id)).toBe("sent");
    expect([...hr.applications.values()].map((a) => a.cancelled)).toEqual([true, true]);
  });

  it("of a technician Frappe does not know is not sent, and is not left waiting", async () => {
    const id = await leave({ from: "2026-09-24", to: "2026-09-24" }, UNLINKED);
    expect(await pushLeave(context(), "technician", id)).toBe("not_sent");
    expect(submitted()).toEqual([]);
  });

  it("of a real employee on staging is passed over by the guard, not retried", async () => {
    hr.failNext("leaveOn", new HrRefused("not_test", "HR-EMP-00002 is not a Test employee"));
    const id = await leave({ from: "2026-09-24", to: "2026-09-24" });
    expect(await pushLeave(context(), "technician", id)).toBe("not_sent");
    expect(await row(id)).toMatchObject({ hr_error: null });
    expect((await row(id))?.hr_synced_at).not.toBeNull();
  });
});

describe("leave from before a technician was linked", () => {
  it("is sent once Frappe's employee is linked to them", async () => {
    const id = await leave({ from: "2026-09-24", to: "2026-09-24" }, UNLINKED);
    expect(await pushLeave(context(), "technician", id)).toBe("not_sent");
    const sameer = anEmployee({ id: "HR-EMP-00005", name: "Sameer Bhatt", mobile: "9810000008" });
    hr.employees.set("HR-EMP-00005", sameer);
    expect(await applyEmployee(context(), sameer)).toBe("linked");
    expect(await pushPending(context())).toBe(1);
    expect(submitted()).toEqual([
      { employeeId: "HR-EMP-00005", type: "casual", from: "2026-09-24", to: "2026-09-24", halfDayOn: null },
    ]);
  });
});

describe("a Care member's leave", () => {
  it("reaches Frappe for the employee with their company e-mail, and is cancelled once deleted", async () => {
    hr.employees.set("HR-EMP-00007", anEmployee({ id: "HR-EMP-00007", role: "care", email: "neha@example.com" }));
    const change = { actor: { kind: "staff", id: "ops@example.com" }, now: NOW, requestId: "req-1" } as const;
    const id = await addLeave(env.DB, { ...change, email: "neha@example.com", from: "2026-09-24", to: "2026-09-25" });
    expect(await pushPending(context())).toBe(1);
    expect(submitted()).toEqual([
      { employeeId: "HR-EMP-00007", type: "casual", from: "2026-09-24", to: "2026-09-25", halfDayOn: null },
    ]);
    await env.DB.prepare("DELETE FROM care_leave WHERE id = ?1").bind(id).run();
    expect(await pushPending(context())).toBe(1);
    expect([...hr.applications.values()].map((a) => a.cancelled)).toEqual([true]);
    expect(await links(id)).toEqual([]);
  });
});

describe("part of a day", () => {
  const day = { starts: "09:00", ends: "18:00" };

  it("is half a day from 4 hours of the working day, and nothing for less", () => {
    expect(halfDayOf({ from_time: "14:00", to_time: "18:00" }, day)).toBe("half");
    expect(halfDayOf({ from_time: "14:15", to_time: "18:00" }, day)).toBe("none");
    expect(halfDayOf({ from_time: "16:00", to_time: "21:00" }, day)).toBe("none");
    expect(halfDayOf({ from_time: null, to_time: null }, day)).toBe("whole");
  });

  it("goes as half a day on its date, or not at all", async () => {
    const half = await leave({ from: "2026-09-24", to: "2026-09-24", fromTime: "09:00", toTime: "13:00" });
    const short = await leave({ from: "2026-09-25", to: "2026-09-25", fromTime: "09:00", toTime: "11:00" });
    expect(await pushLeave(context(), "technician", half)).toBe("sent");
    expect(await pushLeave(context(), "technician", short)).toBe("not_sent");
    expect(submitted()).toEqual([
      { employeeId: "HR-EMP-00002", type: "casual", from: "2026-09-24", to: "2026-09-24", halfDayOn: "2026-09-24" },
    ]);
  });
});

describe("the five-minute pass", () => {
  it("sends what waits, and one refused does not stop the rest", async () => {
    const refused = await leave({ from: "2026-09-24", to: "2026-09-24" });
    const fine = await leave({ from: "2026-10-01", to: "2026-10-01" });
    hr.failNext("submitLeave", new HrRefused("validation", "Leave Approver is mandatory"));
    expect(await pushPending(context())).toBe(1);
    expect(await row(refused)).toMatchObject({ hr_synced_at: null, hr_error: "Leave Approver is mandatory" });
    expect((await row(fine))?.hr_synced_at).not.toBeNull();
  });

  it("puts one task to ops for leave that has not reached Frappe in a day, and not two", async () => {
    const id = await leave({ from: "2026-09-24", to: "2026-09-24" });
    for (let i = 0; i < 4; i += 1) hr.failNext("submitLeave", new HrRefused("unavailable", "Frappe answered 502"));
    const later = new Date(NOW.getTime() + 25 * HOUR_MS);
    await pushPending(context(later), { errored: true });
    await pushPending(context(later), { errored: true });
    const tasks = await env.DB.prepare("SELECT what FROM staff_tasks WHERE done_at IS NULL").all<{ what: string }>();
    expect(tasks.results.map((t) => t.what)).toEqual([
      "Imran Qureshi's leave on 24 Sep hasn't reached Frappe: Frappe answered 502",
    ]);
    expect((await row(id))?.hr_synced_at).toBeNull();
  });
});

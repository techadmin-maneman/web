// Leave recorded in the console reaches Frappe HR (src/domain/hr/leave-push.ts; docs/hr/frappe-hr-design.md, "Leave"):
// as an approved application of its type, half a day for part of a day of 4 hours or more, the days past a balance
// as unpaid leave, only the days no other leave covers, and taken back when the console takes it back. NOW is Monday
// 21 September 2026, 12 noon in India.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { addLeave, deleteLeave } from "../../../src/domain/care/cover.ts";
import { cancelLeave, recordLeave } from "../../../src/domain/dispatch/leave.ts";
import { deleteTechnician } from "../../../src/domain/dispatch/technician-roster.ts";
import { applyEmployee } from "../../../src/domain/hr/employees.ts";
import { applyFrappeLeave } from "../../../src/domain/hr/leave-pull.ts";
import { halfDayOf, pushLeave, pushPending } from "../../../src/domain/hr/leave-push.ts";
import { WORKING_HOURS } from "../../../src/policy/start-times.ts";
import { HrRefused } from "../../../src/providers/hr/index.ts";
import { markDatabase, NOW } from "../basics.ts";
import { anEmployee, fakeHr, type FakeHr } from "./fake-hr.ts";
import { aTechnician } from "../fixtures/index.ts";

const IMRAN = "44444444-4444-4444-8444-444444444441";
const UNLINKED = "44444444-4444-4444-8444-444444444443";
const HOUR_MS = 60 * 60 * 1000;

let hr: FakeHr;
const context = (now = NOW) => ({
  db: env.DB,
  hr,
  environment: "staging" as const,
  now,
  hours: WORKING_HOURS,
  halfDayMinutes: 240,
});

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

const takeBack = (id: string, at = NOW) =>
  cancelLeave(env.DB, { technicianId: IMRAN, leaveId: id, actor: "ops@example.com", audit }, at);

/** A moment after NOW: something done in the console while a push runs. */
const MEANWHILE = new Date(NOW.getTime() + 1000);

const submitted = () => [...hr.applications.values()].map((a) => a.submitted);
/** What Frappe holds as approved leave: type, first and last day. */
const standing = () =>
  [...hr.applications.values()]
    .filter((a) => !a.cancelled)
    .map((a) => `${a.type ?? "?"} ${a.from}..${a.to}`)
    .sort();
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
const openTasks = async () =>
  (await env.DB.prepare("SELECT what FROM staff_tasks WHERE done_at IS NULL").all<{ what: string }>()).results.map(
    (t) => t.what,
  );

beforeEach(async () => {
  await markDatabase();
  hr = fakeHr();
  hr.employees.set("HR-EMP-00002", anEmployee({ technicianId: IMRAN }));
  await aTechnician({
    id: IMRAN,
    name: "Imran Qureshi",
    initials: "IQ",
    zone: "Gurgaon",
    mobile_e164: "+919810000009",
    hr_employee: "HR-EMP-00002",
  });
  await aTechnician({
    id: UNLINKED,
    name: "Sameer Bhatt",
    initials: "SB",
    zone: "Gurgaon",
    mobile_e164: "+919810000008",
  });
});

describe("a leave the console records", () => {
  it("reaches Frappe as one application of its type, marked with the leave, and is marked sent", async () => {
    const id = await leave({ from: "2026-09-24", to: "2026-09-25", type: "sick" });
    expect(await pushLeave(context(), "technician", id)).toBe("sent");
    expect(submitted()).toEqual([
      { employeeId: "HR-EMP-00002", type: "sick", from: "2026-09-24", to: "2026-09-25", halfDayOn: null },
    ]);
    expect([...hr.applications.values()].map((a) => a.marker)).toEqual([`technician:${id}:2026-09-24`]);
    expect(await links(id)).toEqual([{ application: "HR-LAP-2026-00001", part: "typed", from_frappe: 0 }]);
    expect(await row(id)).toMatchObject({ hr_synced_at: NOW.toISOString(), hr_error: null });
  });

  it("is sent once: a second push submits nothing", async () => {
    const id = await leave({ from: "2026-09-24", to: "2026-09-24" });
    await pushLeave(context(), "technician", id);
    expect(await pushLeave(context(), "technician", id)).toBe("sent");
    expect(submitted()).toHaveLength(1);
  });

  it("is linked to the application HR entered in Frappe for the same days, not sent again", async () => {
    const entered = hr.enter({
      employeeId: "HR-EMP-00002",
      type: "casual",
      from: "2026-09-24",
      to: "2026-09-24",
      halfDayOn: null,
    });
    const id = await leave({ from: "2026-09-24", to: "2026-09-24" });
    expect(await pushLeave(context(), "technician", id)).toBe("sent");
    expect(submitted()).toHaveLength(1);
    expect(await links(id)).toEqual([{ application: entered, part: "typed", from_frappe: 1 }]);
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
    await takeBack(id);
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

describe("a leave's allocation", () => {
  it("not yet made in Frappe keeps the leave waiting, rather than sending it unpaid", async () => {
    hr.allocations.set("HR-EMP-00002:casual", [{ from: "2026-01-01", to: "2026-09-30" }]);
    const id = await leave({ from: "2026-10-05", to: "2026-10-06" });
    expect(await pushLeave(context(), "technician", id)).toBe("error");
    expect(submitted()).toEqual([]);
    expect(await row(id)).toEqual({
      hr_synced_at: null,
      hr_error: "no casual leave is allocated in Frappe for 5 Oct",
    });
  });

  it("ending within the leave splits it at that day, each part counted against its own allocation", async () => {
    hr.left.set("HR-EMP-00002", 1);
    hr.allocations.set("HR-EMP-00002:casual", [
      { from: "2026-01-01", to: "2026-09-30" },
      { from: "2026-10-01", to: "2026-12-31" },
    ]);
    const id = await leave({ from: "2026-09-29", to: "2026-10-02" });
    expect(await pushLeave(context(), "technician", id)).toBe("sent");
    expect(standing()).toEqual([
      "casual 2026-09-29..2026-09-29",
      "casual 2026-10-01..2026-10-01",
      "unpaid 2026-09-30..2026-09-30",
      "unpaid 2026-10-02..2026-10-02",
    ]);
  });
});

describe("a try that stopped part way", () => {
  it("is finished by the next, which sends only what is missing", async () => {
    hr.left.set("HR-EMP-00002", 1);
    hr.failNext("submitLeave", null);
    hr.failNext("submitLeave", new HrRefused("unavailable", "Frappe answered 504"));
    const id = await leave({ from: "2026-09-24", to: "2026-09-25" });
    expect(await pushLeave(context(), "technician", id)).toBe("error");
    expect(standing()).toEqual(["casual 2026-09-24..2026-09-24"]);
    expect(await pushLeave(context(), "technician", id)).toBe("sent");
    expect(standing()).toEqual(["casual 2026-09-24..2026-09-24", "unpaid 2026-09-25..2026-09-25"]);
    expect((await links(id)).map((l) => l.part)).toEqual(["typed", "unpaid"]);
  });
});

describe("leave beside other leave", () => {
  it("sends only the days no other leave in Frappe covers", async () => {
    const first = await leave({ from: "2026-09-24", to: "2026-09-26" });
    await pushLeave(context(), "technician", first);
    const longer = await leave({ from: "2026-09-24", to: "2026-09-27" });
    expect(await pushLeave(context(), "technician", longer)).toBe("sent");
    expect(standing()).toEqual(["casual 2026-09-24..2026-09-26", "casual 2026-09-27..2026-09-27"]);
  });

  it("goes again once the leave that covered its days is taken back, and sends them", async () => {
    const first = await leave({ from: "2026-09-24", to: "2026-09-26" });
    await pushLeave(context(), "technician", first);
    const same = await leave({ from: "2026-09-24", to: "2026-09-26" });
    expect(await pushLeave(context(), "technician", same)).toBe("sent");
    expect(standing()).toEqual(["casual 2026-09-24..2026-09-26"]);
    await takeBack(first);
    await pushPending(context());
    expect(standing()).toEqual([]);
    await pushPending(context());
    expect(standing()).toEqual(["casual 2026-09-24..2026-09-26"]);
    expect((await links(same)).length).toBe(1);
    expect([...hr.applications.values()].filter((a) => !a.cancelled).map((a) => a.marker)).toEqual([
      `technician:${same}:2026-09-24`,
    ]);
  });
});

describe("a change in the console while a push runs", () => {
  it("taking the leave back, is sent by the next pass rather than lost", async () => {
    const id = await leave({ from: "2026-09-24", to: "2026-09-24" });
    hr.during("submitLeave", async () => {
      await takeBack(id, MEANWHILE);
      await pushLeave(context(MEANWHILE), "technician", id);
    });
    await pushLeave(context(), "technician", id);
    expect((await row(id))?.hr_synced_at).toBeNull();
    await pushPending(context(MEANWHILE));
    expect(standing()).toEqual([]);
  });

  it("taking back the leave that covered its days, sends them on the next pass", async () => {
    const first = await leave({ from: "2026-09-24", to: "2026-09-26" });
    await pushLeave(context(), "technician", first);
    const longer = await leave({ from: "2026-09-24", to: "2026-09-27" });
    hr.during("submitLeave", async () => {
      await takeBack(first, MEANWHILE);
      await pushLeave(context(MEANWHILE), "technician", first);
    });
    await pushLeave(context(), "technician", longer);
    expect(standing()).toEqual(["casual 2026-09-27..2026-09-27"]);
    await pushPending(context(MEANWHILE));
    expect(standing()).toEqual(["casual 2026-09-24..2026-09-26", "casual 2026-09-27..2026-09-27"]);
    expect((await links(longer)).length).toBe(2);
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
  const change = { actor: { kind: "staff", id: "ops@example.com" }, now: NOW, requestId: "req-1" } as const;
  const careLeave = (from: string, to: string) => addLeave(env.DB, { ...change, email: "neha@example.com", from, to });
  const cancelErrors = () =>
    env.DB.prepare("SELECT cancel_error FROM hr_leave_links WHERE leave_kind = 'care'")
      .all<{ cancel_error: string | null }>()
      .then((r) => r.results.map((link) => link.cancel_error));

  beforeEach(() => {
    hr.employees.set("HR-EMP-00007", anEmployee({ id: "HR-EMP-00007", role: "care", email: "neha@example.com" }));
  });

  it("reaches Frappe for the employee with their company e-mail, and is cancelled once deleted", async () => {
    const id = await addLeave(env.DB, { ...change, email: "neha@example.com", from: "2026-09-24", to: "2026-09-25" });
    expect(await pushPending(context())).toBe(1);
    expect(submitted()).toEqual([
      { employeeId: "HR-EMP-00007", type: "casual", from: "2026-09-24", to: "2026-09-25", halfDayOn: null },
    ]);
    expect(await deleteLeave(env.DB, { ...change, id })).not.toBeNull();
    expect(await pushPending(context())).toBe(1);
    expect([...hr.applications.values()].map((a) => a.cancelled)).toEqual([true]);
    expect(await links(id)).toEqual([]);
  });

  it("deleted, sends again the member's leave its application covered, found by their e-mail", async () => {
    const first = await careLeave("2026-09-24", "2026-09-26");
    await pushPending(context());
    await careLeave("2026-09-24", "2026-09-27");
    await pushPending(context());
    expect(standing()).toEqual(["casual 2026-09-24..2026-09-26", "casual 2026-09-27..2026-09-27"]);
    await deleteLeave(env.DB, { ...change, now: MEANWHILE, id: first });
    await pushPending(context(MEANWHILE));
    await pushPending(context(MEANWHILE));
    expect(standing()).toEqual(["casual 2026-09-24..2026-09-26", "casual 2026-09-27..2026-09-27"]);
    expect([...hr.applications.values()].filter((a) => !a.cancelled).map((a) => a.id)).not.toContain(
      "HR-LAP-2026-00001",
    );
  });

  it("deleted, whose cancel Frappe refuses, keeps why, waits for the hour, and is a task after a day", async () => {
    const id = await careLeave("2026-09-24", "2026-09-24");
    await pushPending(context());
    await deleteLeave(env.DB, { ...change, id });
    const refusal = new HrRefused("validation", "Leave Application is linked with Salary Slip");
    hr.failNext("cancelLeave", refusal);
    await pushPending(context());
    expect(await cancelErrors()).toEqual(["Leave Application is linked with Salary Slip"]);
    await pushPending(context());
    expect(hr.calls.filter((c) => c.method === "cancelLeave")).toHaveLength(1);
    const later = new Date(NOW.getTime() + 25 * HOUR_MS);
    hr.failNext("cancelLeave", refusal);
    await pushPending(context(later), { errored: true });
    expect(await openTasks()).toEqual([
      "Frappe still holds leave application HR-LAP-2026-00001, deleted in the console: Leave Application is linked with Salary Slip",
    ]);
    await pushPending(context(later), { errored: true });
    expect(standing()).toEqual([]);
    expect(await openTasks()).toEqual([]);
    expect(await cancelErrors()).toEqual([]);
  });

  it("deleted, whose employee staging's guard refuses, is let go: not staging's to cancel", async () => {
    const id = await careLeave("2026-09-24", "2026-09-24");
    await pushPending(context());
    await deleteLeave(env.DB, { ...change, id });
    hr.failNext("cancelLeave", new HrRefused("not_test", "HR-EMP-00007 is not a Test employee"));
    await pushPending(context());
    expect(await links(id)).toEqual([]);
    expect(standing()).toEqual(["casual 2026-09-24..2026-09-24"]);
  });
});

describe("a technician deleted in the console", () => {
  it("has the leave the console sent cancelled in Frappe, HR's own left, and the pass moves on", async () => {
    const id = await leave({ from: "2026-09-24", to: "2026-09-24" }, UNLINKED);
    await env.DB.prepare("UPDATE technicians SET hr_employee = 'HR-EMP-00005' WHERE id = ?1").bind(UNLINKED).run();
    hr.employees.set("HR-EMP-00005", anEmployee({ id: "HR-EMP-00005", name: "Sameer Bhatt" }));
    await pushLeave(context(), "technician", id);
    const entered = hr.enter({
      employeeId: "HR-EMP-00005",
      type: "sick",
      from: "2026-10-05",
      to: "2026-10-05",
      halfDayOn: null,
    });
    const application = hr.applications.get(entered);
    if (application === undefined) throw new Error("not entered");
    expect(await applyFrappeLeave(context(), application)).toBe("recorded");
    const waiting = await leave({ from: "2026-10-01", to: "2026-10-01" }, UNLINKED);
    const deletion = { ...audit, action: "technician.delete", subject: { kind: "technician", id: UNLINKED } } as const;
    expect(await deleteTechnician(env.DB, UNLINKED, deletion, NOW)).toBe("deleted");
    expect(await pushPending(context())).toBe(1);
    expect(standing()).toEqual(["sick 2026-10-05..2026-10-05"]);
    expect(hr.calls.filter((c) => c.method === "cancelLeave").map((c) => c.args)).toEqual([["HR-LAP-2026-00001"]]);
    expect(await links(id)).toEqual([]);
    expect(await row(waiting)).toBeNull();
  });
});

describe("part of a day", () => {
  const day = { starts: "09:00", ends: "18:00" };

  it("is half a day from ops' share of the working day, and nothing for less", () => {
    expect(halfDayOf({ from_time: "14:00", to_time: "18:00" }, day, 240)).toBe("half");
    expect(halfDayOf({ from_time: "14:15", to_time: "18:00" }, day, 240)).toBe("none");
    expect(halfDayOf({ from_time: "14:15", to_time: "18:00" }, day, 180)).toBe("half");
    expect(halfDayOf({ from_time: "16:00", to_time: "21:00" }, day, 240)).toBe("none");
    expect(halfDayOf({ from_time: null, to_time: null }, day, 240)).toBe("whole");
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

  it("puts one task to ops for leave not in Frappe after a day, however Frappe's reason changes", async () => {
    const id = await leave({ from: "2026-09-24", to: "2026-09-24" });
    hr.failNext("submitLeave", new HrRefused("unavailable", "Frappe answered 502"));
    hr.failNext("submitLeave", new HrRefused("unavailable", "Frappe answered 503"));
    const later = new Date(NOW.getTime() + 25 * HOUR_MS);
    await pushPending(context(later), { errored: true });
    await pushPending(context(later), { errored: true });
    expect(await openTasks()).toEqual(["Imran Qureshi's leave on 24 Sep hasn't reached Frappe: Frappe answered 502"]);
    expect((await row(id))?.hr_synced_at).toBeNull();
  });

  it("closes that task once the leave reaches Frappe", async () => {
    await leave({ from: "2026-09-24", to: "2026-09-24" });
    hr.failNext("submitLeave", new HrRefused("unavailable", "Frappe answered 502"));
    const later = new Date(NOW.getTime() + 25 * HOUR_MS);
    await pushPending(context(later), { errored: true });
    expect(await openTasks()).toHaveLength(1);
    await pushPending(context(later), { errored: true });
    expect(await openTasks()).toEqual([]);
  });

  it("retries the least lately tried first, so leave waiting weeks does not hold back a passing refusal", async () => {
    hr.allocations.set("HR-EMP-00002:casual", [{ from: "2026-01-01", to: "2026-09-30" }]);
    for (let day = 1; day <= 20; day += 1) {
      const october = await leave({
        from: `2026-10-${String(day).padStart(2, "0")}`,
        to: `2026-10-${String(day).padStart(2, "0")}`,
      });
      await env.DB.prepare("UPDATE technician_leave SET hr_queued_at = ?2 WHERE id = ?1")
        .bind(october, new Date(NOW.getTime() - HOUR_MS).toISOString())
        .run();
    }
    await pushPending(context());
    const passing = await leave({ from: "2026-09-24", to: "2026-09-24" });
    hr.failNext("submitLeave", new HrRefused("unavailable", "Frappe answered 502"));
    await pushPending(context(new Date(NOW.getTime() + 60_000)));
    expect(await row(passing)).toMatchObject({ hr_error: "Frappe answered 502" });
    await pushPending(context(new Date(NOW.getTime() + HOUR_MS)), { errored: true });
    await pushPending(context(new Date(NOW.getTime() + 2 * HOUR_MS)), { errored: true });
    expect((await row(passing))?.hr_synced_at).not.toBeNull();
  });

  it("sends a taking back of leave past payroll's reach, which Frappe would otherwise keep", async () => {
    const id = await leave({ from: "2026-09-24", to: "2026-09-24" });
    await pushLeave(context(), "technician", id);
    await takeBack(id);
    await pushPending(context(new Date("2026-12-15T06:30:00.000Z")));
    expect(standing()).toEqual([]);
  });
});

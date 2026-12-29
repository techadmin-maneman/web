// Leave entered in Frappe HR keeps the console's days (src/domain/hr/leave-pull.ts, src/domain/hr/reconcile.ts;
// docs/hr/frappe-hr-design.md, "Leave"): recorded as ops would record it, linked so it is never recorded twice, taken
// back when Frappe cancels it, and caught up hourly from where the pass last read. NOW is Monday 21 September 2026.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { recordLeave } from "../../../src/domain/dispatch/leave.ts";
import { applyFrappeLeave } from "../../../src/domain/hr/leave-pull.ts";
import { reconcile } from "../../../src/domain/hr/reconcile.ts";
import { WORKING_HOURS } from "../../../src/policy/start-times.ts";
import type { HrLeave } from "../../../src/providers/hr/index.ts";
import { markDatabase, NOW } from "../basics.ts";
import { anEmployee, fakeHr, type FakeHr } from "./fake-hr.ts";
import { aTechnician } from "../fixtures/index.ts";

const IMRAN = "44444444-4444-4444-8444-444444444441";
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

/** An application as Frappe sends it, and holds it from then on. */
const application = (overrides: Partial<HrLeave> = {}): HrLeave => {
  const sent: HrLeave = {
    id: "HR-LAP-2026-00031",
    employeeId: "HR-EMP-00002",
    type: "sick",
    from: "2026-09-24",
    to: "2026-09-25",
    halfDayOn: null,
    cancelled: false,
    byIntegration: false,
    cancelledByUs: false,
    marker: null,
    modified: "2026-09-21 12:30:00.000000",
    ...overrides,
  };
  hr.applications.set(sent.id, { ...sent, submitted: { ...sent, type: "sick" } });
  return sent;
};

const technicianLeave = () =>
  env.DB.prepare(
    `SELECT from_date, to_date, from_time, to_time, leave_type, actor, cancelled_at IS NOT NULL AS cancelled,
       hr_synced_at IS NOT NULL AS synced, hr_queued_at FROM technician_leave WHERE technician_id = ?1`,
  )
    .bind(IMRAN)
    .all()
    .then((r) => r.results);

beforeEach(async () => {
  await markDatabase();
  hr = fakeHr();
  hr.employees.set("HR-EMP-00002", anEmployee({ technicianId: IMRAN }));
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
  await env.DB.batch([
    env.DB.prepare("INSERT INTO staff (email, active, added_by, added_at) VALUES (?1, 1, 'test', ?2)").bind(CARE, at),
    env.DB.prepare(
      `INSERT INTO staff_roles (email, role, geography, place, given_by, given_at)
       VALUES (?1, 'care_agent', 'national', NULL, 'test', ?2)`,
    ).bind(CARE, at),
  ]);
});

describe("leave entered in Frappe", () => {
  it("is recorded for the linked technician as ops would, waiting for nothing", async () => {
    expect(await applyFrappeLeave(context(), application())).toBe("recorded");
    expect(await technicianLeave()).toEqual([
      {
        from_date: "2026-09-24",
        to_date: "2026-09-25",
        from_time: null,
        to_time: null,
        leave_type: "sick",
        actor: "frappe",
        cancelled: 0,
        synced: 1,
        hr_queued_at: null,
      },
    ]);
    const links = await env.DB.prepare("SELECT leave_kind, from_frappe FROM hr_leave_links").all();
    expect(links.results).toEqual([{ leave_kind: "technician", from_frappe: 1 }]);
  });

  it("over half a day keeps the whole day, since Frappe does not say which half", async () => {
    await applyFrappeLeave(context(), application({ from: "2026-09-24", to: "2026-09-24", halfDayOn: "2026-09-24" }));
    expect(await technicianLeave()).toMatchObject([
      { from_date: "2026-09-24", to_date: "2026-09-24", from_time: null },
    ]);
  });

  it("is recorded once, however often it arrives", async () => {
    expect(await applyFrappeLeave(context(), application())).toBe("recorded");
    expect(await applyFrappeLeave(context(), application({ modified: "2026-09-21 12:45:00.000000" }))).toBe("ignored");
    expect(await technicianLeave()).toHaveLength(1);
  });

  it("cancelled in Frappe is taken back in the console, and not sent back to Frappe", async () => {
    await applyFrappeLeave(context(), application());
    expect(await applyFrappeLeave(context(), application({ cancelled: true }))).toBe("cancelled");
    expect(await technicianLeave()).toMatchObject([{ cancelled: 1, synced: 1 }]);
  });

  it("cancelled in Frappe sends again the console's other leave over those days, which it covered", async () => {
    await applyFrappeLeave(context(), application());
    const recorded = await recordLeave({
      db: env.DB,
      leave: {
        technicianId: IMRAN,
        from: "2026-09-25",
        to: "2026-09-26",
        fromTime: null,
        toTime: null,
        note: null,
        actor: "ops@example.com",
        leaveType: "casual",
      },
      today: "2026-09-21",
      now: NOW,
      audit: {
        surface: "ops",
        actor: { kind: "staff", id: "ops@example.com" },
        action: "technician.leave",
        requestId: null,
      },
    });
    if (recorded.kind !== "recorded") throw new Error(recorded.kind);
    await env.DB.prepare("UPDATE technician_leave SET hr_synced_at = ?2 WHERE id = ?1")
      .bind(recorded.id, NOW.toISOString())
      .run();
    expect(await applyFrappeLeave(context(), application({ cancelled: true }))).toBe("cancelled");
    const beside = await env.DB.prepare("SELECT hr_synced_at FROM technician_leave WHERE id = ?1")
      .bind(recorded.id)
      .first<{ hr_synced_at: string | null }>();
    expect(beside).toEqual({ hr_synced_at: null });
  });

  it("the console sent, or cancelled before the console saw it, is left alone", async () => {
    expect(await applyFrappeLeave(context(), application({ byIntegration: true }))).toBe("ignored");
    expect(await applyFrappeLeave(context(), application({ id: "HR-LAP-2026-00032", cancelled: true }))).toBe(
      "ignored",
    );
    expect(await technicianLeave()).toEqual([]);
  });

  it("of a kind the console does not name still keeps the technician away", async () => {
    expect(await applyFrappeLeave(context(), application({ type: null }))).toBe("recorded");
    expect(await technicianLeave()).toMatchObject([{ leave_type: null }]);
  });

  it("for a Care member is their leave on the Care team", async () => {
    expect(await applyFrappeLeave(context(), application({ employeeId: "HR-EMP-00007" }))).toBe("recorded");
    const care = await env.DB.prepare(
      "SELECT email, from_date, to_date, leave_type, hr_synced_at IS NOT NULL AS synced, hr_queued_at FROM care_leave",
    ).all();
    expect(care.results).toEqual([
      {
        email: CARE,
        from_date: "2026-09-24",
        to_date: "2026-09-25",
        leave_type: "sick",
        synced: 1,
        hr_queued_at: null,
      },
    ]);
  });
});

describe("the hourly pass", () => {
  it("applies what changed since it last read, then reads on from the latest change", async () => {
    application();
    expect(await reconcile(context())).toMatchObject({ employees: 2, leave: 1 });
    expect(await technicianLeave()).toHaveLength(1);
    const marks = await env.DB.prepare("SELECT kind, seen_until FROM hr_sync_marks ORDER BY kind").all();
    expect(marks.results).toEqual([
      { kind: "employees", seen_until: "2026-09-21 12:00:00.000000" },
      { kind: "leave", seen_until: "2026-09-21 12:30:00.000000" },
    ]);
    expect(await reconcile(context())).toMatchObject({ employees: 0, leave: 0 });
    expect(hr.calls.filter((c) => c.method === "leaveChangedSince").map((c) => c.args[0])).toEqual([
      "2026-08-01 00:00:00",
      "2026-09-21 12:30:00.000000",
    ]);
  });
});

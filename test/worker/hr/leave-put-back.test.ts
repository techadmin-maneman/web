// Leave taken back and put back by Undo, and Frappe HR (src/domain/hr/leave-push.ts, leave-pull.ts): whatever order the
// cancel, the Undo and Frappe's own news of the cancel come in, leave that stands in the console stands in Frappe once,
// and leave that does not stand there does not. NOW is Monday 21 September 2026; each act is a second after the last.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { addLeave, deleteLeave, restoreLeave as restoreCare } from "../../../src/domain/care/cover.ts";
import { cancelLeave, recordLeave, restoreLeave } from "../../../src/domain/dispatch/leave.ts";
import { applyFrappeLeave } from "../../../src/domain/hr/leave-pull.ts";
import { pushLeave, pushPending } from "../../../src/domain/hr/leave-push.ts";
import { WORKING_HOURS } from "../../../src/policy/start-times.ts";
import { HrRefused } from "../../../src/providers/hr/index.ts";
import { markDatabase, NOW } from "../basics.ts";
import { aTechnician } from "../fixtures/index.ts";
import { anEmployee, fakeHr, type FakeHr } from "./fake-hr.ts";

const IMRAN = "44444444-4444-4444-8444-444444444441";
const NEHA = "neha@example.com";
const FIRST = "HR-LAP-2026-00001";
const STAFF = { kind: "staff", id: "ops@example.com" } as const;
const DAYS = { from: "2026-09-24", to: "2026-09-25" };

let hr: FakeHr;
let seconds: number;
/** The next second: the queue tells one act from the one before by its time. */
const tick = () => {
  seconds += 1;
  return new Date(NOW.getTime() + seconds * 1000);
};
const context = () => ({
  db: env.DB,
  hr,
  environment: "staging" as const,
  now: tick(),
  hours: WORKING_HOURS,
  halfDayMinutes: 240,
});

interface Side {
  readonly kind: "technician" | "care";
  readonly record: (days?: { from: string; to: string }) => Promise<string>;
  readonly takeBack: (id: string) => Promise<unknown>;
  readonly putBack: (id: string) => Promise<string>;
}

const audit = { surface: "ops", actor: STAFF, action: "technician.leave", requestId: null } as const;

const TECHNICIAN: Side = {
  kind: "technician",
  record: async (days = DAYS) => {
    const recorded = await recordLeave({
      db: env.DB,
      leave: {
        technicianId: IMRAN,
        ...days,
        fromTime: null,
        toTime: null,
        note: null,
        actor: STAFF.id,
        leaveType: "casual",
      },
      today: "2026-09-21",
      now: tick(),
      audit,
    });
    if (recorded.kind !== "recorded") throw new Error(recorded.kind);
    return recorded.id;
  },
  takeBack: (id) => cancelLeave(env.DB, { technicianId: IMRAN, leaveId: id, actor: STAFF.id, audit }, tick()),
  putBack: (id) => restoreLeave(env.DB, { technicianId: IMRAN, leaveId: id, audit }, tick()),
};

const CARE: Side = {
  kind: "care",
  record: (days = DAYS) =>
    addLeave(env.DB, { actor: STAFF, now: tick(), requestId: "r", email: NEHA, ...days, leaveType: "casual" }),
  takeBack: (id) => deleteLeave(env.DB, { actor: STAFF, now: tick(), requestId: "r", id }),
  putBack: (id) =>
    restoreCare(env.DB, {
      actor: STAFF,
      now: tick(),
      requestId: "r",
      id,
      email: NEHA,
      ...DAYS,
      leave_type: "casual",
    }),
};

const push = (side: Side, id: string) => pushLeave(context(), side.kind, id);
const pass = () => pushPending(context());
/** What Frappe holds as approved leave: first and last day. */
const standing = () =>
  [...hr.applications.values()]
    .filter((each) => !each.cancelled)
    .map((each) => `${each.from}..${each.to}`)
    .sort();
/** Frappe's own news of an application, as its hook and the hourly pass bring it. */
const news = async (application: string) => {
  const held = hr.applications.get(application);
  if (held === undefined) throw new Error(`no application ${application}`);
  return applyFrappeLeave(context(), held);
};
/** The first application cancelled in Frappe, by the console or by a person there. */
const cancelledInFrappe = (byUs: boolean) => {
  const held = hr.applications.get(FIRST);
  if (held === undefined) throw new Error("no first application");
  hr.applications.set(FIRST, { ...held, cancelled: true, cancelledByUs: byUs });
};
const linked = async () =>
  (
    await env.DB.prepare("SELECT application FROM hr_leave_links ORDER BY application").all<{ application: string }>()
  ).results.map((row) => row.application);
const stands = async (side: Side, id: string) =>
  (await env.DB.prepare(
    side.kind === "care"
      ? "SELECT 1 FROM care_leave WHERE id = ?1"
      : "SELECT 1 FROM technician_leave WHERE id = ?1 AND cancelled_at IS NULL",
  )
    .bind(id)
    .first()) !== null;

beforeEach(async () => {
  await markDatabase();
  seconds = 0;
  hr = fakeHr();
  hr.employees.set("HR-EMP-00002", anEmployee({ technicianId: IMRAN }));
  hr.employees.set("HR-EMP-00007", anEmployee({ id: "HR-EMP-00007", role: "care", email: NEHA }));
  await aTechnician({
    id: IMRAN,
    name: "Imran Qureshi",
    initials: "IQ",
    zone: "Gurgaon",
    mobile_e164: "+919810000009",
    hr_employee: "HR-EMP-00002",
  });
});

describe.each([
  ["a technician's leave", TECHNICIAN],
  ["a Care member's leave", CARE],
] as const)("%s taken back and put back", (_, side) => {
  /** Recorded and in Frappe. */
  const sent = async () => {
    const id = await side.record();
    await push(side, id);
    expect(standing()).toEqual(["2026-09-24..2026-09-25"]);
    return id;
  };

  it("before Frappe was ever told goes there once", async () => {
    const id = await side.record();
    await side.takeBack(id);
    expect(await side.putBack(id)).toBe("restored");
    await pass();
    await pass();
    expect(standing()).toEqual(["2026-09-24..2026-09-25"]);
    expect(hr.applications.size).toBe(1);
  });

  it("before its cancel went keeps the application it has", async () => {
    const id = await sent();
    await side.takeBack(id);
    await side.putBack(id);
    await pass();
    expect(standing()).toEqual(["2026-09-24..2026-09-25"]);
    expect(await linked()).toEqual([FIRST]);
    expect(hr.calls.filter((call) => call.method === "cancelLeave")).toEqual([]);
    // Left waiting to be cancelled, it would be a task a day on, about leave that stands.
    const waiting = await env.DB.prepare("SELECT 1 FROM hr_leave_links WHERE cancel_queued_at IS NOT NULL").all();
    expect(waiting.results).toEqual([]);
  });

  it("once Frappe has cancelled it goes again as a new one", async () => {
    const id = await sent();
    await side.takeBack(id);
    await push(side, id);
    expect(standing()).toEqual([]);
    expect(await linked()).toEqual([]);
    await side.putBack(id);
    await pass();
    expect(standing()).toEqual(["2026-09-24..2026-09-25"]);
    expect(hr.applications.size).toBe(2);
  });

  it("while its cancel is on its way, and pushed before Frappe answers that, still stands there once", async () => {
    const id = await sent();
    await side.takeBack(id);
    hr.during("cancelLeave", async () => {
      await side.putBack(id);
      // The Undo's own push reads Frappe while the application still stands there.
      await push(side, id);
    });
    await push(side, id);
    await pass();
    expect(standing()).toEqual(["2026-09-24..2026-09-25"]);
    expect(await stands(side, id)).toBe(true);
    expect(await linked()).toEqual(["HR-LAP-2026-00002"]);
  });

  it("while its cancel's answer is lost, stands there once Frappe's own news of the cancel comes", async () => {
    const id = await sent();
    await side.takeBack(id);
    hr.during("cancelLeave", async () => {
      await side.putBack(id);
      cancelledInFrappe(true);
    });
    hr.failNext("cancelLeave", new HrRefused("unavailable", "no answer"));
    expect(await push(side, id)).toBe("error");
    // Its link is kept until the cancel is known, and the five-minute pass asks again, as no refusal is left on it.
    expect(await linked()).toEqual([FIRST]);
    expect(await news(FIRST)).toBe("ignored");
    expect(await stands(side, id)).toBe(true);
    await pass();
    expect(standing()).toEqual(["2026-09-24..2026-09-25"]);
    expect(await linked()).toEqual(["HR-LAP-2026-00002"]);
  });

  it("while its cancel's answer is lost is sent by the five-minute pass, news or none", async () => {
    const id = await sent();
    await side.takeBack(id);
    hr.during("cancelLeave", async () => {
      await side.putBack(id);
      cancelledInFrappe(true);
    });
    hr.failNext("cancelLeave", new HrRefused("unavailable", "no answer"));
    await push(side, id);
    await pass();
    expect(standing()).toEqual(["2026-09-24..2026-09-25"]);
  });

  it("and told to Frappe before a late cancel lands there goes again on Frappe's news of it", async () => {
    const id = await sent();
    await side.takeBack(id);
    await side.putBack(id);
    // Frappe still holds it, so it is marked sent; the cancel asked for before the Undo is carried out only then.
    await push(side, id);
    cancelledInFrappe(true);
    expect(await news(FIRST)).toBe("ignored");
    await pass();
    expect(await stands(side, id)).toBe(true);
    expect(standing()).toEqual(["2026-09-24..2026-09-25"]);
    expect(await linked()).toEqual(["HR-LAP-2026-00002"]);
  });

  it("and taken back once more before Frappe was heard leaves nothing standing there", async () => {
    const id = await sent();
    await side.takeBack(id);
    hr.during("cancelLeave", async () => {
      await side.putBack(id);
      await side.takeBack(id);
    });
    hr.failNext("cancelLeave", new HrRefused("unavailable", "no answer"));
    await push(side, id);
    expect(await stands(side, id)).toBe(false);
    await push(side, id);
    expect(standing()).toEqual([]);
    expect(await linked()).toEqual([]);
  });

  it("has Frappe's news of our cancel send again the other leave over those days", async () => {
    const id = await sent();
    const beside = await side.record({ from: "2026-09-25", to: "2026-09-26" });
    await push(side, beside);
    expect(standing()).toEqual(["2026-09-24..2026-09-25", "2026-09-26..2026-09-26"]);
    await side.takeBack(id);
    hr.failNext("cancelLeave", new HrRefused("unavailable", "no answer"));
    await push(side, id);
    cancelledInFrappe(true);
    await news(FIRST);
    await pass();
    expect(standing()).toEqual(["2026-09-25..2026-09-25", "2026-09-26..2026-09-26"]);
    expect(await stands(side, id)).toBe(false);
  });

  it("that HR entered, cancelled here, is not recorded again from a copy read before that", async () => {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO staff (email, active, added_by, added_at) VALUES (?1, 1, 'test', ?2)").bind(
        NEHA,
        NOW.toISOString(),
      ),
      env.DB.prepare(
        `INSERT INTO staff_roles (email, role, geography, place, given_by, given_at)
         VALUES (?1, 'care_agent', 'national', NULL, 'test', ?2)`,
      ).bind(NEHA, NOW.toISOString()),
    ]);
    const employeeId = side.kind === "care" ? "HR-EMP-00007" : "HR-EMP-00002";
    const entered = hr.enter({ employeeId, type: "casual", ...DAYS, halfDayOn: null });
    const before = hr.applications.get(entered);
    if (before === undefined) throw new Error("nothing entered");
    expect(await applyFrappeLeave(context(), before)).toBe("recorded");
    const id = await env.DB.prepare("SELECT leave_id FROM hr_leave_links").first<string>("leave_id");
    await side.takeBack(id ?? "");
    await push(side, id ?? "");
    // The hourly pass read its list before the cancel, and comes to this one only now.
    expect(await applyFrappeLeave(context(), before)).toBe("ignored");
    const cancelled = hr.applications.get(entered);
    hr.applications.delete(entered);
    expect(await applyFrappeLeave(context(), before)).toBe("ignored");
    if (cancelled !== undefined) hr.applications.set(entered, cancelled);
    await news(entered);
    await pass();
    expect(standing()).toEqual([]);
    expect(await linked()).toEqual([]);
  });

  it("where a person in Frappe cancelled it is taken off here, and goes again as new once put back", async () => {
    const id = await sent();
    cancelledInFrappe(false);
    expect(await news(FIRST)).toBe("cancelled");
    expect(await stands(side, id)).toBe(false);
    expect(await side.putBack(id)).toBe("restored");
    // The same news told again takes nothing off.
    expect(await news(FIRST)).toBe("ignored");
    await pass();
    expect(await stands(side, id)).toBe(true);
    expect(standing()).toEqual(["2026-09-24..2026-09-25"]);
    expect(await linked()).toEqual(["HR-LAP-2026-00002"]);
  });
});

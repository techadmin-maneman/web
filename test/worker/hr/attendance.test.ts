// Attendance from the technicians' visits (src/domain/hr/attendance.ts; docs/hr/frappe-hr-design.md, "Attendance"): a
// check-in at the day's first check-in at a door, where the phone stood, and a check-out at the close of the day's
// last visit, each once.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { sendAttendance } from "../../../src/domain/hr/attendance.ts";
import { HrRefused } from "../../../src/providers/hr/index.ts";
import { markDatabase, NOW } from "../helpers.ts";
import { anEmployee, fakeHr, type FakeHr } from "./fake-hr.ts";
import { aCheckin, anOutcome, aTechnician, aVisit } from "../fixtures/index.ts";

const IMRAN = "44444444-4444-4444-8444-444444444441";
const SAMEER = "44444444-4444-4444-8444-444444444442";

let hr: FakeHr;
const context = () => ({ db: env.DB, hr, environment: "staging" as const, now: NOW });

/** A visit of the technician's on the day, checked in and closed at those instants. */
async function visit(technicianId: string, times: { start: string; checkIn: string; closed: string }) {
  const id = crypto.randomUUID();
  await aVisit({ id, technician_id: technicianId, window_start: times.start });
  const done = { id, technicianId };
  await aCheckin(done, { at: times.checkIn, lat: 28.4595, lng: 77.0266 });
  await anOutcome(done, times.closed);
}

const logs = () => [...hr.checkins.values()].map((log) => `${log.employeeId} ${log.logType} ${log.at}`);

beforeEach(async () => {
  await markDatabase();
  hr = fakeHr();
  hr.employees.set("HR-EMP-00002", anEmployee({ technicianId: IMRAN }));
  hr.employees.set("HR-EMP-00009", anEmployee({ id: "HR-EMP-00009", name: "Sameer Bhatt", technicianId: SAMEER }));
  await aTechnician({
    id: IMRAN,
    name: "Imran Qureshi",
    initials: "IQ",
    mobile_e164: "+919810000009",
    hr_employee: "HR-EMP-00002",
  });
  await aTechnician({
    id: SAMEER,
    name: "Sameer Bhatt",
    initials: "SB",
    mobile_e164: "+919810000008",
    hr_employee: "HR-EMP-00009",
  });
});

describe("a technician's day", () => {
  it("checks in at the first door and out at the close of the last visit, and never says where", async () => {
    await visit(IMRAN, {
      start: "2026-09-22T09:00:00.000Z",
      checkIn: "2026-09-22T08:55:00.000Z",
      closed: "2026-09-22T10:20:00.000Z",
    });
    await visit(IMRAN, {
      start: "2026-09-22T04:30:00.000Z",
      checkIn: "2026-09-22T04:25:00.000Z",
      closed: "2026-09-22T05:50:00.000Z",
    });
    expect(await sendAttendance(context(), "2026-09-22")).toEqual({ logged: 2, refused: 0 });
    expect(logs()).toEqual(["HR-EMP-00002 IN 2026-09-22T04:25:00.000Z", "HR-EMP-00002 OUT 2026-09-22T10:20:00.000Z"]);
    // The check-in stood at the client's door: its place stays in the console, under its retention and erasure.
    expect([...hr.checkins.values()].filter((log) => "latitude" in log || "longitude" in log)).toEqual([]);
    expect([...hr.checkins.keys()]).toEqual([
      `technician:${IMRAN}:2026-09-22:IN`,
      `technician:${IMRAN}:2026-09-22:OUT`,
    ]);
  });

  it("with no visits sends nothing, and a visit booked another day is not this day's", async () => {
    await visit(IMRAN, {
      start: "2026-09-23T04:30:00.000Z",
      checkIn: "2026-09-23T04:25:00.000Z",
      closed: "2026-09-23T05:50:00.000Z",
    });
    expect(await sendAttendance(context(), "2026-09-22")).toEqual({ logged: 0, refused: 0 });
    expect(hr.calls.filter((c) => c.method === "logCheckin")).toEqual([]);
  });

  it("sent again logs nothing new", async () => {
    await visit(IMRAN, {
      start: "2026-09-22T04:30:00.000Z",
      checkIn: "2026-09-22T04:25:00.000Z",
      closed: "2026-09-22T05:50:00.000Z",
    });
    await sendAttendance(context(), "2026-09-22");
    expect(await sendAttendance(context(), "2026-09-22")).toEqual({ logged: 0, refused: 0 });
    expect(hr.checkins.size).toBe(2);
  });

  it("refused by Frappe for one technician still goes for the next, and staging's guard is no refusal", async () => {
    await visit(IMRAN, {
      start: "2026-09-22T04:30:00.000Z",
      checkIn: "2026-09-22T04:25:00.000Z",
      closed: "2026-09-22T05:50:00.000Z",
    });
    await visit(SAMEER, {
      start: "2026-09-22T06:30:00.000Z",
      checkIn: "2026-09-22T06:25:00.000Z",
      closed: "2026-09-22T07:50:00.000Z",
    });
    hr.failNext("logCheckin", new HrRefused("validation", "This employee already has a log with the same timestamp"));
    expect(await sendAttendance(context(), "2026-09-22")).toEqual({ logged: 2, refused: 1 });
    expect(logs().map((log) => log.split(" ")[0])).toEqual(["HR-EMP-00009", "HR-EMP-00009"]);
    hr.failNext("logCheckin", new HrRefused("not_test", "HR-EMP-00002 is not a Test employee"));
    expect(await sendAttendance(context(), "2026-09-22")).toEqual({ logged: 0, refused: 0 });
  });
});

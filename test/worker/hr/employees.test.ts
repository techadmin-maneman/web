// Joiners and leavers from Frappe HR (src/domain/hr/employees.ts; docs/hr/frappe-hr-design.md, "Employees"): a
// Technician added in Frappe appears in the console, one with a console technician's number is linked to them, and a
// relieving date switches them off the day after. NOW is Monday 21 September 2026, 12 noon in India. Names are made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { applyEmployee, switchOffRelieved } from "../../../src/domain/hr/employees.ts";
import { HrRefused } from "../../../src/providers/hr/index.ts";
import { markDatabase, NOW } from "../helpers.ts";
import { anEmployee, fakeHr, type FakeHr } from "./fake-hr.ts";
import { aPerson, aTechnician, aVisit } from "../fixtures/index.ts";

const UNLINKED = "44444444-4444-4444-8444-444444444441";
const LINKED = "44444444-4444-4444-8444-444444444442";

let hr: FakeHr;
const context = () => ({ db: env.DB, hr, environment: "staging" as const, now: NOW });

const technician = (id: string) =>
  env.DB.prepare(
    "SELECT id, name, mobile_e164, city, zone, active, fits_trained, test_record, hr_employee FROM technicians WHERE id = ?1",
  )
    .bind(id)
    .first();

const operationsTasks = async () =>
  (
    await env.DB.prepare("SELECT what FROM staff_tasks WHERE department = 'operations' AND done_at IS NULL").all<{
      what: string;
    }>()
  ).results.map((row) => row.what);

beforeEach(async () => {
  await markDatabase();
  hr = fakeHr();
  await aTechnician({
    id: UNLINKED,
    name: "Imran Qureshi",
    initials: "IQ",
    zone: "Gurgaon",
    mobile_e164: "+919810000009",
  });
  await aTechnician({
    id: LINKED,
    name: "Sameer Bhatt",
    initials: "SB",
    zone: "Gurgaon",
    mobile_e164: "+919810000008",
    hr_employee: "HR-EMP-00009",
  });
});

describe("a Technician added in Frappe", () => {
  it("appears in the console with Frappe's name, number and city, untrained, with no zone, and is linked", async () => {
    const employee = anEmployee({ mobile: "98100 00101" });
    expect(await applyEmployee(context(), employee)).toBe("created");
    const id = (
      await env.DB.prepare("SELECT id FROM technicians WHERE hr_employee = 'HR-EMP-00002'").first<{ id: string }>()
    )?.id;
    expect(await technician(id ?? "")).toMatchObject({
      name: "Karan Tester",
      mobile_e164: "+919810000101",
      city: "Gurgaon",
      zone: null,
      active: 1,
      fits_trained: 0,
      test_record: 1,
    });
    expect(hr.calls.find((c) => c.method === "linkTechnician")?.args).toEqual(["HR-EMP-00002", id]);
  });

  it("is linked to the console technician who already has their number, and nobody is added", async () => {
    expect(await applyEmployee(context(), anEmployee({ mobile: "9810000009" }))).toBe("linked");
    expect(await technician(UNLINKED)).toMatchObject({ hr_employee: "HR-EMP-00002", name: "Imran Qureshi" });
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM technicians").first<{ n: number }>())?.n).toBe(2);
    expect(hr.calls.find((c) => c.method === "linkTechnician")?.args).toEqual(["HR-EMP-00002", UNLINKED]);
  });

  it("with the number of a technician linked to someone else, adds nobody and puts one task to ops", async () => {
    const employee = anEmployee({ mobile: "9810000008" });
    expect(await applyEmployee(context(), employee)).toBe("task");
    expect(await applyEmployee(context(), employee)).toBe("task");
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM technicians").first<{ n: number }>())?.n).toBe(2);
    expect(await operationsTasks()).toEqual([
      "Frappe's Karan Tester has another technician's number. Correct it in Frappe.",
    ]);
  });

  it("who has left already is not added", async () => {
    expect(await applyEmployee(context(), anEmployee({ active: false, relievingDate: "2026-09-01" }))).toBe("ignored");
  });

  it("is not a technician when Frappe names no console role, or the office", async () => {
    expect(await applyEmployee(context(), anEmployee({ role: null }))).toBe("ignored");
    expect(await applyEmployee(context(), anEmployee({ role: "office" }))).toBe("ignored");
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM technicians").first<{ n: number }>())?.n).toBe(2);
  });
});

describe("a linked technician changed in Frappe", () => {
  const sameer = (overrides: Parameters<typeof anEmployee>[0] = {}) =>
    anEmployee({ id: "HR-EMP-00009", name: "Sameer Bhatt", mobile: "9810000008", technicianId: LINKED, ...overrides });

  it("whose link Frappe never took has it written there again, and only then", async () => {
    await applyEmployee(context(), sameer({ technicianId: null }));
    await applyEmployee(context(), sameer());
    expect(hr.calls.filter((c) => c.method === "linkTechnician").map((c) => c.args)).toEqual([
      ["HR-EMP-00009", LINKED],
    ]);
  });

  it("whose link Frappe refuses to take is still followed, and the link tried again next time", async () => {
    hr.failNext("linkTechnician", new HrRefused("validation", "Value already exists for Console technician ID"));
    expect(await applyEmployee(context(), sameer({ technicianId: null, branch: "Delhi" }))).toBe("updated");
    expect(await technician(LINKED)).toMatchObject({ city: "Delhi" });
    await applyEmployee(context(), sameer({ technicianId: null, branch: "Delhi" }));
    expect(hr.calls.filter((c) => c.method === "linkTechnician")).toHaveLength(2);
  });

  it("moves to the city of their new branch", async () => {
    expect(await applyEmployee(context(), sameer({ branch: "Delhi" }))).toBe("updated");
    expect(await technician(LINKED)).toMatchObject({ city: "Delhi" });
  });

  it("with a relieving date gone by, is switched off at the start of the next day", async () => {
    await applyEmployee(context(), sameer({ relievingDate: "2026-09-20", active: false }));
    expect(await switchOffRelieved(env.DB, "2026-09-21", NOW)).toBe(1);
    expect(await technician(LINKED)).toMatchObject({ active: 0 });
    expect(await switchOffRelieved(env.DB, "2026-09-21", NOW)).toBe(0);
  });

  it("stays on until their relieving date has passed", async () => {
    await applyEmployee(context(), sameer({ relievingDate: "2026-09-21" }));
    expect(await switchOffRelieved(env.DB, "2026-09-21", NOW)).toBe(0);
    expect(await technician(LINKED)).toMatchObject({ active: 1 });
  });

  it("leaving ahead of visits booked after it puts one task to ops, naming how many", async () => {
    const client = await aPerson();
    await aVisit({ person_id: client.id, technician_id: LINKED, window_start: "2026-09-30T05:00:00.000Z" });
    await aVisit({ person_id: client.id, technician_id: LINKED, window_start: "2026-10-02T05:00:00.000Z" });
    await applyEmployee(context(), sameer({ relievingDate: "2026-09-29" }));
    await applyEmployee(context(), sameer({ relievingDate: "2026-09-29", modified: "2026-09-21 13:00:00.000000" }));
    expect(await operationsTasks()).toEqual(["Sameer Bhatt leaves on 29 Sep. 2 visits after then to move."]);
  });
});

// A technician's record in Frappe HR, linked from their page in the console (ADR 0339): the roster gives each one
// linked to an employee the address of that employee on the site, where HR is on, and none otherwise.

import { beforeEach, expect, it } from "vitest";
import type { FrappeSettings } from "../../../src/config/hr-settings.ts";
import type { App } from "../../../src/http/context.ts";
import { appFor, fakeDependencies, markDatabase, request } from "../helpers.ts";
import { enforce, listStaff, person } from "../ops/staff-fixtures.ts";
import { aTechnician } from "../fixtures/index.ts";
import { fakeHr } from "./fake-hr.ts";

const IMRAN = "44444444-4444-4444-8444-444444444441";
const SAMEER = "44444444-4444-4444-8444-444444444442";
const FRAPPE: FrappeSettings = {
  url: "https://hr.example.frappe.cloud",
  apiKey: "k".repeat(15),
  apiSecret: "s".repeat(15),
  webhookSecret: null,
  testOnly: false,
};

const consoleAs = (withHr: boolean, email = "finance.ops@maneman.test"): App => {
  const access = { verify: () => Promise.resolve({ ok: true as const, identity: person(email) }) };
  const deps = fakeDependencies({ access, hr: withHr ? fakeHr() : null });
  return appFor("local", deps, withHr ? { frappe: FRAPPE } : {}, "ops");
};

const linksOf = async (app: App) => {
  const roster = await (
    await request(app, "/api/technicians")
  ).json<{
    technicians: { id: string; frappe_url: string | null }[];
  }>();
  return Object.fromEntries(roster.technicians.map((technician) => [technician.id, technician.frappe_url]));
};

beforeEach(async () => {
  await markDatabase();
  await aTechnician({ id: IMRAN, name: "Imran Qureshi", initials: "IQ", hr_employee: "HR-EMP-00002" });
  await aTechnician({ id: SAMEER, name: "Sameer Bhatt", initials: "SB", mobile_e164: "+919810000008" });
  await listStaff("ops@maneman.test", ["operations:view:national"]);
  await listStaff("finance.ops@maneman.test", ["operations:view:national", "finance:view:national"]);
  await enforce();
});

it("links a technician linked to an employee to that employee's record in Frappe, and no one else", async () => {
  expect(await linksOf(consoleAs(true))).toEqual({
    [IMRAN]: "https://hr.example.frappe.cloud/app/employee/HR-EMP-00002",
    [SAMEER]: null,
  });
});

it("links no one for those without Finance's reach, who read the roster all the same", async () => {
  expect(await linksOf(consoleAs(true, "ops@maneman.test"))).toEqual({ [IMRAN]: null, [SAMEER]: null });
});

it("links no one where HR is off", async () => {
  expect(await linksOf(consoleAs(false))).toEqual({ [IMRAN]: null, [SAMEER]: null });
});

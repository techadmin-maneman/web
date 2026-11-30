// A technician's payslips in their app (src/routes/tech/payslips.ts): their own, read from Frappe HR when they open
// Pay, and a payslip's PDF streamed from there; another's payslip is no payslip of theirs. Every name here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { markDatabase } from "../helpers.ts";
import { IMRAN, working } from "../job-fixtures.ts";
import { fakeHr, type FakeHr } from "./fake-hr.ts";

let hr: FakeHr;

beforeEach(async () => {
  await markDatabase();
  hr = fakeHr();
  hr.payslips.set("HR-EMP-00002", [
    { id: "Sal Slip/HR-EMP-00002/00002", month: "2027-01", netPaise: 3_098_800 },
    { id: "Sal Slip/HR-EMP-00002/00001", month: "2026-12", netPaise: 2_950_000 },
  ]);
  hr.payslips.set("HR-EMP-00009", [{ id: "Sal Slip/HR-EMP-00009/00001", month: "2026-12", netPaise: 2_000_000 }]);
});

const linked = async () => {
  const job = await working("service", { hr });
  await env.DB.prepare("UPDATE technicians SET hr_employee = 'HR-EMP-00002' WHERE id = ?1").bind(IMRAN).run();
  return job;
};

it("lists the technician's own payslips, the latest first, and gives each one's PDF", async () => {
  const job = await linked();
  expect(await (await job.get("/api/tech/payslips")).json()).toEqual({
    payslips: [
      { id: "Sal Slip/HR-EMP-00002/00002", month: "2027-01", net: 3_098_800 },
      { id: "Sal Slip/HR-EMP-00002/00001", month: "2026-12", net: 2_950_000 },
    ],
  });
  const pdf = await job.get(`/api/tech/payslips/pdf?slip=${encodeURIComponent("Sal Slip/HR-EMP-00002/00001")}`);
  expect(pdf.status).toBe(200);
  expect(pdf.headers.get("Content-Type")).toBe("application/pdf");
  expect(pdf.headers.get("Cache-Control")).toBe("private, no-store");
  expect(await pdf.text()).toBe("%PDF-1.4 Sal Slip/HR-EMP-00002/00001");
});

it("finds no payslip of another's, and lists none where Frappe does not know the technician", async () => {
  const job = await linked();
  const theirs = await job.get(`/api/tech/payslips/pdf?slip=${encodeURIComponent("Sal Slip/HR-EMP-00009/00001")}`);
  expect(theirs.status).toBe(404);
  await env.DB.prepare("UPDATE technicians SET hr_employee = NULL WHERE id = ?1").bind(IMRAN).run();
  expect(await (await job.get("/api/tech/payslips")).json()).toEqual({ payslips: [] });
});

// Frappe HR's webhook (src/routes/hooks/frappe.ts): a signed delivery names a document, which the console fetches from
// Frappe itself and applies once the answer has gone; an unsigned one is refused, and three in a row tell ops. NOW is
// Monday 21 September 2026, 12 noon in India.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { hmacBase64 } from "../../../src/lib/hash.ts";
import { appFor, fakeDependencies, markDatabase, request } from "../helpers.ts";
import { anEmployee, fakeHr, type FakeHr } from "./fake-hr.ts";

const secret = "w".repeat(40);
const FRAPPE = {
  url: "https://hr.example.frappe.cloud",
  apiKey: "k",
  apiSecret: "s",
  webhookSecret: secret,
  testOnly: true,
};

let hr: FakeHr;
let deps: ReturnType<typeof fakeDependencies>;

async function deliver(body: string, options: { signature?: string; webhookSecret?: string | null } = {}) {
  const frappe = { ...FRAPPE, webhookSecret: options.webhookSecret === undefined ? secret : options.webhookSecret };
  const app = appFor("local", deps, { frappe }, "public", { HR_PROVIDER: "frappe" });
  const signature = options.signature ?? (await hmacBase64(secret, body));
  return request(app, "/api/hooks/frappe", {
    method: "POST",
    body,
    headers: { "Content-Type": "application/json", "X-Frappe-Webhook-Signature": signature },
  });
}

const event = (doctype: string, name: string) =>
  `{\n "doctype": "${doctype}",\n "modified": "2026-09-21 12:00:00.000000",\n "name": "${name}"\n}`;

beforeEach(async () => {
  await markDatabase();
  hr = fakeHr();
  deps = fakeDependencies({ hr });
});

describe("a delivery from Frappe", () => {
  it("names an employee, which the console fetches and applies", async () => {
    hr.employees.set("HR-EMP-00002", anEmployee());
    const answer = await deliver(event("Employee", "HR-EMP-00002"));
    expect(answer.status).toBe(200);
    expect(hr.calls.map((c) => c.method)).toContain("employee");
    const added = await env.DB.prepare("SELECT name FROM technicians WHERE hr_employee = 'HR-EMP-00002'").first();
    expect(added).toEqual({ name: "Karan Tester" });
  });

  it("naming leave the console sent itself is taken and changes nothing", async () => {
    hr.employees.set("HR-EMP-00002", anEmployee());
    await hr.submitLeave({
      employeeId: "HR-EMP-00002",
      type: "casual",
      from: "2026-09-24",
      to: "2026-09-24",
      halfDayOn: null,
      marker: "technician:a-leave:2026-09-24",
    });
    expect((await deliver(event("Leave Application", "HR-LAP-2026-00001"))).status).toBe(200);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM technician_leave").first<{ n: number }>())?.n).toBe(0);
  });

  it("is refused when unsigned or altered, and three in a row tell ops", async () => {
    const body = event("Employee", "HR-EMP-00002");
    expect((await deliver(body, { signature: "" })).status).toBe(401);
    expect((await deliver(body.replace("00002", "00003"), { signature: await hmacBase64(secret, body) })).status).toBe(
      401,
    );
    expect((await deliver(body, { signature: "bm90LWl0" })).status).toBe(401);
    expect(hr.calls).toEqual([]);
    expect(deps.alerts.some((alert) => alert.includes("Frappe HR"))).toBe(true);
  });

  it("past 64 KB is refused as unsigned without reading on", async () => {
    const body = `{"doctype": "Employee", "name": "${"x".repeat(70 * 1024)}"}`;
    expect((await deliver(body)).status).toBe(401);
  });

  it("finds no webhook until Frappe's secret is set", async () => {
    expect((await deliver(event("Employee", "HR-EMP-00002"), { webhookSecret: null })).status).toBe(404);
  });
});

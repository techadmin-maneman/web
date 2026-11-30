// The Frappe HR provider (src/providers/hr/frappe.ts; docs/hr/frappe-hr-design.md): leave applications as the console
// sends them, Frappe's refusals in the console's terms, the signed webhook, and staging's guard that touches test
// employees alone. Frappe's API is answered here by a fake site.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { createLogger } from "../../../src/log.ts";
import type { FrappeSettings } from "../../../src/config/hr-settings.ts";
import { HrRefused, signedByFrappe } from "../../../src/providers/hr/index.ts";
import { createFrappeHr } from "../../../src/providers/hr/frappe.ts";

const log = createLogger();
beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

const SETTINGS: FrappeSettings = {
  url: "https://hr.example.frappe.cloud",
  apiKey: "k".repeat(15),
  apiSecret: "s".repeat(15),
  webhookSecret: null,
  // Staging's: the fake site's employees are Test employees unless a test says otherwise.
  testOnly: true,
};

const PRODUCTION: FrappeSettings = { ...SETTINGS, testOnly: false };

const INTEGRATION_USER = "hr-integration@example.com";

interface Call {
  readonly method: string;
  readonly path: string;
  readonly body: Record<string, unknown> | null;
}

/** A fake Frappe site: employees by name, and answers by "METHOD path" for anything else. */
function site(options: {
  employees?: Record<string, Record<string, unknown>>;
  answers?: Record<string, { status: number; body: unknown }>;
}) {
  const calls: Call[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const text = request.method === "GET" ? "" : await request.text();
    const body = text === "" ? null : (JSON.parse(text) as Record<string, unknown>);
    const path = decodeURIComponent(url.pathname) + url.search;
    calls.push({ method: request.method, path, body });
    const answer = options.answers?.[`${request.method} ${decodeURIComponent(url.pathname)}`];
    if (answer !== undefined) return Response.json(answer.body, { status: answer.status });
    if (url.pathname === "/api/method/frappe.auth.get_logged_user") return Response.json({ message: INTEGRATION_USER });
    const employee = /^\/api\/resource\/Employee\/(.+)$/.exec(decodeURIComponent(url.pathname))?.[1];
    if (employee !== undefined && request.method === "GET") {
      const found = options.employees?.[employee];
      return found === undefined
        ? Response.json({ exc_type: "DoesNotExistError" }, { status: 404 })
        : Response.json({ data: { name: employee, company: "Mane Man", modified: "2026-12-01 10:00:00", ...found } });
    }
    if (request.method === "POST" && url.pathname === "/api/resource/Leave Application".replace(" ", "%20")) {
      return Response.json({ data: { name: "HR-LAP-2026-00001", ...body } });
    }
    return Response.json({ data: {} });
  };
  return { calls, fetch };
}

const TEST_TECHNICIAN = { employee_name: "Test Tech", mm_test_employee: 1, mm_console_role: "Technician" };
const REAL_TECHNICIAN = { employee_name: "Real Tech", mm_test_employee: 0, mm_console_role: "Technician" };

describe("a leave the console sends", () => {
  it("is an approved application, submitted, saying only that the console recorded it", async () => {
    const fake = site({ employees: { "HR-EMP-00002": TEST_TECHNICIAN } });
    const hr = createFrappeHr(SETTINGS, { fetch: fake.fetch, log });
    const name = await hr.submitLeave({
      employeeId: "HR-EMP-00002",
      type: "sick",
      from: "2026-12-07",
      to: "2026-12-08",
      halfDayOn: "2026-12-08",
      marker: "technician:leave-1:2026-12-07",
    });
    expect(name).toBe("HR-LAP-2026-00001");
    const insert = fake.calls.find((c) => c.method === "POST" && c.path.startsWith("/api/resource/Leave Application"));
    expect(insert?.body).toMatchObject({
      employee: "HR-EMP-00002",
      company: "Mane Man",
      leave_type: "Sick Leave",
      from_date: "2026-12-07",
      to_date: "2026-12-08",
      half_day: 1,
      half_day_date: "2026-12-08",
      status: "Approved",
      leave_approver: INTEGRATION_USER,
      description: "Recorded in the console",
      follow_via_email: 0,
      mm_console_leave: "technician:leave-1:2026-12-07",
    });
    const submit = fake.calls.find((c) => c.method === "PUT" && c.path.startsWith("/api/resource/Leave Application/"));
    expect(submit?.body).toMatchObject({ docstatus: 1, mm_console_leave: "technician:leave-1:2026-12-07" });
  });

  it("tried again, submits what the earlier try made rather than a second application", async () => {
    const marked = (docstatus: number) =>
      site({
        employees: { "HR-EMP-00002": TEST_TECHNICIAN },
        answers: {
          "GET /api/resource/Leave Application": {
            status: 200,
            body: { data: [{ name: "HR-LAP-2026-00009", docstatus }] },
          },
        },
      });
    const leave = {
      employeeId: "HR-EMP-00002",
      type: "casual" as const,
      from: "2026-12-07",
      to: "2026-12-07",
      halfDayOn: null,
      marker: "technician:leave-1:2026-12-07",
    };
    const submitted = marked(1);
    expect(await createFrappeHr(SETTINGS, { fetch: submitted.fetch, log }).submitLeave(leave)).toBe(
      "HR-LAP-2026-00009",
    );
    expect(submitted.calls.filter((c) => c.method !== "GET")).toEqual([]);
    const asked = submitted.calls.find((c) => c.path.startsWith("/api/resource/Leave Application?"));
    expect(JSON.parse(new URLSearchParams(asked?.path.split("?")[1]).get("filters") ?? "null")).toEqual([
      ["mm_console_leave", "=", "technician:leave-1:2026-12-07"],
      ["docstatus", "<", 2],
    ]);

    const draft = marked(0);
    expect(await createFrappeHr(SETTINGS, { fetch: draft.fetch, log }).submitLeave(leave)).toBe("HR-LAP-2026-00009");
    expect(draft.calls.filter((c) => c.method !== "GET").map((c) => `${c.method} ${c.path}`)).toEqual([
      "PUT /api/resource/Leave Application/HR-LAP-2026-00009",
    ]);
  });

  it("sends each type by Frappe's own name", async () => {
    const fake = site({ employees: { "HR-EMP-00002": TEST_TECHNICIAN } });
    const hr = createFrappeHr(SETTINGS, { fetch: fake.fetch, log });
    for (const type of ["casual", "sick", "privilege", "unpaid"] as const) {
      const marker = `technician:leave-${type}:2026-12-07`;
      await hr.submitLeave({
        employeeId: "HR-EMP-00002",
        type,
        from: "2026-12-07",
        to: "2026-12-07",
        halfDayOn: null,
        marker,
      });
    }
    const types = fake.calls
      .filter((c) => c.method === "POST" && c.path.startsWith("/api/resource/Leave Application"))
      .map((c) => c.body?.leave_type);
    expect(types).toEqual(["Casual Leave", "Sick Leave", "Privilege Leave", "Leave Without Pay"]);
  });
});

describe("staging's guard", () => {
  const staging = { ...SETTINGS, testOnly: true };

  it("refuses to read a real employee", async () => {
    const fake = site({ employees: { "HR-EMP-00003": REAL_TECHNICIAN } });
    const hr = createFrappeHr(staging, { fetch: fake.fetch, log });
    await expect(hr.employee("HR-EMP-00003")).rejects.toMatchObject({ reason: "not_test" });
  });

  it("refuses to write for a real employee before writing anything", async () => {
    const fake = site({ employees: { "HR-EMP-00003": REAL_TECHNICIAN } });
    const hr = createFrappeHr(staging, { fetch: fake.fetch, log });
    const leave = { employeeId: "HR-EMP-00003", type: "casual" as const, from: "2026-12-07", to: "2026-12-07" };
    await expect(
      hr.submitLeave({ ...leave, halfDayOn: null, marker: "technician:l:2026-12-07" }),
    ).rejects.toBeInstanceOf(HrRefused);
    await expect(hr.linkTechnician("HR-EMP-00003", "tech-1")).rejects.toMatchObject({ reason: "not_test" });
    await expect(hr.assignHolidayList("HR-EMP-00003", "Field: off Tuesday", "2026-12-01")).rejects.toMatchObject({
      reason: "not_test",
    });
    expect(fake.calls.filter((c) => c.method !== "GET")).toEqual([]);
  });

  it("refuses to cancel a real employee's application, and cancels nothing", async () => {
    const fake = site({
      employees: { "HR-EMP-00003": REAL_TECHNICIAN },
      answers: {
        "GET /api/resource/Leave Application/HR-LAP-2026-00007": {
          status: 200,
          body: { data: { name: "HR-LAP-2026-00007", employee: "HR-EMP-00003", docstatus: 1, status: "Approved" } },
        },
      },
    });
    const hr = createFrappeHr(staging, { fetch: fake.fetch, log });
    await expect(hr.cancelLeave("HR-LAP-2026-00007")).rejects.toMatchObject({ reason: "not_test" });
    expect(fake.calls.filter((c) => c.method !== "GET")).toEqual([]);
  });

  it("reads no one's leave while Frappe holds no Test employees", async () => {
    const fake = site({ answers: { "GET /api/resource/Employee": { status: 200, body: { data: [] } } } });
    const hr = createFrappeHr(staging, { fetch: fake.fetch, log });
    expect(await hr.leaveChangedSince("2026-12-01 00:00:00")).toEqual([]);
    expect(fake.calls.some((c) => c.path.startsWith("/api/resource/Leave Application"))).toBe(false);
  });

  it("reads a test employee", async () => {
    const fake = site({ employees: { "HR-EMP-00002": TEST_TECHNICIAN } });
    const hr = createFrappeHr(staging, { fetch: fake.fetch, log });
    expect(await hr.employee("HR-EMP-00002")).toMatchObject({ id: "HR-EMP-00002", role: "technician", test: true });
  });

  it("asks Frappe for test employees alone when reading what changed", async () => {
    const fake = site({});
    const hr = createFrappeHr(staging, { fetch: fake.fetch, log });
    await hr.employeesChangedSince("2026-12-01 00:00:00");
    const list = fake.calls.find((c) => c.path.startsWith("/api/resource/Employee?"));
    expect(new URLSearchParams(list?.path.split("?")[1]).get("filters")).toContain('["mm_test_employee","=",1]');
  });
});

describe("finding what Frappe holds", () => {
  it("finds an employee by their company e-mail, behind staging's guard", async () => {
    const fake = site({
      answers: {
        "GET /api/resource/Employee": {
          status: 200,
          body: {
            data: [{ name: "HR-EMP-00004", employee_name: "Neha Care", mm_test_employee: 0, mm_console_role: "Care" }],
          },
        },
      },
    });
    const live = createFrappeHr(PRODUCTION, { fetch: fake.fetch, log });
    expect(await live.employeeByEmail("neha@example.com")).toMatchObject({ id: "HR-EMP-00004", role: "care" });
    const asked = fake.calls.find((c) => c.path.startsWith("/api/resource/Employee?"));
    expect(new URLSearchParams(asked?.path.split("?")[1]).get("filters")).toBe(
      '[["company_email","=","neha@example.com"],["mm_test_employee","!=",1]]',
    );
    const staging = createFrappeHr({ ...SETTINGS, testOnly: true }, { fetch: fake.fetch, log });
    await staging.employeeByEmail("neha@example.com");
    const guarded = fake.calls.filter((c) => c.path.startsWith("/api/resource/Employee?")).at(-1);
    expect(new URLSearchParams(guarded?.path.split("?")[1]).get("filters")).toContain('["mm_test_employee","=",1]');
  });

  it("finds the approved applications over some of a span of days", async () => {
    const fake = site({
      employees: { "HR-EMP-00002": TEST_TECHNICIAN },
      answers: { "GET /api/resource/Leave Application": { status: 200, body: { data: [] } } },
    });
    const hr = createFrappeHr(SETTINGS, { fetch: fake.fetch, log });
    await hr.leaveOn("HR-EMP-00002", "2026-12-07", "2026-12-09");
    const asked = fake.calls.find((c) => c.path.startsWith("/api/resource/Leave Application?"));
    expect(JSON.parse(new URLSearchParams(asked?.path.split("?")[1]).get("filters") ?? "null")).toEqual([
      ["employee", "=", "HR-EMP-00002"],
      ["docstatus", "=", 1],
      ["status", "=", "Approved"],
      ["from_date", "<=", "2026-12-09"],
      ["to_date", ">=", "2026-12-07"],
    ]);
  });

  it("tells what is left of a kind within its allocation from no allocation at all", async () => {
    const balanceMethod = "POST /api/method/hrms.hr.doctype.leave_application.leave_application.get_leave_balance_on";
    const answers = (allocations: unknown[]) => ({
      "GET /api/resource/Leave Allocation": { status: 200, body: { data: allocations } },
      [balanceMethod]: { status: 200, body: { message: { leave_balance_for_consumption: 3 } } },
    });
    const employees = { "HR-EMP-00002": TEST_TECHNICIAN };
    const allocated = site({ employees, answers: answers([{ to_date: "2026-12-31" }]) });
    const hr = createFrappeHr(SETTINGS, { fetch: allocated.fetch, log });
    expect(await hr.available("HR-EMP-00002", "casual", "2026-12-30", "2027-01-02")).toEqual({
      days: 3,
      until: "2026-12-31",
    });
    const balance = allocated.calls.find((c) => c.path.includes("get_leave_balance_on"));
    expect(balance?.body).toMatchObject({ leave_type: "Casual Leave", date: "2026-12-30", to_date: "2026-12-31" });

    const none = site({ employees, answers: answers([]) });
    const unallocated = createFrappeHr(SETTINGS, { fetch: none.fetch, log });
    expect(await unallocated.available("HR-EMP-00002", "casual", "2027-01-05", "2027-01-06")).toBeNull();
    expect(none.calls.some((c) => c.path.includes("get_leave_balance_on"))).toBe(false);
  });
});

describe("a check-in the console logs", () => {
  const checkin = {
    employeeId: "HR-EMP-00002",
    logType: "IN" as const,
    at: "2026-12-14T04:12:30.000Z",
    latitude: 28.4595,
    longitude: 77.0266,
    marker: "technician:tech-1:2026-12-14:IN",
  };

  it("is an Employee Checkin at the site's clock, where the phone stood, named for the console", async () => {
    const fake = site({
      employees: { "HR-EMP-00002": TEST_TECHNICIAN },
      answers: { "GET /api/resource/Employee Checkin": { status: 200, body: { data: [] } } },
    });
    const hr = createFrappeHr(SETTINGS, { fetch: fake.fetch, log });
    expect(await hr.logCheckin(checkin)).toBe("logged");
    const made = fake.calls.find((c) => c.method === "POST" && c.path.startsWith("/api/resource/Employee Checkin"));
    expect(made?.body).toEqual({
      employee: "HR-EMP-00002",
      log_type: "IN",
      time: "2026-12-14 09:42:30",
      device_id: "technician:tech-1:2026-12-14:IN",
      latitude: 28.4595,
      longitude: 77.0266,
    });
  });

  it("logged already under its name is left as it is", async () => {
    const fake = site({
      employees: { "HR-EMP-00002": TEST_TECHNICIAN },
      answers: {
        "GET /api/resource/Employee Checkin": { status: 200, body: { data: [{ name: "EMP-CKIN-12-2026-000001" }] } },
      },
    });
    const hr = createFrappeHr(SETTINGS, { fetch: fake.fetch, log });
    expect(await hr.logCheckin(checkin)).toBe("already");
    expect(fake.calls.filter((c) => c.method !== "GET")).toEqual([]);
  });

  it("of a real employee is refused on staging before anything is written", async () => {
    const fake = site({ employees: { "HR-EMP-00003": REAL_TECHNICIAN } });
    const hr = createFrappeHr(SETTINGS, { fetch: fake.fetch, log });
    await expect(hr.logCheckin({ ...checkin, employeeId: "HR-EMP-00003" })).rejects.toMatchObject({
      reason: "not_test",
    });
    expect(fake.calls.filter((c) => c.method !== "GET")).toEqual([]);
  });
});

describe("a line of pay the console sends", () => {
  const line = {
    employeeId: "HR-EMP-00002",
    component: "Visit pay" as const,
    amount: 1500.5,
    payrollDate: "2026-11-30",
    marker: "visit-pay:tech-1:2026-11",
  };
  const standing = (docstatus: number, amount: number) => ({
    "GET /api/resource/Additional Salary": {
      status: 200,
      body: { data: [{ name: "HR-ADS-2026-00004", amount, docstatus }] },
    },
  });
  const writes = (fake: ReturnType<typeof site>) =>
    fake.calls.filter((c) => c.method !== "GET").map((c) => `${c.method} ${c.path.split("?")[0] ?? ""}`);

  it("is a submitted Additional Salary, added to the structure, named for the console", async () => {
    const fake = site({
      employees: { "HR-EMP-00002": TEST_TECHNICIAN },
      answers: {
        "GET /api/resource/Additional Salary": { status: 200, body: { data: [] } },
        "POST /api/resource/Additional Salary": { status: 200, body: { data: { name: "HR-ADS-2026-00005" } } },
      },
    });
    expect(await createFrappeHr(SETTINGS, { fetch: fake.fetch, log }).sendPayLine(line)).toBe("sent");
    const made = fake.calls.find((c) => c.method === "POST");
    expect(made?.body).toEqual({
      employee: "HR-EMP-00002",
      company: "Mane Man",
      salary_component: "Visit pay",
      amount: 1500.5,
      payroll_date: "2026-11-30",
      overwrite_salary_structure_amount: 0,
      mm_console_ref: "visit-pay:tech-1:2026-11",
    });
    expect(fake.calls.find((c) => c.method === "PUT")?.body).toMatchObject({ docstatus: 1 });
  });

  it("sent again at another amount cancels the one standing and submits its successor", async () => {
    const fake = site({
      employees: { "HR-EMP-00002": TEST_TECHNICIAN },
      answers: {
        ...standing(1, 1000),
        "POST /api/resource/Additional Salary": { status: 200, body: { data: { name: "HR-ADS-2026-00005" } } },
      },
    });
    expect(await createFrappeHr(SETTINGS, { fetch: fake.fetch, log }).sendPayLine(line)).toBe("sent");
    expect(writes(fake)).toEqual([
      "POST /api/method/frappe.client.cancel",
      "POST /api/resource/Additional Salary",
      "PUT /api/resource/Additional Salary/HR-ADS-2026-00005",
    ]);
  });

  it("sent again at the same amount changes nothing, and a draft an earlier send left is submitted", async () => {
    const same = site({ employees: { "HR-EMP-00002": TEST_TECHNICIAN }, answers: standing(1, 1500.5) });
    expect(await createFrappeHr(SETTINGS, { fetch: same.fetch, log }).sendPayLine(line)).toBe("same");
    expect(writes(same)).toEqual([]);
    const draft = site({ employees: { "HR-EMP-00002": TEST_TECHNICIAN }, answers: standing(0, 1000) });
    expect(await createFrappeHr(SETTINGS, { fetch: draft.fetch, log }).sendPayLine(line)).toBe("sent");
    expect(writes(draft)).toEqual(["PUT /api/resource/Additional Salary/HR-ADS-2026-00004"]);
  });

  it("reads the base in force on a day, and whether a month's slip is submitted", async () => {
    const fake = site({
      employees: { "HR-EMP-00002": TEST_TECHNICIAN },
      answers: {
        "GET /api/resource/Salary Structure Assignment": { status: 200, body: { data: [{ base: 31000 }] } },
        "GET /api/resource/Salary Slip": { status: 200, body: { data: [{ name: "Sal Slip/HR-EMP-00002/00001" }] } },
      },
    });
    const hr = createFrappeHr(SETTINGS, { fetch: fake.fetch, log });
    expect(await hr.baseSalary("HR-EMP-00002", "2027-01-31")).toBe(31000);
    expect(await hr.slipSubmitted("HR-EMP-00002", "2026-11")).toBe(true);
    const slips = fake.calls.find((c) => c.path.startsWith("/api/resource/Salary Slip?"));
    expect(JSON.parse(new URLSearchParams(slips?.path.split("?")[1]).get("filters") ?? "null")).toEqual([
      ["employee", "=", "HR-EMP-00002"],
      ["docstatus", "=", 1],
      ["start_date", "=", "2026-11-01"],
    ]);
  });

  it("of a real employee is refused on staging before anything is written", async () => {
    const fake = site({ employees: { "HR-EMP-00003": REAL_TECHNICIAN } });
    const hr = createFrappeHr(SETTINGS, { fetch: fake.fetch, log });
    await expect(hr.sendPayLine({ ...line, employeeId: "HR-EMP-00003" })).rejects.toMatchObject({ reason: "not_test" });
    expect(writes(fake)).toEqual([]);
  });
});

describe("a month's payroll as Frappe ran it", () => {
  const entry = { name: "HR-PRUN-2026-00012", docstatus: 1, start_date: "2026-12-01", posting_date: "2027-01-04" };
  const payslip = (docstatus: number) => ({
    name: "SAL-0001",
    employee: "HR-EMP-00002",
    docstatus,
    payroll_entry: "HR-PRUN-2026-00012",
    gross_pay: 33500,
    net_pay: 30988,
    earnings: [
      { salary_component: "Basic", amount: 33000 },
      { salary_component: "Expense reimbursement", amount: 500 },
    ],
    deductions: [
      { salary_component: "Provident Fund", amount: 1800 },
      { salary_component: "Income Tax", amount: 678 },
      { salary_component: "Labour Welfare Fund", amount: 34 },
    ],
    employer_contributions: [{ salary_component: "Employer Provident Fund", amount: 1800 }],
  });
  const answers = (slipStatus: number) => ({
    "GET /api/resource/Payroll Entry/HR-PRUN-2026-00012": { status: 200, body: { data: entry } },
    "GET /api/resource/Salary Slip": { status: 200, body: { data: [{ name: "SAL-0001" }] } },
    "GET /api/resource/Salary Slip/SAL-0001": { status: 200, body: { data: payslip(slipStatus) } },
  });

  it("is its payslips in paise by component, and says whether every one is submitted", async () => {
    const fake = site({ employees: { "HR-EMP-00002": TEST_TECHNICIAN }, answers: answers(1) });
    const hr = createFrappeHr(SETTINGS, { fetch: fake.fetch, log });
    expect(await hr.payroll("HR-PRUN-2026-00012")).toEqual({
      id: "HR-PRUN-2026-00012",
      month: "2026-12",
      postingDate: "2027-01-04",
      allSubmitted: true,
      slips: [
        {
          employeeId: "HR-EMP-00002",
          grossPaise: 3_350_000,
          netPaise: 3_098_800,
          earnings: { Basic: 3_300_000, "Expense reimbursement": 50_000 },
          deductions: { "Provident Fund": 180_000, "Income Tax": 67_800, "Labour Welfare Fund": 3_400 },
          employerContributions: { "Employer Provident Fund": 180_000 },
        },
      ],
    });
    const draft = site({ employees: { "HR-EMP-00002": TEST_TECHNICIAN }, answers: answers(0) });
    expect(
      (await createFrappeHr(SETTINGS, { fetch: draft.fetch, log }).payroll("HR-PRUN-2026-00012"))?.allSubmitted,
    ).toBe(false);
    expect(await hr.slipPayroll("SAL-0001")).toBe("HR-PRUN-2026-00012");
  });

  it("names the Payroll Entry a Bank Entry pays, the day and the net pay paid", async () => {
    const bank = {
      name: "ACC-JV-2027-00003",
      docstatus: 1,
      voucher_type: "Bank Entry",
      posting_date: "2027-01-06",
      cheque_date: "2027-01-05",
      accounts: [
        {
          account: "Payroll Payable - MM",
          debit: 30988,
          credit: 0,
          reference_type: "Payroll Entry",
          reference_name: "HR-PRUN-2026-00012",
        },
        { account: "Kotak - MM", debit: 0, credit: 30988, reference_type: "", reference_name: null },
      ],
    };
    const fake = site({
      answers: { "GET /api/resource/Journal Entry/ACC-JV-2027-00003": { status: 200, body: { data: bank } } },
    });
    expect(await createFrappeHr(SETTINGS, { fetch: fake.fetch, log }).payrollPayment("ACC-JV-2027-00003")).toEqual({
      id: "ACC-JV-2027-00003",
      payrollEntry: "HR-PRUN-2026-00012",
      date: "2027-01-05",
      paise: 3_098_800,
    });
  });
});

describe("a holiday list given to an employee", () => {
  it("is left as it is when the list in force from that day is the same", async () => {
    const fake = site({
      employees: { "HR-EMP-00002": TEST_TECHNICIAN },
      answers: {
        "GET /api/resource/Holiday List Assignment": {
          status: 200,
          body: { data: [{ name: "HR-HLA-2026-00004", holiday_list: "Field: off Tuesday", from_date: "2026-12-01" }] },
        },
      },
    });
    const hr = createFrappeHr(SETTINGS, { fetch: fake.fetch, log });
    await hr.assignHolidayList("HR-EMP-00002", "Field: off Tuesday", "2026-12-14");
    expect(fake.calls.filter((c) => c.method !== "GET")).toEqual([]);
    const asked = fake.calls.find((c) => c.path.startsWith("/api/resource/Holiday List Assignment?"));
    const params = new URLSearchParams(asked?.path.split("?")[1]);
    expect(JSON.parse(params.get("filters") ?? "null")).toContainEqual(["from_date", "<=", "2026-12-14"]);
    expect(params.get("order_by")).toBe("from_date desc");
  });

  it("starts from that day when the list in force is another", async () => {
    const fake = site({
      employees: { "HR-EMP-00002": TEST_TECHNICIAN },
      answers: {
        "GET /api/resource/Holiday List Assignment": {
          status: 200,
          body: { data: [{ name: "HR-HLA-2026-00004", holiday_list: "Field: off Monday", from_date: "2026-12-01" }] },
        },
        "POST /api/resource/Holiday List Assignment": { status: 200, body: { data: { name: "HR-HLA-2026-00005" } } },
      },
    });
    const hr = createFrappeHr(SETTINGS, { fetch: fake.fetch, log });
    await hr.assignHolidayList("HR-EMP-00002", "Field: off Tuesday", "2026-12-14");
    const made = fake.calls.find(
      (c) => c.method === "POST" && c.path.startsWith("/api/resource/Holiday List Assignment"),
    );
    expect(made?.body).toEqual({
      applicable_for: "Employee",
      assigned_to: "HR-EMP-00002",
      holiday_list: "Field: off Tuesday",
      from_date: "2026-12-14",
    });
  });
});

describe("production's guard, the mirror of staging's", () => {
  it("passes over a Test employee, read alone or in what changed", async () => {
    const fake = site({ employees: { "HR-EMP-00002": TEST_TECHNICIAN } });
    const hr = createFrappeHr(PRODUCTION, { fetch: fake.fetch, log });
    await expect(hr.employee("HR-EMP-00002")).rejects.toMatchObject({ reason: "not_test" });
    await hr.employeesChangedSince("2026-12-01 00:00:00");
    const list = fake.calls.find((c) => c.path.startsWith("/api/resource/Employee?"));
    expect(new URLSearchParams(list?.path.split("?")[1]).get("filters")).toContain('["mm_test_employee","!=",1]');
  });

  it("asks Frappe for leave of the employees each console keeps, not every employee's", async () => {
    const answers = {
      "GET /api/resource/Employee": { status: 200, body: { data: [{ name: "HR-EMP-00002" }] } },
      "GET /api/resource/Leave Application": { status: 200, body: { data: [] } },
    };
    const leaveFilters = async (testOnly: boolean) => {
      const fake = site({ answers });
      await createFrappeHr({ ...SETTINGS, testOnly }, { fetch: fake.fetch, log }).leaveChangedSince("2026-12-01");
      const asked = fake.calls.find((c) => c.path.startsWith("/api/resource/Leave Application?"));
      return JSON.parse(new URLSearchParams(asked?.path.split("?")[1]).get("filters") ?? "[]") as unknown[];
    };
    expect(await leaveFilters(true)).toContainEqual(["employee", "in", ["HR-EMP-00002"]]);
    expect(await leaveFilters(false)).toContainEqual(["employee", "not in", ["HR-EMP-00002"]]);
  });
});

describe("Frappe's refusals", () => {
  const leave = { employeeId: "HR-EMP-00002", type: "casual" as const, from: "2026-12-07", to: "2026-12-07" };

  it("are a refusal of the record, in Frappe's words, when it will not take it", async () => {
    const fake = site({
      employees: { "HR-EMP-00002": TEST_TECHNICIAN },
      answers: {
        "POST /api/resource/Leave Application": {
          status: 417,
          body: { exception: "frappe.exceptions.ValidationError: Insufficient leave balance for Casual Leave" },
        },
      },
    });
    const hr = createFrappeHr(SETTINGS, { fetch: fake.fetch, log });
    await expect(
      hr.submitLeave({ ...leave, halfDayOn: null, marker: "technician:l:2026-12-07" }),
    ).rejects.toMatchObject({
      reason: "validation",
      message: "Insufficient leave balance for Casual Leave",
    });
  });

  it("are Frappe being unavailable when it fails, or cannot be reached", async () => {
    const failing = site({
      employees: { "HR-EMP-00002": TEST_TECHNICIAN },
      answers: { "POST /api/resource/Leave Application": { status: 502, body: {} } },
    });
    const hr = createFrappeHr(SETTINGS, { fetch: failing.fetch, log });
    await expect(
      hr.submitLeave({ ...leave, halfDayOn: null, marker: "technician:l:2026-12-07" }),
    ).rejects.toMatchObject({
      reason: "unavailable",
    });

    const unreachable = createFrappeHr(SETTINGS, {
      fetch: () => Promise.reject(new TypeError("network")),
      log,
    });
    await expect(unreachable.employee("HR-EMP-00002")).rejects.toMatchObject({ reason: "unavailable" });
  });
});

describe("leave read back from Frappe", () => {
  it("names the console's type, counts a rejected one as no leave, and says whether the console sent it", async () => {
    const fake = site({
      answers: {
        "GET /api/resource/Leave Application": {
          status: 200,
          body: {
            data: [
              {
                name: "HR-LAP-2026-00004",
                employee: "HR-EMP-00002",
                leave_type: "Privilege Leave",
                from_date: "2026-12-14",
                to_date: "2026-12-15",
                half_day: 0,
                half_day_date: null,
                docstatus: 1,
                status: "Approved",
                owner: "hr@example.com",
                modified: "2026-12-01 11:00:00",
              },
              {
                name: "HR-LAP-2026-00005",
                employee: "HR-EMP-00002",
                leave_type: "Maternity leave",
                from_date: "2026-12-20",
                to_date: "2026-12-20",
                half_day: 1,
                half_day_date: "2026-12-20",
                docstatus: 2,
                status: "Cancelled",
                owner: INTEGRATION_USER,
                mm_console_leave: "technician:leave-1:2026-12-20",
                modified: "2026-12-01 12:00:00",
              },
              {
                name: "HR-LAP-2026-00006",
                employee: "HR-EMP-00002",
                leave_type: "Casual Leave",
                from_date: "2026-12-22",
                to_date: "2026-12-22",
                half_day: 0,
                docstatus: 1,
                status: "Rejected",
                owner: "hr@example.com",
                modified: "2026-12-01 13:00:00",
              },
            ],
          },
        },
      },
    });
    const hr = createFrappeHr(PRODUCTION, { fetch: fake.fetch, log });
    expect(await hr.leaveChangedSince("2026-12-01 00:00:00")).toEqual([
      {
        id: "HR-LAP-2026-00004",
        employeeId: "HR-EMP-00002",
        type: "privilege",
        from: "2026-12-14",
        to: "2026-12-15",
        halfDayOn: null,
        cancelled: false,
        byIntegration: false,
        marker: null,
        modified: "2026-12-01 11:00:00",
      },
      {
        id: "HR-LAP-2026-00005",
        employeeId: "HR-EMP-00002",
        type: null,
        from: "2026-12-20",
        to: "2026-12-20",
        halfDayOn: "2026-12-20",
        cancelled: true,
        byIntegration: true,
        marker: "technician:leave-1:2026-12-20",
        modified: "2026-12-01 12:00:00",
      },
      {
        id: "HR-LAP-2026-00006",
        employeeId: "HR-EMP-00002",
        type: "casual",
        from: "2026-12-22",
        to: "2026-12-22",
        halfDayOn: null,
        cancelled: true,
        byIntegration: false,
        marker: null,
        modified: "2026-12-01 13:00:00",
      },
    ]);
  });
});

describe("Frappe's webhook signature", () => {
  const secret = "w".repeat(40);
  const body = '{\n "doctype": "Employee",\n "modified": "2026-12-01 10:00:00",\n "name": "HR-EMP-00002"\n}';

  async function signatureOf(text: string): Promise<string> {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const signed = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text)));
    return btoa(String.fromCharCode(...signed));
  }

  it("is the base64 HMAC-SHA256 of the body under the webhook secret", async () => {
    expect(await signedByFrappe(secret, body, await signatureOf(body))).toBe(true);
  });

  it("fails for a body altered by one character, and for no signature", async () => {
    expect(await signedByFrappe(secret, body.replace("00002", "00003"), await signatureOf(body))).toBe(false);
    expect(await signedByFrappe(secret, body, "")).toBe(false);
  });
});

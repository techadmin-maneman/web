// A fake Frappe site for the HR provider's tests (./frappe-provider.test.ts, ./frappe-payslips.test.ts): employees
// by name, and answers by "METHOD path" for anything else, with the settings staging and production run with.

import type { FrappeSettings } from "../../../src/config/hr-settings.ts";

export const SETTINGS: FrappeSettings = {
  url: "https://hr.example.frappe.cloud",
  apiKey: "k".repeat(15),
  apiSecret: "s".repeat(15),
  webhookSecret: null,
  // Staging's: the fake site's employees are Test employees unless a test says otherwise.
  testOnly: true,
};

export const PRODUCTION: FrappeSettings = { ...SETTINGS, testOnly: false };

export const INTEGRATION_USER = "hr-integration@example.com";

interface Call {
  readonly method: string;
  readonly path: string;
  readonly body: Record<string, unknown> | null;
}

/** What the fake site answers a call with. */
interface Answer {
  readonly status: number;
  readonly body: unknown;
}

/** A fake Frappe site: employees by name, and answers by "METHOD path" for anything else. */
export function site(options: {
  employees?: Record<string, Record<string, unknown>>;
  answers?: Record<string, Answer | ((url: URL) => Answer)>;
}) {
  const calls: Call[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const text = request.method === "GET" ? "" : await request.text();
    const body = text === "" ? null : (JSON.parse(text) as Record<string, unknown>);
    const path = decodeURIComponent(url.pathname) + url.search;
    calls.push({ method: request.method, path, body });
    const given = options.answers?.[`${request.method} ${decodeURIComponent(url.pathname)}`];
    const answer = typeof given === "function" ? given(url) : given;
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

export const TEST_TECHNICIAN = { employee_name: "Test Tech", mm_test_employee: 1, mm_console_role: "Technician" };
export const REAL_TECHNICIAN = { employee_name: "Real Tech", mm_test_employee: 0, mm_console_role: "Technician" };

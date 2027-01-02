// Frappe's payroll in memory, beneath the real provider (src/providers/hr/frappe.ts), for the seeded runs of a month's
// send: its documents as Frappe keeps them, pay lines as drafts, submitted and cancelled, several to a marker where that
// is what was made; payslips that keep the lines they were made with; and each call lost before it lands, lost after,
// refused, or landing late. Every name here is made up.

type Doc = Record<string, unknown> & { name: string; docstatus: number };
/** A field, how it compares and with what; one of a child table names the table first, and is passed over. */
type Filter = readonly unknown[];

/** What becomes of one call: it is answered, or the answer never comes (and it lands first, never or later), or refused. */
export type Fate = "answered" | "lost" | "lost after" | "late" | "refused" | "down";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const noAnswer = () => new DOMException("timed out", "TimeoutError");

/** Whether the value passes a filter as Frappe compares it. */
function passes(value: unknown, operator: string, wanted: unknown): boolean {
  const held = typeof value === "number" || typeof value === "string" ? value : "";
  const is = typeof wanted === "number" ? Number(held) : String(held);
  if (operator === "in") return (wanted as unknown[]).includes(held);
  if (operator === "like") {
    const pattern = String(wanted)
      .split("%")
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    return new RegExp(`^${pattern.join(".*")}$`).test(String(held));
  }
  const against = wanted as string | number;
  if (operator === "=") return is === against;
  if (operator === "!=") return is !== against;
  if (operator === "<") return is < against;
  if (operator === "<=") return is <= against;
  if (operator === ">") return is > against;
  return is >= against;
}

export function frappePayrollSite() {
  const held = new Map<string, Map<string, Doc>>();
  const late: { left: number; land: () => void }[] = [];
  let made = 0;
  let fate: (method: string, path: string) => Fate = () => "answered";

  const of = (doctype: string): Map<string, Doc> => {
    const docs = held.get(doctype) ?? new Map<string, Doc>();
    held.set(doctype, docs);
    return docs;
  };
  const put = (doctype: string, doc: Record<string, unknown>): Doc => {
    made += 1;
    const whole = { docstatus: 0, name: `${doctype}-${String(made).padStart(5, "0")}`, ...doc } as Doc;
    of(doctype).set(whole.name, whole);
    return whole;
  };
  const listed = (doctype: string, filters: readonly Filter[]) =>
    [...of(doctype).values()].filter((doc) =>
      filters.every((filter) => filter.length !== 3 || passes(doc[String(filter[0])], String(filter[1]), filter[2])),
    );

  /** What a write does, and Frappe's answer to it. A submitted document is never deleted or changed, as Frappe has it. */
  function write(method: string, doctype: string, name: string | null, body: Record<string, unknown>): Response {
    if (method === "POST") return json({ data: put(doctype, { ...body, docstatus: 0 }) });
    const doc = name === null ? undefined : of(doctype).get(name);
    if (doc === undefined) return json({ exception: "DoesNotExistError" }, 404);
    if (doc.docstatus !== 0) return json({ exception: "Submitted" }, 417);
    if (method === "DELETE") of(doctype).delete(doc.name);
    else Object.assign(doc, body);
    return json({ data: doc });
  }

  function answer(method: string, url: URL, body: Record<string, unknown>): Response {
    const parts = url.pathname.split("/").slice(3).map(decodeURIComponent);
    if (url.pathname.startsWith("/api/method/frappe.client.cancel")) {
      const doc = of(String(body.doctype)).get(String(body.name));
      if (doc?.docstatus !== 1) return json({ exception: "Not submitted" }, 417);
      doc.docstatus = 2;
      return json({ message: doc });
    }
    const [doctype = "", name = null] = parts;
    if (method !== "GET") return write(method, doctype, name, body);
    if (name !== null) {
      const doc = of(doctype).get(name);
      return doc === undefined ? json({}, 404) : json({ data: doc });
    }
    const filters = JSON.parse(url.searchParams.get("filters") ?? "[]") as Filter[];
    const limit = Number(url.searchParams.get("limit_page_length") ?? 500);
    return json({ data: listed(doctype, filters).slice(0, limit) });
  }

  /** Lands what was given up on, once as many calls have gone by as it was to take; all of it, for `everything`. */
  function land(everything = false) {
    for (const call of [...late]) {
      call.left -= 1;
      if (call.left > 0 && !everything) continue;
      late.splice(late.indexOf(call), 1);
      call.land();
    }
  }

  const fetchFrappe = (async (input: RequestInfo | URL, init?: RequestInit) => {
    await Promise.resolve();
    land();
    const url = new URL(input instanceof Request ? input.url : String(input));
    const method = init?.method ?? "GET";
    const body = (typeof init?.body === "string" ? JSON.parse(init.body) : {}) as Record<string, unknown>;
    const what = fate(method, url.pathname);
    if (what === "lost") throw noAnswer();
    if (what === "down") return json({}, 503);
    if (what === "refused") return json({ exception: "ValidationError" }, 417);
    if (what === "late") {
      late.push({ left: 4, land: () => void answer(method, url, body) });
      throw noAnswer();
    }
    const said = answer(method, url, body);
    if (what === "lost after") throw noAnswer();
    return said;
  }) as typeof fetch;

  const slipOf = (employee: string, month: string) =>
    listed("Salary Slip", [
      ["employee", "=", employee],
      ["start_date", "=", `${month}-01`],
      ["docstatus", "<", 2],
    ])[0];

  return {
    fetch: fetchFrappe,
    /** Says what becomes of each call from now on. */
    fates: (next: typeof fate) => {
      fate = next;
    },
    landAll: () => {
      land(true);
    },
    docs: (doctype: string) => [...of(doctype).values()],
    put,
    employee(id: string, fields: Record<string, unknown> = {}) {
      const doc = {
        name: id,
        employee_name: id,
        company: "Mane Man",
        status: "Active",
        mm_test_employee: 0,
        ...fields,
      };
      return put("Employee", doc);
    },
    slipOf,
    /** HR makes the employee's draft payslip, from the lines that stand for the month as it is made. */
    draftSlip(employee: string, month: string) {
      if (slipOf(employee, month) !== undefined) return;
      const lines = listed("Additional Salary", [
        ["employee", "=", employee],
        ["docstatus", "=", 1],
      ]).filter((line) => String(line.payroll_date).startsWith(month));
      const earnings = [
        { salary_component: "Basic", amount: 1000 },
        ...lines.map((line) => ({ salary_component: line.salary_component, amount: line.amount })),
      ];
      const gross = earnings.reduce((sum, row) => sum + Math.round(Number(row.amount) * 100), 0) / 100;
      put("Salary Slip", {
        employee,
        start_date: `${month}-01`,
        earnings,
        deductions: [],
        gross_pay: gross,
        net_pay: gross,
      });
    },
    /** HR deletes a draft, or cancels an approved payslip, to make it again. */
    dropSlip(employee: string, month: string) {
      const slip = slipOf(employee, month);
      if (slip !== undefined) slip.docstatus = 2;
    },
    approveSlip(employee: string, month: string) {
      const slip = slipOf(employee, month);
      if (slip !== undefined) slip.docstatus = 1;
    },
    /** What the employee's approved payslip for the month pays under the component, in paise. */
    paid(employee: string, month: string, component: string): number {
      const slip = slipOf(employee, month);
      if (slip?.docstatus !== 1) return 0;
      const rows = slip.earnings as { salary_component: string; amount: number }[];
      return rows
        .filter((row) => row.salary_component === component)
        .reduce((sum, row) => sum + Math.round(row.amount * 100), 0);
    },
    /** The month's Payroll Entry over the approved payslips, and the bank payment of it. */
    payOut(month: string, on: string) {
      const slips = listed("Salary Slip", [
        ["start_date", "=", `${month}-01`],
        ["docstatus", "=", 1],
      ]);
      const entry = put("Payroll Entry", {
        docstatus: 1,
        start_date: `${month}-01`,
        posting_date: on,
        salary_slips_submitted: 1,
      });
      for (const slip of slips) slip.payroll_entry = entry.name;
      const debit = slips.reduce((sum, slip) => sum + Number(slip.net_pay), 0);
      const row = { reference_type: "Payroll Entry", reference_name: entry.name, debit };
      put("Journal Entry", {
        docstatus: 1,
        voucher_type: "Bank Entry",
        posting_date: on,
        cheque_date: on,
        accounts: [row],
      });
    },
  };
}

export type PayrollSite = ReturnType<typeof frappePayrollSite>;

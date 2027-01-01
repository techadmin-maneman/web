// A line of pay as the provider sends and takes it back (src/providers/hr/frappe-payroll.ts), on a payroll of documents:
// one line stands under a marker whatever was left there, and a write with no answer is asked about at once.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { createLogger } from "../../../src/log.ts";
import { createFrappeHr } from "../../../src/providers/hr/frappe.ts";
import { PRODUCTION } from "./fake-frappe-site.ts";
import { frappePayrollSite, type Fate } from "./frappe-payroll-site.ts";

const WHO = "HR-EMP-00002";
const LINE = {
  employeeId: WHO,
  component: "Visit pay" as const,
  amount: 1000,
  payrollDate: "2026-12-31",
  marker: "visit-pay:t1:2026-12",
};
let site: ReturnType<typeof frappePayrollSite>;
const hr = () => createFrappeHr(PRODUCTION, { fetch: site.fetch, log: createLogger() });
const lines = () => site.docs("Additional Salary").map((line) => [line.amount, line.docstatus]);
/** The nth write meets this, and, for `thenDown`, every call after it is lost. */
const atWrite = (nth: number, fate: Fate, thenDown = false) => {
  let writes = 0;
  let isDown = false;
  site.fates((method) => {
    if (isDown) return "lost";
    if (method !== "GET") writes += 1;
    if (method === "GET" || writes !== nth) return "answered";
    isDown = thenDown;
    return fate;
  });
};

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  site = frappePayrollSite();
  site.employee(WHO);
});

describe("a line of pay", () => {
  it("is replaced at another amount, left at the same one, and never doubled by a draft beside it", async () => {
    expect(await hr().sendPayLine({ ...LINE, amount: 800 })).toBe("sent");
    expect(await hr().sendPayLine(LINE)).toBe("sent");
    site.put("Additional Salary", { employee: WHO, mm_console_ref: LINE.marker, amount: 1000 });
    expect(await hr().payLine(WHO, LINE.marker)).toBe(1000);
    expect(await hr().sendPayLine(LINE)).toBe("same");
    expect(lines()).toEqual([
      [800, 2],
      [1000, 1],
    ]);
  });

  it("whose answer was lost after it went is sent; one that did not go is refused, and goes when sent again", async () => {
    atWrite(2, "lost after");
    expect(await hr().sendPayLine(LINE)).toBe("sent");
    atWrite(3, "lost");
    await expect(hr().sendPayLine({ ...LINE, amount: 900 })).rejects.toMatchObject({ reason: "unavailable" });
    site.fates(() => "answered");
    expect(await hr().payLine(WHO, LINE.marker)).toBeNull();
    expect(await hr().sendPayLine({ ...LINE, amount: 900 })).toBe("sent");
    expect(lines().filter(([, state]) => state !== 2)).toEqual([[900, 1]]);
  });

  it("that can't be asked about is unconfirmed, and one nothing was written of is not", async () => {
    atWrite(2, "lost after", true);
    await expect(hr().sendPayLine(LINE)).rejects.toMatchObject({ reason: "unconfirmed" });
    await expect(hr().sendPayLine(LINE)).rejects.toMatchObject({ reason: "unavailable" });
    atWrite(1, "lost after", true);
    await expect(hr().withdrawPayLine(WHO, LINE.marker)).rejects.toMatchObject({ reason: "unconfirmed" });
    atWrite(0, "answered");
    expect(await hr().withdrawPayLine(WHO, LINE.marker)).toBe("none");
  });

  it("is not written by a run held up too long", async () => {
    await expect(hr().sendPayLine(LINE, () => false)).rejects.toMatchObject({ reason: "unavailable" });
    expect(lines()).toEqual([]);
  });

  it("for a holiday takes the place of one under another marker of the same month", async () => {
    const holiday = { ...LINE, component: "Holiday pay" as const };
    await hr().sendPayLine({ ...holiday, marker: `holiday-pay:${WHO}:2026-12` });
    await hr().sendPayLine({ ...holiday, marker: `holiday-pay:${WHO}:2026-10` });
    expect(await hr().sendPayLine({ ...holiday, amount: 1200, marker: "holiday-pay:t1:2026-12" })).toBe("sent");
    expect(lines().filter(([, state]) => state === 1)).toEqual([
      [1000, 1],
      [1200, 1],
    ]);
  });
});

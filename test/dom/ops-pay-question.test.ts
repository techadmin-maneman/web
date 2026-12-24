// Send to payroll on Money's Technician pay (apps/ops/src/technician-pay/PayStatement.tsx): the question asks over the
// month as it stands when it opens, keeps its figures while people payroll refused are sent again, and says when the
// month cannot be read; and the page never shows one month's pay under another's name. Every name is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TechnicianPay } from "../../apps/ops/src/api.ts";
import { states } from "../../apps/ops/src/content/common.ts";
import { technicianPay } from "../../apps/ops/src/content/technician-pay.ts";
import { PageHead } from "../../apps/ops/src/frame/PageHead.tsx";
import { PayStatement } from "../../apps/ops/src/technician-pay/PayStatement.tsx";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

const copy = technicianPay.statement;
const AUGUST = copy.monthName("2026-08");

const PAY: TechnicianPay = {
  today: "2026-09-21",
  kinds: ["service"],
  cities: ["Delhi"],
  max_amount: 10_000_000,
  grades: [],
  technicians: [],
  rates: [],
  rate_history: [],
  grade_history: [],
};
const SENT = {
  sent_at: "2026-09-01T00:42:00.000Z",
  sent_by: "finance@maneman.test",
  lines_sent: 1,
  without_rate: [],
  not_in_frappe: [],
  refused: 0,
};
const statement = (month: string, amount: number, payroll: typeof SENT | null = null) => ({
  month,
  lines: [
    {
      technician_id: "t1",
      technician: "Test technician One",
      city: "Delhi",
      kind: "service",
      visits: 10,
      rate: amount / 10,
      amount,
    },
  ],
  payroll,
});
const unavailable = () => Response.json({ error: { code: "unavailable", request_id: "r-1" } }, { status: 503 });

let page: HTMLDivElement;
let actions: HTMLDivElement;
let root: Root;
/** What reading a month answers, set anew as a test goes. */
let read: (month: string) => Response | Promise<Response>;
let refused: number;
/** Reads held out, let go as a test ends: the client gives one asked for again while it is out the same answer. */
let held: ((answer: Response) => void)[];
const out = () =>
  new Promise<Response>((done) => {
    held.push(done);
  });

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  Reflect.set(Element.prototype, "scrollIntoView", () => undefined);
  openDialogsAsJsdomCan();
  refused = 0;
  held = [];
  read = (month) => Response.json(statement(month, 100_000));
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url) => {
      const address = new URL(url, "https://ops.maneman.test");
      if (address.pathname === "/api/technician-pay/statement")
        return Promise.resolve(read(address.searchParams.get("month") ?? ""));
      if (address.pathname === "/api/technician-pay/send-to-payroll") return Response.json({ ...SENT, refused });
      return unavailable();
    }),
  );
  page = document.createElement("div");
  actions = document.createElement("div");
  document.body.append(page, actions);
  root = createRoot(page);
});

afterEach(async () => {
  act(() => {
    root.unmount();
  });
  for (const letGo of held) letGo(Response.json(statement("2026-08", 100_000)));
  await answered();
  page.remove();
  actions.remove();
  vi.unstubAllGlobals();
});

async function show() {
  const nothing = () => undefined;
  const head = { setSub: nothing, setOver: nothing, setRecord: nothing, setHeading: nothing, setRecordHead: nothing };
  act(() => {
    root.render(
      createElement(
        PageHead.Provider,
        { value: { ...head, actions, aside: null } },
        createElement(PayStatement, { pay: PAY }),
      ),
    );
  });
  await answered();
}
const button = (words: string) =>
  [...document.body.querySelectorAll("button")].find((each) => each.textContent.trim() === words);
const press = async (words: string) => {
  const found = button(words);
  if (found === undefined) throw new Error(`No button reads "${words}"`);
  await act(async () => {
    found.click();
    await answered();
  });
  await answered();
};
const asking = () => document.body.querySelector("dialog")?.textContent ?? "";
const covers = (rupees: string) => copy.payroll.covers(copy.totalOf(1), rupees);
const sendButton = () => button(copy.payroll.sendMonth(AUGUST));

describe("the question before a month's pay is sent", () => {
  it("asks over the month as it stands when it opens, and waits for it", async () => {
    await show();
    read = out;
    await press(copy.payroll.send);
    expect(asking()).not.toContain(covers("Rs. 1,000"));
    expect(sendButton()?.disabled).toBe(true);

    await act(async () => {
      for (const come of held) come(Response.json(statement("2026-08", 900_000)));
      await answered();
    });
    expect(asking()).toContain(covers("Rs. 9,000"));
    expect(sendButton()?.disabled).toBe(false);
    // The page beneath it reads the same.
    expect(page.textContent).toContain("Rs. 9,000");
    expect(page.textContent).not.toContain("Rs. 1,000");
  });

  it.each([
    ["is out", () => out()],
    ["fails", unavailable],
  ])("keeps its figures and its button, to send again, while the read after a refusal %s", async (_how, after) => {
    await show();
    await press(copy.payroll.send);
    refused = 2;
    read = after;
    await press(copy.payroll.sendMonth(AUGUST));
    expect(asking()).toContain(copy.payroll.refused(2));
    expect(asking()).toContain(covers("Rs. 1,000"));
    expect(sendButton()?.disabled).toBe(false);
  });

  it("says the month could not be read and sends nothing, until Try again brings it", async () => {
    await show();
    read = unavailable;
    await press(copy.payroll.send);
    expect(asking()).toContain(states.failed);
    expect(sendButton()?.disabled).toBe(true);

    read = (month) => Response.json(statement(month, 100_000));
    await press(states.retry);
    expect(asking()).toContain(covers("Rs. 1,000"));
    expect(sendButton()?.disabled).toBe(false);
  });
});

it("never shows a month's pay, or that it was sent, under the month picked after it", async () => {
  read = (month) => (month === "2026-08" ? Response.json(statement(month, 100_000, SENT)) : out());
  await show();
  const sent = copy.payroll.sent(SENT.sent_at, SENT.sent_by);
  expect(page.textContent).toContain("Rs. 1,000");
  expect(page.textContent).toContain(sent);

  const month = page.querySelector("select");
  await act(async () => {
    if (month !== null) month.value = "2026-07";
    month?.dispatchEvent(new Event("change", { bubbles: true }));
    await answered();
  });
  expect(page.textContent).toContain(states.loading);
  expect(page.textContent).not.toContain("Rs. 1,000");
  expect(page.textContent).not.toContain(sent);
});

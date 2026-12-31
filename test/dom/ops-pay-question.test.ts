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
/** What a send of the month would come to, as the API works it out: never the table's own sum. */
const toSend = (month: string, total: number, more: object = {}) => ({
  month,
  people: 1,
  total,
  holiday_pay: 0,
  expenses: 0,
  without_rate: [],
  not_in_frappe: [],
  unread: 0,
  expenses_unread: false,
  ...more,
});
const refusal = (status: number, code: string) => Response.json({ error: { code, request_id: "r-1" } }, { status });
const unavailable = () => Response.json({ error: { code: "unavailable", request_id: "r-1" } }, { status: 503 });

let page: HTMLDivElement;
let actions: HTMLDivElement;
let root: Root;
/** What reading a month answers, set anew as a test goes. */
let read: (month: string) => Response | Promise<Response>;
/** What the question's own read answers, and what a send does. */
let ask: (month: string) => Response | Promise<Response>;
let answerSend: () => Response | Promise<Response>;
let sends: number;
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
  sends = 0;
  ask = (month) => Response.json(toSend(month, 100_000));
  answerSend = () => Response.json({ ...SENT, refused, refused_only: refused, unread: 0, expenses_unread: false });
  read = (month) => Response.json(statement(month, 100_000));
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url) => {
      const address = new URL(url, "https://ops.maneman.test");
      if (address.pathname === "/api/technician-pay/statement")
        return Promise.resolve(read(address.searchParams.get("month") ?? ""));
      if (address.pathname === "/api/technician-pay/payroll")
        return Promise.resolve(ask(address.searchParams.get("month") ?? ""));
      if (address.pathname === "/api/technician-pay/send-to-payroll") {
        sends += 1;
        return Promise.resolve(answerSend());
      }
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
  for (const letGo of held) letGo(unavailable());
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
const covers = (rupees: string, people = 1) => copy.payroll.covers(people, rupees);
const sendButton = () => button(copy.payroll.sendMonth(AUGUST));

describe("the question before a month's pay is sent", () => {
  it("asks over the month as it stands when it opens, and waits for it", async () => {
    await show();
    ask = out;
    read = (month) => Response.json(statement(month, 900_000));
    await press(copy.payroll.send);
    expect(asking()).not.toContain(covers("Rs. 1,000"));
    expect(sendButton()?.disabled).toBe(true);

    await act(async () => {
      for (const come of held.splice(0)) come(Response.json(toSend("2026-08", 900_000)));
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
    ask = after;
    await press(copy.payroll.sendMonth(AUGUST));
    expect(asking()).toContain(copy.payroll.refused(2));
    expect(asking()).toContain(covers("Rs. 1,000"));
    expect(sendButton()?.disabled).toBe(false);
  });

  it("says the month could not be read and sends nothing, until Try again brings it", async () => {
    await show();
    ask = unavailable;
    await press(copy.payroll.send);
    expect(asking()).toContain(states.failed);
    expect(sendButton()?.disabled).toBe(true);

    ask = (month) => Response.json(toSend(month, 100_000));
    await press(states.retry);
    expect(asking()).toContain(covers("Rs. 1,000"));
    expect(sendButton()?.disabled).toBe(false);
  });

  it("asks over what goes, not the table's sum: its holiday pay and expenses, and who is left out", async () => {
    await show();
    const more = {
      people: 3,
      holiday_pay: 80_000,
      expenses: 32_050,
      without_rate: ["Test Two"],
      not_in_frappe: ["Test Three"],
    };
    ask = (month) => Response.json(toSend(month, 712_050, more));
    await press(copy.payroll.send);
    expect(asking()).toContain(covers("Rs. 7,120.50", 3));
    expect(asking()).toContain(copy.payroll.includes("Rs. 800", "Rs. 320.50"));
    expect(asking()).toContain(copy.payroll.withoutRate(["Test Two"]));
    expect(asking()).toContain(copy.payroll.notInFrappe(["Test Three"]));
  });

  it("says who could not be read, and still sends the rest", async () => {
    await show();
    ask = (month) => Response.json(toSend(month, 100_000, { unread: 1, expenses_unread: true }));
    answerSend = () => Response.json({ ...SENT, refused: 2, refused_only: 0, unread: 1, expenses_unread: true });
    await press(copy.payroll.send);
    expect(asking()).toContain(copy.payroll.unread(1));
    expect(asking()).toContain(copy.payroll.expensesUnread);
    expect(sendButton()?.disabled).toBe(false);
    await press(copy.payroll.sendMonth(AUGUST));
    expect(sends).toBe(1);
    // Nobody was refused, so nobody is said to be; and the month is not said to have gone whole.
    expect(asking()).not.toContain("refused");
    expect(document.body.textContent).not.toContain(copy.payroll.sentNow);
  });

  it("says whom payroll refused and whom it could not read, and neither once Try again has read everyone", async () => {
    await show();
    ask = (month) => Response.json(toSend(month, 100_000, { unread: 2 }));
    answerSend = () => Response.json({ ...SENT, refused: 3, refused_only: 1, unread: 2, expenses_unread: false });
    await press(copy.payroll.send);
    await press(copy.payroll.sendMonth(AUGUST));
    expect(asking()).toContain(copy.payroll.refused(1));
    expect(asking().split(copy.payroll.unread(2)), "said once").toHaveLength(2);

    // Everyone read since: nothing of the send before stands over the new figures.
    ask = (month) => Response.json(toSend(month, 300_000));
    await press(states.retry);
    expect(asking()).toContain(covers("Rs. 3,000"));
    expect(asking()).not.toContain(copy.payroll.unread(2));
    expect(asking()).not.toContain(copy.payroll.refused(1));

    // Read again by itself after a send, with everyone in it: only who was refused is still said.
    await press(copy.payroll.sendMonth(AUGUST));
    expect(asking()).toContain(copy.payroll.refused(1));
    expect(asking()).not.toContain(copy.payroll.unread(2));
  });

  it("reads the figures again where they have moved, and stays open over the new ones", async () => {
    await show();
    await press(copy.payroll.send);
    answerSend = () => refusal(409, "pay_changed");
    ask = unavailable;
    await press(copy.payroll.sendMonth(AUGUST));
    expect(asking()).toContain(technicianPay.errors.pay_changed);
    // The old figures never stand under it, where the new ones cannot be read either.
    expect(asking()).not.toContain(covers("Rs. 1,000"));
    expect(sendButton()?.disabled).toBe(true);
    // Pressed, Try again takes the words away though the read fails once more.
    await press(states.retry);
    expect(asking()).toContain(states.failed);
    expect(asking()).not.toContain(technicianPay.errors.pay_changed);
    ask = (month) => Response.json(toSend(month, 150_000));
    await press(states.retry);
    await press(copy.payroll.sendMonth(AUGUST));
    expect(asking()).toContain(technicianPay.errors.pay_changed);
    expect(asking()).toContain(covers("Rs. 1,500"));
    expect(sendButton()?.disabled).toBe(false);
  });

  it("says a send still running is, and never that it didn't work", async () => {
    await show();
    await press(copy.payroll.send);
    answerSend = () => refusal(409, "idempotency_in_progress");
    await press(copy.payroll.sendMonth(AUGUST));
    expect(asking()).toContain(technicianPay.errors.in_progress);
    expect(asking()).not.toContain(technicianPay.errors.unknown);
  });

  it("says where payroll is not connected, with nothing to send", async () => {
    await show();
    ask = () => refusal(503, "hr_off");
    await press(copy.payroll.send);
    expect(asking()).toContain(technicianPay.errors.hr_off);
    expect(sendButton()?.disabled).toBe(true);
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
  expect(actions.querySelector('[aria-busy="true"]')?.textContent).toContain(copy.download);
  expect(page.textContent).not.toContain("Rs. 1,000");
  expect(page.textContent).not.toContain(sent);
});

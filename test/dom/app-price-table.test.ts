// The rows a price is made of (apps/app/src/booking/PriceTable.tsx): their order, and that each is read as a name and
// an amount. And the rows of a hair patch asked of the client, from what the API gives
// (apps/app/src/home/FitApprovalPanel.tsx).

import { act, createElement, type ContextType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PriceTable } from "../../apps/app/src/booking/PriceTable.tsx";
import { FitApprovalPanel } from "../../apps/app/src/home/FitApprovalPanel.tsx";
import { SessionContext } from "../../apps/app/src/session.ts";
import { yearInIndia } from "../../packages/web-kit/dates.ts";

vi.mock("../../apps/app/src/api.ts", async (real) => ({
  ...(await real<object>()),
  api: { removeFitCode: () => Promise.resolve({ ok: true, status: 204 }) },
}));

let page: HTMLDivElement;
let root: Root;

beforeEach(() => {
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
});

const draw = (props: Parameters<typeof PriceTable>[0]) => {
  act(() => {
    root.render(createElement(PriceTable, props));
  });
};

const PARTS = [
  { key: "patch", name: "Hair patch", amount: 2_300_000 },
  { key: "visit", name: "Service visit", amount: 200_000 },
];
const code = (applied: { code: string; amount: number } | null) => ({
  applied,
  typing: false,
  removing: false,
  held: false,
  onAdd: vi.fn(),
  onRemove: vi.fn(),
});

/** Its words, a space that keeps two of them on one line read as any other. */
const words = (cell: Element | null) => cell?.textContent.replaceAll("\u00a0", " ");

/** Each row's name and its amount, a header and a cell of the table named "Price", which say so themselves. */
const read = () =>
  [...page.querySelectorAll('[role="table"][aria-label="Price"] > [role="row"]')].map((row) => [
    words(row.querySelector('[role="rowheader"]')),
    words(row.querySelector('[role="cell"]')),
  ]);

it("lists the parts, the way to add a code, and the total last", () => {
  draw({ rows: PARTS, code: code(null), total: 2_500_000 });
  expect(read()).toEqual([
    ["Hair patch", "Rs. 23,000"],
    ["Service visit", "Rs. 2,000"],
    ["Discount code", "Add"],
    ["Total, including GST", "Rs. 25,000"],
  ]);
});

it("takes the code off above the total, and the advance beneath it, down to what is left", () => {
  const rows = [...PARTS, { key: "dye", name: "Dye", amount: 80_000 }];
  const after = [{ key: "advance", name: "Advance paid 20 Nov", amount: -500_000 }];
  const applied = code({ code: "TENOFF", amount: -100_000 });
  draw({ rows, code: applied, total: 2_480_000, after, toPay: 1_980_000 });
  expect(read().slice(2)).toEqual([
    ["Dye", "Rs. 800"],
    ["TENOFF", "−Rs. 1,000"],
    ["Total, including GST", "Rs. 24,800"],
    ["Advance paid 20 Nov", "−Rs. 5,000"],
    ["To pay now", "Rs. 19,800"],
  ]);
  act(() => {
    page.querySelector<HTMLButtonElement>('button[aria-label="Remove code"]')?.click();
  });
  expect(applied.onRemove).toHaveBeenCalledOnce();
});

const price = (amount: number) => ({ amount, amount_ex_gst: amount, gst_percent: 0 });
/** The panel over an approval of Rs. 25,800 with a dye, less Rs. 1,000 for its code, and `advance` paid on 20 November. */
const ask = (advance: number) => {
  const fit_approval = {
    ...{ state: "asked", asks: 1, product: "natural", product_name: "Mane Man Natural", parts: null, code: "TENOFF" },
    ...{ price: price(2_480_000), list_price: price(2_580_000) },
    list_parts: { hair_system: price(2_300_000), service_visit: price(200_000) },
    add_ons: [{ code: "dye", name: "Dye", price: price(80_000), list_price: price(80_000) }],
    ...{ advance, advance_paid_on: `${String(yearInIndia(Date.now()))}-11-20` },
  };
  const session = { me: {}, refresh: vi.fn() } as unknown as ContextType<typeof SessionContext>;
  const visit = { id: "v1", type: "first_fit", fit_approval } as never;
  act(() => {
    root.render(
      createElement(
        SessionContext,
        { value: session },
        createElement(FitApprovalPanel, { visit, technician: "Imran" }),
      ),
    );
  });
};
const buttons = () => [...page.querySelectorAll("button")].map(words);

it("adds a hair patch up from the API's own figures, down to what its button asks", async () => {
  ask(500_000);
  expect(read()).toEqual([
    ["Hair patch", "Rs. 23,000"],
    ["Service visit", "Rs. 2,000"],
    ["Dye", "Rs. 800"],
    ["TENOFF", "−Rs. 1,000"],
    ["Total, including GST", "Rs. 24,800"],
    ["Advance paid 20 Nov", "−Rs. 5,000"],
    ["To pay now", "Rs. 19,800"],
  ]);
  expect(buttons()).toContain("Approve and pay Rs. 19,800");
  await act(async () => {
    page.querySelector<HTMLButtonElement>('button[aria-label="Remove code"]')?.click();
    await Promise.resolve();
  });
  // Taken off, the parts and the advance stay as they were.
  expect(read().slice(2)).toEqual([
    ["Dye", "Rs. 800"],
    ["Discount code", "Add"],
    ["Total, including GST", "Rs. 25,800"],
    ["Advance paid 20 Nov", "−Rs. 5,000"],
    ["To pay now", "Rs. 20,800"],
  ]);
});

it("asks for nothing where the advance is more than the total", () => {
  ask(3_000_000);
  expect(read().slice(-3)).toEqual([
    ["Total, including GST", "Rs. 24,800"],
    ["Advance paid 20 Nov", "−Rs. 30,000"],
    ["To pay now", "Rs. 0"],
  ]);
  expect(buttons()).toContain("Approve");
});

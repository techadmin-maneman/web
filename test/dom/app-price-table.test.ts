// The rows a price is made of (apps/app/src/booking/PriceTable.tsx): their order, and that each is read as a name and
// an amount.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PriceTable } from "../../apps/app/src/booking/PriceTable.tsx";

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
  removing: false,
  held: false,
  onAdd: vi.fn(),
  onRemove: vi.fn(),
});

/** Each row's name and its amount, a header and a cell of the table named "Price", which say so themselves. */
const read = () =>
  [...page.querySelectorAll('table[aria-label="Price"] tr[role="row"]')].map((row) => [
    row.querySelector('th[role="rowheader"][scope="row"]')?.textContent,
    row.querySelector('td[role="cell"]')?.textContent,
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

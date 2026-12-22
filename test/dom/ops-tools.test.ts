// Inventory › Tools' table (apps/ops/src/tools/ToolTable.tsx; docs/decisions/0378-tools-and-kits.md): a row a kind of
// tool, summing every piece that matches however many there are; a sort orders the kinds, on a phone too; and what
// narrows the pieces narrows the kinds with them. Every name is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToolTable } from "../../apps/ops/src/tools/ToolTable.tsx";
import type { Tool } from "../../apps/ops/src/tools/tools-api.ts";
import { tools as copy } from "../../apps/ops/src/content/tools.ts";
import { tables } from "../../packages/ui/words.ts";
import { plain } from "../node/front-ends/plain-text.ts";

const HUB = { id: "hub", kind: "hub", name: "North hub" } as const;
const KIT = { id: "t-1", kind: "kit", name: "Imran Qureshi" } as const;

const tool = (number: number, name: string, more: Partial<Tool> = {}): Tool => ({
  id: `unit-${String(number)}`,
  label: `T-${String(number).padStart(4, "0")}`,
  code: name.toLowerCase(),
  name,
  status: "spare",
  place: HUB,
  bought_on: "2026-09-02",
  cost: 1_00_000,
  moved_at: "2026-09-04T06:00:00.000Z",
  ...more,
});

/** Sixty scissors, more than a table shows at once, and two clippers, one of them with a technician. */
const TOOLS: readonly Tool[] = [
  ...Array.from({ length: 60 }, (_, at) => tool(at + 1, "Scissors")),
  tool(61, "Clipper", { cost: 6_00_000, status: "in_use", place: KIT }),
  tool(62, "Clipper", { cost: 6_00_000 }),
];

let page: HTMLDivElement;
let root: Root;

beforeEach(() => {
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
});

function draw(rows: readonly Tool[], phone = false): void {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: phone && query.includes("max-width"),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  act(() => {
    root.render(createElement(ToolTable, { id: "tools", rows, onOpen: () => undefined }));
  });
}

const texts = (selector: string) => plain([...page.querySelectorAll(selector)].map((each) => each.textContent));
const kinds = () => texts("[aria-expanded]");
const select = (label: string, value: string) => {
  const named = [...page.querySelectorAll("label")].find((each) => each.textContent.startsWith(label));
  const box = document.getElementById(named?.htmlFor ?? "") as HTMLSelectElement;
  act(() => {
    box.value = value;
    box.dispatchEvent(new Event("change", { bubbles: true }));
  });
};

describe("Tools' table", () => {
  it("sums every piece of a kind, past the fifty a table shows at once", () => {
    draw(TOOLS);
    expect(texts("tbody tr")).toEqual([
      "Clipper22 places1 in use · 1 spareRs. 12,000",
      "Scissors60North hub60 spareRs. 60,000",
    ]);
    expect(texts("tfoot td, tfoot th")).toEqual(["Total", "62", "", "", "", "Rs. 72,000"]);
  });

  it("narrows the pieces to a place, summing only those there", () => {
    draw(TOOLS);
    select(copy.columns.where, KIT.name);
    expect(texts("tbody tr")).toEqual(["Clipper1Imran Qureshi1 in useRs. 6,000"]);
    expect(page.textContent).toContain(tables.count(1, 62));
  });

  it("says nothing matches where a search or a choice leaves no piece", () => {
    draw(TOOLS);
    select(copy.columns.tool, "Scissors");
    select(copy.columns.where, KIT.name);
    expect(kinds()).toEqual([]);
    expect(page.textContent).toContain(tables.none);
  });

  it("orders the kinds by what a phone's list is sorted by", () => {
    draw(TOOLS, true);
    const named = () => kinds().map((each) => /^[A-Z][a-z]+/.exec(each)?.[0]);
    expect(named()).toEqual(["Clipper", "Scissors"]);
    select(tables.sortBy, "1:descending");
    expect(named()).toEqual(["Scissors", "Clipper"]);
  });

  it("breaks the line of how they stand between counts, never inside one", () => {
    expect(copy.standing([{ status: "on_its_way", count: 1 }])).toBe("1\u00a0on\u00a0its\u00a0way");
  });

  it("shows no cost to someone who sees none", () => {
    draw(TOOLS.map((each) => ({ ...each, cost: null })));
    expect(page.textContent).not.toContain("Rs.");
    expect(texts("thead th")).not.toContain(copy.columns.cost);
  });
});

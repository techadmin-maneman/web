// A long table's period and its total row (packages/ui/TableTools.tsx): the total is of every row that matches, those
// past the page too, its name standing across the columns that add nothing up; a period keeps the rows whose day is in
// it; Clear takes both off, the keyboard kept by the table. Where the page asks the API for the period's rows, the bar counts none of them.

import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Table } from "../../packages/ui/Table.tsx";
import { ListTotal, Narrowing, SortHeads, TableEnd, TableTotal } from "../../packages/ui/TableTools.tsx";
import { ANY_DAY, useTableView, type Column } from "../../packages/ui/useTableView.ts";
import { renderHook } from "./render-hook.ts";

interface Entry {
  readonly id: number;
  readonly day: string | null;
  readonly amount: number;
}

const sum = (rows: readonly Entry[]) => String(rows.reduce((total, row) => total + row.amount, 0));
const COLUMNS: readonly Column<Entry>[] = [
  { label: "Day", sort: (row) => row.day ?? "", day: (row) => row.day },
  { label: "Note" },
  { label: "Amount", sort: (row) => row.amount, figure: true, total: sum },
  { label: "Refunded", figure: true, givesWay: "first", total: () => "0" },
];

function Entries({ rows }: { rows: readonly Entry[] }) {
  const view = useTableView(rows, COLUMNS, { page: 2 });
  return createElement(
    "div",
    null,
    createElement(Narrowing<Entry>, { view, label: "Find entries" }),
    createElement(Table, {
      children: [
        createElement(
          "thead",
          { key: "head" },
          createElement("tr", null, createElement("th", null, "Choose"), createElement(SortHeads<Entry>, { view })),
        ),
        createElement(
          "tbody",
          { key: "body" },
          view.shown.map((row) =>
            createElement(
              "tr",
              { key: row.id },
              createElement("td"),
              createElement("th", { scope: "row" }, row.day),
              createElement("td"),
              createElement("td", null, row.amount),
              createElement("td", null, 0),
            ),
          ),
        ),
        createElement(TableTotal<Entry>, { key: "foot", view, before: 1 }),
      ],
    }),
  );
}

const ROWS: readonly Entry[] = [
  { id: 1, day: "2026-12-01", amount: 100 },
  { id: 2, day: "2026-12-05", amount: 20 },
  { id: 3, day: "2026-12-09", amount: 3 },
  { id: 4, day: null, amount: 4000 },
];

let page: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  act(() => {
    root.render(createElement(Entries, { rows: ROWS }));
  });
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
});

const foot = () => [...page.querySelectorAll("tfoot :is(th, td)")].map((cell) => cell.textContent);
const clear = () => [...page.querySelectorAll("button")].find((button) => button.textContent === "Clear");
const choose = (label: string, day: string) => {
  const box = page.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
  if (box === null) throw new Error(`no box called ${label}`);
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box, day);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

describe("a table's total row", () => {
  it("adds up every row that matches, those past the page too", () => {
    expect(page.querySelectorAll("tbody tr")).toHaveLength(2);
    expect(foot()).toEqual(["", "Total", "4123Refunded: 0", "0"]);
  });

  it("stands its name across the columns that add nothing up", () => {
    const spans = [...page.querySelectorAll<HTMLTableCellElement>("tfoot :is(th, td)")].map((cell) => cell.colSpan);
    expect(spans).toEqual([1, 2, 1, 1]);
  });

  it("names each figure by its column, for a phone's card", () => {
    const named = [...page.querySelectorAll<HTMLElement>("tfoot :is(th, td)")].map((cell) => cell.dataset.label);
    expect(named).toEqual(["Choose", "Day", "Amount", "Refunded"]);
  });

  it("follows the period, and leaves out a row with no day", () => {
    choose("From", "2026-12-02");
    expect(foot()[2]).toBe("23Refunded: 0");
    choose("To", "2026-12-05");
    expect(foot()[2]).toBe("20Refunded: 0");
    expect(page.textContent).toContain("1 of 4");
  });

  it("goes where nothing matches, and Clear brings every row back", () => {
    choose("From", "2027-01-01");
    expect(page.querySelector("tfoot")).toBeNull();
    act(() => {
      clear()?.click();
    });
    expect(foot()[2]).toBe("4123Refunded: 0");
  });
});

// Clear goes with what it took off: from the keyboard, the focus went to the page's top with it.
describe("Clear", () => {
  it("leaves the keyboard on the row's first box", () => {
    choose("From", "2026-12-02");
    act(() => {
      clear()?.focus();
      clear()?.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 }));
    });
    expect(clear()).toBeUndefined();
    expect(document.activeElement?.getAttribute("aria-label")).toBe("From");
  });

  it("moves nothing for a finger, which would open a phone's own keyboard", () => {
    choose("From", "2026-12-02");
    act(() => {
      clear()?.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    });
    expect(clear()).toBeUndefined();
    expect(document.activeElement).toBe(document.body);
  });
});

describe("a total where its column's values stand", () => {
  const total = () => "7";
  const folding: readonly Column<Entry>[] = [
    { label: "Partner" },
    { label: "Fits", figure: true, total },
    { label: "Paid", figure: true, total, givesWay: "second", under: "Partner" },
    { label: "Owed", figure: true, total, givesWay: "first" },
  ];
  function Folding() {
    const view = useTableView(ROWS, folding, {});
    return createElement(Table, null, createElement(TableTotal<Entry>, { view }));
  }

  it("goes beneath the column named, or else the one before its own", () => {
    act(() => {
      root.render(createElement(Folding));
    });
    expect(foot()).toEqual(["TotalPaid: 7", "7", "7Owed: 7", "7"]);
  });
});

describe("the total beneath a phone's list", () => {
  function Listed({ rows, columns }: { rows: readonly Entry[]; columns: readonly Column<Entry>[] }) {
    return createElement(ListTotal<Entry>, { view: useTableView(rows, columns, { page: 2 }) });
  }
  const listed = (rows: readonly Entry[], columns = COLUMNS) => {
    act(() => {
      root.render(createElement(Listed, { key: String(rows.length + columns.length), rows, columns }));
    });
  };

  it("gives each column that adds up, by its name, over every row that matches", () => {
    listed(ROWS);
    const named = [...page.querySelectorAll<HTMLElement>("tfoot td")].map((cell) => cell.dataset.label);
    expect(named).toEqual(["Amount", "Refunded"]);
    expect(page.querySelector("tfoot td")?.textContent).toContain("4123");
    expect(page.querySelector("tbody")).toBeNull();
  });

  it("is not drawn where nothing matches, or no column adds up", () => {
    listed([]);
    expect(page.textContent).toBe("");
    listed(ROWS, COLUMNS.slice(0, 2));
    expect(page.textContent).toBe("");
  });
});

describe("a column's list of values", () => {
  it("keeps the one chosen though the rows, read again, no longer hold it", () => {
    const columns: readonly Column<Entry>[] = [{ label: "Day", choice: (row) => row.day ?? "" }];
    const hook = renderHook((rows: readonly Entry[]) => useTableView(rows, columns), ROWS);
    act(() => {
      hook.current().choose(0, "2026-12-09");
    });
    hook.rerender(ROWS.slice(0, 2));
    expect(hook.current().options(0)).toEqual(["2026-12-01", "2026-12-05", "2026-12-09"]);
    expect(hook.current().matching).toBe(0);
    hook.unmount();
  });
});

describe("a period the API is asked for", () => {
  /** The page keeps the period, and is given only its rows. */
  function Asked({ answer }: { answer: readonly Entry[] }) {
    const [chosen, choose] = useState(ANY_DAY);
    const view = useTableView(answer, COLUMNS, { period: { chosen, choose }, search: (row) => String(row.amount) });
    return createElement(
      "div",
      null,
      createElement(Narrowing<Entry>, { view, label: "Find entries" }),
      createElement(TableEnd<Entry>, { view, empty: "No entries yet." }),
    );
  }

  const answered = (answer: readonly Entry[]) => {
    act(() => {
      root.render(createElement(Asked, { answer }));
    });
  };

  it("counts nothing of rows that are all of the period, until a search leaves some out", () => {
    answered(ROWS);
    choose("From", "2026-12-01");
    answered(ROWS.slice(0, 3));
    expect(page.textContent).not.toContain("of 3");
    const search = page.querySelector<HTMLInputElement>('input[type="search"]');
    act(() => {
      if (search !== null) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(search, "20");
      }
      search?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(page.textContent).toContain("1 of 3");
  });

  it("says nothing matches where the period has none, not that there are none at all", () => {
    answered([]);
    expect(page.textContent).toContain("No entries yet.");
    choose("From", "2027-01-01");
    expect(page.textContent).not.toContain("No entries yet.");
    expect(page.textContent).toContain("Nothing matches");
  });
});

// A table's sort (packages/ui/useTableView.ts) kept on its column by the column's head, so a column that arrives before
// it later, as a roster's Grade does once grades are read, leaves the rows sorted by the column chosen; and the rows a
// period keeps, by their day or the days they cover.

import { describe, expect, it } from "vitest";
import { fallsWithin, keptBy, sortedOn, type Column } from "../../../packages/ui/useTableView.ts";

type Row = { readonly name: string; readonly jobs: number; readonly grade: string };

const name: Column<Row> = { label: "Name", sort: (row) => row.name };
const grade: Column<Row> = { label: "Grade", sort: (row) => row.grade };
const jobs: Column<Row> = { label: "Jobs", sort: (row) => row.jobs };

describe("a table's sort", () => {
  it("stays on its column when another arrives before it", () => {
    const kept = keptBy({ column: 1, direction: "descending" }, [name, jobs]);
    expect(sortedOn(kept, [name, grade, jobs])).toEqual({ column: 2, direction: "descending" });
  });

  it("keeps its place where no column has its head any more", () => {
    const kept = keptBy({ column: 1, direction: "ascending" }, [name, grade, jobs]);
    expect(sortedOn(kept, [name, jobs])).toEqual({ column: 1, direction: "ascending" });
  });

  it("is none until a column is chosen", () => {
    expect(sortedOn(keptBy(null, [name, jobs]), [name, jobs])).toBeNull();
  });
});

describe("a table's period", () => {
  const week = { from: "2026-12-01", to: "2026-12-07" };

  it("keeps a row on its first day, its last, and between", () => {
    expect(["2026-12-01", "2026-12-04", "2026-12-07"].map((day) => fallsWithin(day, week))).toEqual([true, true, true]);
    expect(["2026-11-30", "2026-12-08"].map((day) => fallsWithin(day, week))).toEqual([false, false]);
  });

  it("is open at an end not chosen", () => {
    expect(fallsWithin("2020-01-01", { from: "", to: "2026-12-07" })).toBe(true);
    expect(fallsWithin("2030-01-01", { from: "2026-12-01", to: "" })).toBe(true);
  });

  it("keeps a row covering days of which any is in it, as spend for a whole month", () => {
    expect(fallsWithin(["2026-12-01", "2026-12-31"], { from: "2026-12-10", to: "2026-12-12" })).toBe(true);
    expect(fallsWithin(["2026-11-01", "2026-11-30"], week)).toBe(false);
  });

  it("leaves out a row with no day once either end is chosen, and only then", () => {
    expect(fallsWithin(null, { from: "", to: "" })).toBe(true);
    expect(fallsWithin(null, { from: "2026-12-01", to: "" })).toBe(false);
  });
});

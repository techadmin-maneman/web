// A table's sort (packages/ui/useTableView.ts) kept on its column by the column's head, so a column that arrives before
// it later, as a roster's Grade does once grades are read, leaves the rows sorted by the column chosen.

import { describe, expect, it } from "vitest";
import { keptBy, sortedOn, type Column } from "../../../packages/ui/useTableView.ts";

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

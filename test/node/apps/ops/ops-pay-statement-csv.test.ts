// The file Technician pay hands payroll (apps/ops/src/technician-pay/pay-statement-csv.ts): a row a line, its amounts
// plain rupees a spreadsheet adds, and nothing where no rate was in force.

import { describe, expect, it } from "vitest";
import { statementCsv } from "../../../../apps/ops/src/technician-pay/pay-statement-csv.ts";

type Line = Parameters<typeof statementCsv>[0][number];

const line = (rate: number | null, amount: number | null): Line => ({
  technician_id: "7b0c8e3a-4d5f-4a6b-8c7d-2e3f4a5b6c7d",
  technician: "Imran Qureshi",
  city: "Gurgaon",
  kind: "service",
  visits: 3,
  rate,
  amount,
});

describe("the pay statement's file", () => {
  it("writes each amount in plain rupees, its paise with no zero after them, and none where no rate was in force", () => {
    const rows = statementCsv([line(200000, 600000), line(12350, 37050), line(12345, 37035), line(null, null)])
      .split("\n")
      .slice(0, 5);
    expect(rows.map((row) => row.split(",").slice(3).join())).toEqual([
      "Visits,Rate,Amount",
      "3,2000,6000",
      "3,123.5,370.5",
      "3,123.45,370.35",
      "3,,",
    ]);
  });
});

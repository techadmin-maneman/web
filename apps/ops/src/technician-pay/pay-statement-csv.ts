// The pay statement as payroll reads it (docs/decisions/0122-technician-pay-per-visit.md): one row a line, amounts in
// plain rupees, "2000" or "123.5", which a spreadsheet adds.

import type { components } from "../api-schema.ts";
import { technicianPay } from "../content/technician-pay.ts";
import { csvText } from "../lib/csv.ts";

type Line = components["schemas"]["PayStatement"]["lines"][number];

const copy = technicianPay.statement;

const rupeesOf = (paise: number | null): string => (paise === null ? "" : String(paise / 100));

export function statementCsv(lines: readonly Line[]): string {
  return csvText([
    [...copy.columns],
    ...lines.map((line) => [
      line.technician,
      line.city ?? copy.noCity,
      technicianPay.kinds[line.kind],
      String(line.visits),
      rupeesOf(line.rate),
      rupeesOf(line.amount),
    ]),
  ]);
}

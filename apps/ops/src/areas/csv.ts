// The service-area CSV, read and written in the browser (data/pincodes/README.md, ADR 0061). Pincode, served and
// launch_on must be there: a file without served would switch every pincode off. A row's city and area add a pincode
// we do not hold (ADR 0220); its neighbourhoods, split by semicolons, are set where the file has the column (ADR 0347).
// The splitter is scripts/lib/pincodes.ts's, copied because the console cannot import a node script.

import { csvCell } from "../lib/csv.ts";

/** A row of a simple CSV: commas between fields, a field in double quotes may hold commas. */
function fields(line: string): string[] {
  const out: string[] = [];
  let field = "";
  let quoted = false;
  for (const char of line) {
    if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) {
      out.push(field);
      field = "";
    } else field += char;
  }
  out.push(field);
  return out;
}

export interface CsvRow {
  readonly pincode: string;
  readonly served: boolean;
  readonly launch_on: string | null;
  /** Blank where the file has no such column. */
  readonly city: string;
  readonly area: string;
  /** As the file writes them, split by semicolons; null where the file has no such column, so they stay. */
  readonly neighbourhoods: string | null;
}

const COLUMNS = ["pincode", "served", "launch_on"] as const;
type Column = (typeof COLUMNS)[number] | "city" | "area" | "neighbourhoods";

/** Only the ISO form. Excel likes to save 01-10-2026, and guessing the month is how a launch date goes wrong. */
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** What a spreadsheet writes in a yes-or-no column. A blank is no, as the list we hand out writes it. */
const SERVED_WORDS: Readonly<Record<string, boolean>> = {
  yes: true,
  y: true,
  true: true,
  "1": true,
  no: false,
  n: false,
  false: false,
  "0": false,
  "": false,
};

export type CsvRead =
  | { readonly ok: true; readonly rows: readonly CsvRow[] }
  | { readonly ok: false; readonly reason: "header" }
  | { readonly ok: false; readonly reason: "served" | "date"; readonly pincode: string };

/** The three columns that are ops' own, from a file that may hold any number of others. */
export function readServiceAreaCsv(text: string): CsvRead {
  const [header = "", ...lines] = text.trim().split(/\r?\n/);
  const columns = fields(header).map((name) => name.trim().toLowerCase());
  if (!COLUMNS.every((column) => columns.includes(column))) return { ok: false, reason: "header" };
  const at = (row: readonly string[], name: Column): string => (row[columns.indexOf(name)] ?? "").trim();

  const rows: CsvRow[] = [];
  for (const line of lines) {
    if (line.trim() === "") continue;
    const row = fields(line);
    const pincode = at(row, "pincode");
    if (!/^\d{6}$/.test(pincode)) continue;
    const served = SERVED_WORDS[at(row, "served").toLowerCase()];
    if (served === undefined) return { ok: false, reason: "served", pincode };
    const launch = at(row, "launch_on");
    if (launch !== "" && !ISO_DATE.test(launch)) return { ok: false, reason: "date", pincode };
    rows.push({
      pincode,
      served,
      launch_on: launch === "" ? null : launch,
      city: at(row, "city"),
      area: at(row, "area"),
      neighbourhoods: columns.includes("neighbourhoods") ? at(row, "neighbourhoods") : null,
    });
  }
  return { ok: true, rows };
}

/** The list as it stands, in the shape the file uses, so it can be edited and uploaded back. */
export function serviceAreaCsv(
  pincodes: readonly {
    pincode: string;
    area: string;
    neighbourhoods: readonly string[];
    city: string;
    served: boolean;
    launch_on: string | null;
  }[],
): string {
  const lines = pincodes.map((each) =>
    [
      each.pincode,
      each.city,
      each.area,
      each.neighbourhoods.join("; "),
      each.served ? "yes" : "no",
      each.launch_on ?? "",
    ]
      .map(csvCell)
      .join(","),
  );
  return [["pincode", "city", "area", "neighbourhoods", "served", "launch_on"].join(","), ...lines].join("\n");
}

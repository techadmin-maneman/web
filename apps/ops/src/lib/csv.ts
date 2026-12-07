// The console's CSV files, each cell written so a spreadsheet shows it as the text it is, and a file's line read back
// into its cells. ./save-file.ts hands one to the browser.

/**
 * A cell as a file writes it. One a spreadsheet would run as a formula -- it opens with = + - @, a tab or a carriage
 * return, and is not a plain number such as -1500.00 -- starts with an apostrophe, so it is shown as the text it is.
 * One holding a comma, a quote or a line break is quoted, with its quotes doubled. Words the console keeps whole on a
 * line (@maneman/web-kit/kept-whole) are written with plain spaces.
 */
export function csvCell(cell: string): string {
  const value = cell.replaceAll(" ", " ");
  const safe = /^[=+\-@\t\r]/.test(value) && !/^-\d+(\.\d+)?$/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** Rows of cells as a file's text, a line each. */
export const csvText = (rows: readonly (readonly string[])[]): string =>
  rows.map((row) => row.map(csvCell).join(",")).join("\n");

/** A line of a CSV as its cells, trimmed: commas between them, a cell in double quotes may hold commas and doubled quotes. */
export function csvFields(line: string): string[] {
  const out: string[] = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"' && quoted && line[index + 1] === '"') {
      field += '"';
      index += 1;
    } else if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) {
      out.push(field.trim());
      field = "";
    } else field += char ?? "";
  }
  out.push(field.trim());
  return out;
}

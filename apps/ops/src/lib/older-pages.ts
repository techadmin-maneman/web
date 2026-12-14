// A list read a page at a time, the latest first: older pages are added beneath as they are asked for, and the latest
// is read again in place.

/** The rows shown, and where the page after them starts, null with none. */
export interface Paged<Row> {
  readonly rows: readonly Row[];
  readonly next: string | null;
}

/**
 * The latest page with what was shown beneath it before. New rows push as many off its end: those keep their place, as
 * does each row once, where it is now. With more new than a page holds, what lies between is asked for again.
 */
export function withOlder<Row extends { readonly id: string | number }>(
  latest: Paged<Row>,
  before: Paged<Row> | null,
): Paged<Row> {
  const last = latest.rows.at(-1);
  const at = before?.rows.findIndex((row) => row.id === last?.id) ?? -1;
  if (before === null || at === -1) return latest;
  const held = new Set(latest.rows.map((row) => row.id));
  return { rows: [...latest.rows, ...before.rows.slice(at + 1).filter((row) => !held.has(row.id))], next: before.next };
}

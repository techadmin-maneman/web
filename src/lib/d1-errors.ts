// What a D1 error says, read in one place. D1 gives no codes, only SQLite's and its own words, so these are the only
// readers of an error's message (eslint.config.js holds every other file to that).

/**
 * Whether a write failed on one of this table's unique keys, or on this column's when one is named, as SQLite words
 * it: "UNIQUE constraint failed: t.c".
 */
export const failedUniqueOn = (error: unknown, table: string, column = ""): boolean =>
  error instanceof Error && error.message.includes(`UNIQUE constraint failed: ${table}.${column}`);

/** Whether a write failed because a row still points at the one written: "FOREIGN KEY constraint failed". */
export const failedForeignKey = (error: unknown): boolean =>
  error instanceof Error && error.message.includes("FOREIGN KEY constraint failed");

/** Whether a merge failed because one of the two records no longer stands, as its trigger says (migration 0279). */
export const failedToMerge = (error: unknown): boolean =>
  error instanceof Error && error.message.includes("a record is merged once, into one that stands");

/** Whether a write failed for want of this column, as SQLite words it: "NOT NULL constraint failed: t.c". */
export const failedNotNullOn = (error: unknown, column: string): boolean =>
  error instanceof Error && error.message.includes(`NOT NULL constraint failed: ${column}`);

/**
 * D1's failures that pass by themselves, as seen on staging: a lost connection, its storage object reset, a database
 * held by an export someone was running, and its storage's own internal errors.
 */
const TRANSIENT = [
  "Network connection lost",
  "D1_RESET_DO",
  "long-running export",
  "storage caused object to be reset",
  "Internal error in D1 DB storage",
] as const;

export const isTransientD1Error = (error: unknown): boolean =>
  error instanceof Error && TRANSIENT.some((words) => error.message.includes(words));

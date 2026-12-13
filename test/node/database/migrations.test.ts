import { expect, it } from "vitest";
import { apply, databaseThrough, MIGRATIONS } from "./migrations.ts";

// vitest.config.ts applies every migration before any test runs, so this error is all a person sees of one that fails.
it("a migration that does not apply says which file it is", () => {
  const first = MIGRATIONS[0] ?? "";
  const db = databaseThrough(first);
  expect(() => {
    apply(db, first);
  }).toThrow(`migrations/${first} does not apply: table`);
});

// Whether a message about a client's own visit goes is asked of one rule, saidNoToVisitsSql in src/lib/asked-not.ts and
// what src/domain/privacy/own-visit-messages.ts makes of it (docs/decisions/0479-told-of-their-own-visit.md). A file that
// reads their word on it from the ledger itself decides anew, and is one more place to take no answer for a no.

import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

/** Those that read their word for something else than whether a message goes, or are what the rule is made of. */
const READS_IT = [
  // When they agreed, for the date on a place on the waitlist.
  "src/domain/booking/city-waitlist.ts",
  // Whether Growth may call a lead, and whom a launch may be called about: a no alone counts there too.
  "src/domain/leads/lead-steps.ts",
  "src/domain/privacy/reached-by.ts",
  // The answer itself, for the figures.
  "src/domain/analytics/usage-facts.ts",
  "src/domain/privacy/own-visit-messages.ts",
  "src/lib/asked-not.ts",
];
const READ = /\b(?:latestConsentSql|consentGiven)\([^;]{0,80}?"whatsapp_visits"|purpose = 'whatsapp_visits'/;

it("is asked of the one rule, and of the ledger by nothing that sends, skips or shows a message", () => {
  const files = readdirSync("src", { recursive: true, encoding: "utf8" })
    .map((file) => `src/${file.replaceAll("\\", "/")}`)
    .filter((file) => file.endsWith(".ts"));
  const readers = files.filter((file) => READ.test(readFileSync(file, "utf8")));
  expect(readers.sort()).toEqual([...READS_IT].sort());
});

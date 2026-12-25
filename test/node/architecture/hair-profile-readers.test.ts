// A client's health history stays in our database (docs/decisions/0106-a-clients-hair-profile.md; ADR 0025, item
// 98): it never reaches Zoho CRM, FSM or Books, a log line or the audit log. The table it is kept in is named by the
// files below and no others, so no queue, provider or sync can read it without failing here first.

import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function sourceFiles(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = `${folder}/${entry.name}`;
    if (entry.isDirectory()) return sourceFiles(path);
    return path.endsWith(".ts") ? [path] : [];
  });
}

const naming = (pattern: RegExp) => sourceFiles("src").filter((file) => pattern.test(readFileSync(file, "utf8")));

describe("the hair profile's table", () => {
  it("is read and written in its own domain file alone", () => {
    // The audit log names it too, only to write a correction's entry once its row is there; the map of personal data,
    // to say what the export and the erasure do with it; and the row types written from the migrations, which name
    // every table; and the merge of two clients, to pass one's rows to the other. None reads a column of it. When a
    // visit took one (profile-taken) reads its visit and its time alone, never an answer. A call is told of one
    // (profile-to-tell) by columns named one by one, which leave out their skin and allergies.
    expect(naming(/\bhair_profiles\b/).sort()).toEqual(
      [
        "src/domain/platform/audit.ts",
        "src/domain/clients/hair-profiles.ts",
        "src/domain/clients/profile-taken.ts",
        "src/domain/clients/profile-to-tell.ts",
        "src/domain/merging/merge-records.ts",
        "src/lib/rows.ts",
        "src/policy/personal-data.ts",
      ].sort(),
    );
  });

  it("is never read for their skin and allergies by what a call is told", () => {
    const file = readFileSync("src/domain/clients/profile-to-tell.ts", "utf8");
    expect(file).not.toMatch(/skin_and_allergies|SELECT\s+(?:h\.)?\*/);
  });

  it("is reached through it by the routes, the card, the erasure, the export and Home, and by no queue or provider", () => {
    // Imported from beside it or from any folder: "./hair-profiles.ts", "../clients/hair-profiles.ts". Home's first
    // fit offer, its recap of the consultation and the console's booking of a first fit read the hair system
    // recommended alone (recommendedProduct), as do the package a client is on before they book one, a package
    // kept from deletion and an advance on the fit; and the stock demand, a client's match to stock, a custom order raised to it, the forecast,
    // the evening's kit check, the technician's week ahead on Kit and a first fit's price each client's latest fit spec
    // (latestFits); and the client's live visit whether a profile was recorded on it (profiledVisitsStatement). The
    // questions before a visit read which answers are missing, and write the client's, from the app, from the site's
    // booked page and from the form inside WhatsApp, which no provider of ours reads. The evening's reminder asks only
    // whether any is missing (visit-day), as a flow ops made may (made-facts). The Tasks board asks only whether
    // a fit's size, colour or density is blank (fit-blanks), never what any is.
    const users = naming(/from "(?:\.\.?\/)+(?:domain\/)?(?:[a-z-]+\/)?hair-profiles\.ts"/).sort();
    expect(users).toEqual(
      [
        "src/domain/booking/client-prices.ts",
        "src/domain/booking/packages-console.ts",
        "src/domain/clients/client-package.ts",
        "src/domain/clients/fit-blanks.ts",
        "src/domain/merging/joined-profile.ts",
        "src/domain/money/advance-links.ts",
        "src/domain/privacy/data-export.ts",
        "src/domain/privacy/erasure-statements.ts",
        "src/domain/field/job-card.ts",
        "src/domain/flows/made-facts.ts",
        "src/domain/flows/visit-day.ts",
        "src/domain/purchasing/custom-orders.ts",
        "src/domain/purchasing/forecast-layers.ts",
        "src/domain/inventory/kit-check.ts",
        "src/domain/inventory/kit-week.ts",
        "src/domain/purchasing/stock-demand.ts",
        "src/domain/inventory/stock-gap.ts",
        "src/domain/inventory/stock-match.ts",
        "src/domain/visits/consultation-recap.ts",
        "src/domain/visits/hair-questions.ts",
        "src/domain/visits/next-visit.ts",
        "src/domain/visits/live-visit.ts",
        "src/domain/whatsapp/questions-in-chat.ts",
        "src/http/whatsapp-form.ts",
        "src/routes/client/hair-questions.ts",
        "src/routes/ops/hair-profile.ts",
        "src/routes/ops/visits.ts",
        "src/routes/public/forms.ts",
        "src/routes/public/hair-questions.ts",
        // Only whether one was taken at the visit, which a service of their own patch closes on.
        "src/routes/tech/jobs.profile.ts",
      ].sort(),
    );
  });
});

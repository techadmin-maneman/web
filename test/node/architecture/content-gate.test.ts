// The apps' copy is marked PLACEHOLDER where its wording is not yet given: the
// wording. Staging ships it; a production build must not
// (scripts/lib/content-gate.ts).

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  API_COPY_SHOWN_ON,
  apiCopyInProduction,
  CONTENT_FILES,
  contentProblems,
  placeholderMarks,
} from "../../../scripts/lib/content-gate.ts";
import { ENABLED_SURFACES, SURFACES } from "../../../src/config/environments.ts";

const SOURCE = [
  "// Every word the app shows. A component holds no copy of its own. Lines the",
  "// design does not draw are marked PLACEHOLDER, pending the owner's wording.",
  "",
  "export const signIn = {",
  "  // PLACEHOLDER: the design draws no error.",
  '  error: "Something went wrong",',
  "  /** PLACEHOLDER wording; the design's is another. */",
  '  label: "Your number",',
  '  pincode: { placeholder: "122018" },',
  "};",
].join("\n");

describe("a PLACEHOLDER mark", () => {
  it("is on each line that carries the word, after the opening comment that explains it", () => {
    expect(placeholderMarks(SOURCE)).toEqual([5, 7]);
  });

  it("is on no line of a file whose only mention is that opening comment", () => {
    const settled = SOURCE.split("\n")
      .filter((line) => !line.includes("  // PLACEHOLDER") && !line.includes("/** PLACEHOLDER"))
      .join("\n");
    expect(placeholderMarks(settled)).toEqual([]);
  });
});

describe("the production gate on the apps' copy", () => {
  // The site's own marks, the job sheet and the WhatsApp texts went ungated.
  it("covers each app's content, the site's, the referral landing's and the API's", () => {
    expect(CONTENT_FILES).toEqual({
      site: [
        "site/src/content/referral.ts",
        "site/src/content/site.ts",
        "site/src/content/site/aftercare.ts",
        "site/src/content/site/contact.ts",
        "site/src/content/site/home.ts",
        "site/src/content/site/legal.ts",
        "site/src/content/site/media.ts",
        "site/src/content/site/notices.ts",
        "site/src/content/site/offer-terms.ts",
        "site/src/content/site/pages.ts",
        "site/src/content/site/privacy-policy.ts",
        "site/src/content/site/terms-and-conditions.ts",
        "site/src/content/site/tryon.ts",
      ],
      app: [
        "apps/app/src/content.ts",
        "apps/app/src/content/alerts.ts",
        "apps/app/src/content/booking.ts",
        "apps/app/src/content/common.ts",
        "apps/app/src/content/hair-systems.ts",
        "apps/app/src/content/home.ts",
        "apps/app/src/content/issues.ts",
        "apps/app/src/content/live.ts",
        "apps/app/src/content/login.ts",
        "apps/app/src/content/payments.ts",
        "apps/app/src/content/photos.ts",
        "apps/app/src/content/profile.ts",
        "apps/app/src/content/questions.ts",
        "apps/app/src/content/refer.ts",
        "apps/app/src/content/visits.ts",
      ],
      // The client app's copy and the console's are one file a feature (apps/*/src/content/).
      ops: [
        "apps/ops/src/content.ts",
        "apps/ops/src/content/activity-sentences.ts",
        "apps/ops/src/content/activity.ts",
        "apps/ops/src/content/areas.ts",
        "apps/ops/src/content/birth-year.ts",
        "apps/ops/src/content/books-status.ts",
        "apps/ops/src/content/call-asks.ts",
        "apps/ops/src/content/call-kinds.ts",
        "apps/ops/src/content/call-rules.ts",
        "apps/ops/src/content/call-said.ts",
        "apps/ops/src/content/call-weeks.ts",
        "apps/ops/src/content/calls.ts",
        "apps/ops/src/content/campaign-links.ts",
        "apps/ops/src/content/care-first.ts",
        "apps/ops/src/content/care.ts",
        "apps/ops/src/content/cities.ts",
        "apps/ops/src/content/client-city.ts",
        "apps/ops/src/content/client-edit.ts",
        "apps/ops/src/content/client-invite.ts",
        "apps/ops/src/content/client-notes.ts",
        "apps/ops/src/content/clients.ts",
        "apps/ops/src/content/cohorts.ts",
        "apps/ops/src/content/common.ts",
        "apps/ops/src/content/counts.ts",
        "apps/ops/src/content/current-patch.ts",
        "apps/ops/src/content/custom-orders.ts",
        "apps/ops/src/content/decisions.ts",
        "apps/ops/src/content/dispatch.ts",
        "apps/ops/src/content/driving.ts",
        "apps/ops/src/content/erasure.ts",
        "apps/ops/src/content/flow-add.ts",
        "apps/ops/src/content/flow-drawers.ts",
        "apps/ops/src/content/flow-making.ts",
        "apps/ops/src/content/flows.ts",
        "apps/ops/src/content/found-us.ts",
        "apps/ops/src/content/funnel.ts",
        "apps/ops/src/content/given-address.ts",
        "apps/ops/src/content/item-kept.ts",
        "apps/ops/src/content/kits.ts",
        "apps/ops/src/content/lead-stages.ts",
        "apps/ops/src/content/leads.ts",
        "apps/ops/src/content/leave-kinds.ts",
        "apps/ops/src/content/ledger.ts",
        "apps/ops/src/content/library.ts",
        "apps/ops/src/content/marketing.ts",
        "apps/ops/src/content/no-shows.ts",
        "apps/ops/src/content/on-a-call.ts",
        "apps/ops/src/content/own-patch-list.ts",
        "apps/ops/src/content/packages.ts",
        "apps/ops/src/content/partner-commission.ts",
        "apps/ops/src/content/partners.ts",
        "apps/ops/src/content/purchasing.ts",
        "apps/ops/src/content/put-back.ts",
        "apps/ops/src/content/quality.ts",
        "apps/ops/src/content/referrals.ts",
        "apps/ops/src/content/roles.ts",
        "apps/ops/src/content/said.ts",
        "apps/ops/src/content/service-every.ts",
        "apps/ops/src/content/settings-shell.ts",
        "apps/ops/src/content/settings.ts",
        "apps/ops/src/content/shell.ts",
        "apps/ops/src/content/site-use.ts",
        "apps/ops/src/content/spend.ts",
        "apps/ops/src/content/stock-labels.ts",
        "apps/ops/src/content/stock-match.ts",
        "apps/ops/src/content/stock-places.ts",
        "apps/ops/src/content/stock-to-send.ts",
        "apps/ops/src/content/stock-transit.ts",
        "apps/ops/src/content/stock-views.ts",
        "apps/ops/src/content/stock.ts",
        "apps/ops/src/content/supply-plan.ts",
        "apps/ops/src/content/targets.ts",
        "apps/ops/src/content/tasks.ts",
        "apps/ops/src/content/technician-pay.ts",
        "apps/ops/src/content/technicians.ts",
        "apps/ops/src/content/timeline.ts",
        "apps/ops/src/content/today.ts",
        "apps/ops/src/content/tools.ts",
        "apps/ops/src/content/try-ons.ts",
        "apps/ops/src/content/usage.ts",
        "apps/ops/src/content/when.ts",
        "apps/ops/src/content/words.ts",
      ],
      tech: ["apps/tech/src/content.ts", "apps/tech/src/content/first.ts"],
      api: ["src/config/job-sheet.ts", "src/config/message-templates.ts"],
    });
  });

  it("refuses a production release of the API while its copy holds a mark on a surface production shows", () => {
    const shown = apiCopyInProduction();
    const marked = shown.some((file) => placeholderMarks(readFileSync(file, "utf8")).length > 0);
    const check = spawnSync(process.execPath, ["scripts/release/check-copy.ts", "api"], { encoding: "utf8" });
    expect(check.status).toBe(marked ? 1 : 0);
    if (marked) expect(check.stderr).toContain("PLACEHOLDER");
  });

  it("gates the job sheet on the apps that show it, and the WhatsApp texts on every surface", () => {
    expect(API_COPY_SHOWN_ON["src/config/job-sheet.ts"]).toEqual(["client", "tech"]);
    expect(API_COPY_SHOWN_ON["src/config/message-templates.ts"]).toEqual(SURFACES);
    const shown = apiCopyInProduction();
    expect(shown).toContain("src/config/message-templates.ts");
    expect(shown.includes("src/config/job-sheet.ts")).toBe(
      ENABLED_SURFACES.production.some((surface) => surface === "client" || surface === "tech"),
    );
  });

  it("names each file still marked, how many lines, and where the first are", () => {
    const files: Record<string, string> = { "a.ts": SOURCE, "b.ts": "export const done = 1;\n" };
    expect(contentProblems(["a.ts", "b.ts"], (file) => files[file] ?? "")).toEqual([
      "a.ts: 2 lines marked PLACEHOLDER, at 5, 7",
    ]);
  });

  it.each(["app", "ops", "tech"] as const)(
    "refuses a production build of %s while its copy holds a mark, before building anything",
    (app) => {
      const marked = CONTENT_FILES[app].some((file) => placeholderMarks(readFileSync(file, "utf8")).length > 0);
      if (!marked) return; // Every line has its wording: the build is allowed, and builds.
      const build = spawnSync(process.execPath, [`scripts/build/build-${app}.ts`, "--env", "production"], {
        encoding: "utf8",
      });
      expect(build.status).toBe(1);
      expect(build.stderr).toContain("The production build is blocked");
      expect(build.stderr).toContain(`apps/${app}/src/content`);
    },
  );
});

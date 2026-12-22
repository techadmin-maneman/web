// What the service is, in the words every page shares: where we come, and how long each visit takes.
//
// Each length is the site's own, whatever the console books a kind of visit for
// (docs/decisions/0346-the-sites-visit-lengths.md), but the consultation and fit in one visit's: a deploy's build lays
// over it the length ops book one for (scripts/lib/site-words.ts), though no line names it now. The area is the client app's too
// (packages/web-kit/service-area.ts), until its wording is settled.

import { SERVICE_AREA } from "@maneman/web-kit/service-area";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { lengthWords } from "@maneman/web-kit/visit-length";

export const serviceArea = SERVICE_AREA;

/** How long the site says a service visit takes. */
const SERVICE_MINUTES = 60;

/** How long each visit takes: "60 minutes", its figure and word kept on one line. */
export const visitLength = {
  consultation: keptWhole(lengthWords(60)),
  service: keptWhole(lengthWords(SERVICE_MINUTES)),
  firstFit: keptWhole(lengthWords(90)),
  /**
   * The consultation and the fit in one visit (docs/decisions/0105-a-consultation-and-fit-in-one-visit.md), as long as
   * the console's `one_visit_minutes` begins at (src/policy/one-visit.ts).
   */
  oneVisit: keptWhole(lengthWords(120)),
};

/** The same words opening a sentence: "An hour". */
export function capitalised(words: string): string {
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A service visit with add-ons, as much longer as they take (docs/decisions/0431-add-ons.md): "110 minutes". */
export const serviceWithAddOns = (addedMinutes: number): string =>
  keptWhole(lengthWords(SERVICE_MINUTES + addedMinutes));

// A price written out in words: what a planner's ticket may never hold, as the repository is public, nor the call
// library's own item, as a price is the technician's to say at the demo (docs/decisions/0454-the-call-library.md).

import { hasTypedPrice } from "./word-checks.ts";

/** A sum the Words page's own rule leaves out: in lakhs or crores, in thousands or words of rupees, or "25,000 only". */
const SUM_IN_WORDS =
  /\d\s?(?:lakhs?|lacs?|crores?)\b|(?:\dk|\b(?:hundred|thousand|lakhs?|lacs?|crores?))\s?(?:rupees?|rs|inr)\b|\d,\d{3}\s?only\b/i;

/** Whether a text says a price. "4K" alone is none: a photo is 4K. */
export const holdsPrice = (text: string): boolean => hasTypedPrice(text) || SUM_IN_WORDS.test(text);

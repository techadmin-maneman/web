// A price written out in words: what a planner's ticket may never hold, as the repository is public, nor the call
// library's own item, as a price is the technician's to say at the demo (docs/decisions/0454-the-call-library.md).

import { hasTypedPrice } from "./word-checks.ts";

/** A sum the Words page's own rule leaves out: in thousands, lakhs or crores of rupees, in figures or in words. */
const SUM_IN_WORDS = /(?:\dk|\b(?:hundred|thousand|lakhs?|lacs?|crores?))\s?(?:rupees?|rs|inr)\b/i;

/** Whether a text says a price. A number is one only beside rupees: a photo is 4K, and a head has a lakh of hairs. */
export const holdsPrice = (text: string): boolean => hasTypedPrice(text) || SUM_IN_WORDS.test(text);

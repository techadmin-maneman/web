// A price written out in words: what a planner's ticket may never hold, as the repository is public, nor the call
// library's own item, as a price is the technician's to say at the demo (docs/decisions/0454-the-call-library.md).

/** A figure after the rupee sign, Rs or INR, or before /-, Rs, INR, rupees, lakhs or crores. Not "k": a 4K photo is no price. */
const PRICE = /\u20b9\s?\d|\b(?:rs|inr)\.?\s?\d|\d\s?(?:\/-|(?:rupees?|rs|inr|lakhs?|lacs?|crores?)\b)/i;

export const holdsPrice = (text: string): boolean => PRICE.test(text);

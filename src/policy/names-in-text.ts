// Whether what somebody wrote names a person who is not the one it was written of (docs/decisions/0461-what-a-call-is-told.md).
// A name we hold is known in either script; one we do not is told by its capital in the middle of a line, so one typed
// small, or first in its sentence, is not seen. A word taken for a name wrongly costs one line, so it errs that way.

/** Words with a capital of their own that name nobody. */
const NOBODY = new Set(
  [
    "sir maam madam mam ji ok okay hi hello hey thanks thank yes no please good morning afternoon evening night namaste",
    "monday tuesday wednesday thursday friday saturday sunday mon tue tues wed thu thur thurs fri sat sun",
    "january february march april may june july august september october november december",
    "jan feb mar apr jun jul aug sep sept oct nov dec diwali holi eid christmas navratri rakhi dussehra",
    "india indian hindi english hinglish punjabi delhi gurgaon gurugram noida faridabad ghaziabad mumbai pune",
    "bengaluru bangalore hyderabad chennai kolkata jaipur chandigarh lucknow ahmedabad metro sector phase block",
    "mane man maneman whatsapp instagram google maps youtube facebook gpay paytm phonepe upi razorpay",
    "lace mono skin french swiss base patch demo tape glue stage norwood minoxidil finasteride",
    "care ops admin tech team growth staff support office sales hello info technician test",
  ]
    .join(" ")
    .split(" "),
);

/** Every word of a text, in small letters. */
export const wordsIn = (text: string): string[] =>
  text
    .normalize("NFC")
    .toLowerCase()
    .match(/[\p{L}\p{M}]+/gu) ?? [];

/** The words that name somebody else, of names of two letters or more, `own` the person's. */
export function wordsNaming(others: readonly string[], own: string): ReadonlySet<string> {
  const theirs = new Set(wordsIn(own));
  return new Set(
    others.flatMap(wordsIn).filter((word) => Array.from(word).length > 1 && !theirs.has(word) && !NOBODY.has(word)),
  );
}

/** A word with a capital and a small letter after it, that neither begins the text nor a sentence, a line or a quote of it. */
const CAPITAL = /(?<=[\p{L}\p{M}\p{N},;&)/][ \t]+|[,;&/])\p{Lu}[\p{L}\p{M}]*\p{Ll}[\p{L}\p{M}]*/gu;

/** Whether a text names somebody else: by a word in `others`, or by a capital none of the words `known` explains. */
export function namesAnother(text: string, others: ReadonlySet<string>, known: ReadonlySet<string>): boolean {
  if (wordsIn(text).some((word) => others.has(word))) return true;
  const capitals = text.normalize("NFC").match(CAPITAL) ?? [];
  return capitals.map((word) => word.toLowerCase()).some((word) => !known.has(word) && !NOBODY.has(word));
}

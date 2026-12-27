// Beside a button that says Try again the words do not say it too (packages/ui/words.ts), in either language; any other
// advice stays, as "Try again tomorrow" is no button's.

import { expect, it } from "vitest";
import { states, withoutRetry } from "../../../packages/ui/words.ts";

it.each([
  ["That didn’t work. Try again.", states.retry, "That didn’t work."],
  ["Tape strips: That didn’t work. Try again.", states.retry, "Tape strips: That didn’t work."],
  ["नहीं भेजा गया। फिर से कोशिश करें।", "फिर से कोशिश करें", "नहीं भेजा गया।"],
  ["That’s three changes today. Try again tomorrow.", states.retry, "That’s three changes today. Try again tomorrow."],
  [
    "That didn’t send. Try again, or call the client.",
    states.retry,
    "That didn’t send. Try again, or call the client.",
  ],
  ["Try again.", states.retry, "Try again."],
])("%s beside %s", (words, retry, said) => {
  expect(withoutRetry(words, retry)).toBe(said);
});

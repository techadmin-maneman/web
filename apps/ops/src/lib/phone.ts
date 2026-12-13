// A mobile number as the console shows it, wherever it shows one: the queues
// and the dispatch board alike.

import { hasNumber } from "@rules/lib/has-number.ts";
import { ERASED_MOBILE, NO_NUMBER } from "../content/common.ts";

/** What an erasure leaves in place of the number: "erased:" and the person's ID. */
const ERASED_PREFIX = "erased:";

/** "+91 98100 00001", as a mobile number is read out; any other as it is stored; in words, one erased or given up. */
export function phoneWords(mobile: string): string {
  if (mobile.startsWith(ERASED_PREFIX)) return ERASED_MOBILE;
  if (!hasNumber(mobile) && !/^\d/.test(mobile)) return NO_NUMBER;
  const india = /^\+91(\d{5})(\d{5})$/.exec(mobile);
  return india === null ? mobile : `+91 ${india[1] ?? ""} ${india[2] ?? ""}`;
}

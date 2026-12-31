// What became of a write whose answer may be lost: the API can have kept it before what failed, so nothing is said of it
// until what is stored has been read.

import { isRefused } from "@maneman/ui/useLoad";
import { pressedBy } from "../api.ts";

/** Kept; not kept; nobody could be asked; or the page is no longer theirs who pressed, so nothing is said or drawn. */
export type Became = "done" | "refused" | "unknown" | "left";

/** Sends it, once more after no answer where that is safe to `repeat`, then asks whether it `stands`: null, not known. */
export async function became(
  send: () => Promise<{ readonly ok: true } | { readonly ok: false; readonly status: number }>,
  stands: () => Promise<boolean | null>,
  repeat = false,
): Promise<Became> {
  const isTheirs = pressedBy();
  for (let tries = repeat ? 2 : 1; tries > 0; tries -= 1) {
    if (!isTheirs()) return "left";
    const answer = await send();
    if (!isTheirs()) return "left";
    if (answer.ok) return "done";
    if (isRefused(answer.status)) return "refused";
  }
  const stood = await stands();
  if (!isTheirs()) return "left";
  if (stood === null) return "unknown";
  return stood ? "done" : "refused";
}

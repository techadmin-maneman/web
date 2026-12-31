// What became of a write whose answer may be lost: the API can have kept it before what failed, so nothing is said of it
// until what is stored has been read.

import { isRefused } from "@maneman/ui/useLoad";

/** Kept; not kept; or nobody could be asked. */
export type Became = "done" | "refused" | "unknown";

/** Sends it, once more after no answer where that is safe to `repeat`, then asks whether it `stands`: null, not known. */
export async function became(
  send: () => Promise<{ readonly ok: true } | { readonly ok: false; readonly status: number }>,
  stands: () => Promise<boolean | null>,
  repeat = false,
): Promise<Became> {
  const answer = await send();
  if (answer.ok) return "done";
  if (isRefused(answer.status)) return "refused";
  if (repeat && (await send()).ok) return "done";
  const stood = await stands();
  if (stood === null) return "unknown";
  return stood ? "done" : "refused";
}

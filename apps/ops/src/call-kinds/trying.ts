// Where a test call stands in its drawer (./TestKind.tsx): one value, and what each answer of ours makes of it.

import { mayBeIn } from "../lib/may-be-in.ts";
import type { Tries } from "./kinds-api.ts";

export type TryRead = NonNullable<Tries["latest"]>;

/** Whether a caller holds the draft up: they did worse on it, or it broke a rule. */
export const holdsItUp = ({ is, broken }: Tries["callers"][number]): boolean => is === "worse" || broken.length > 0;

/** What came of a ring that gave no score, or why there was none. */
export type Came =
  | { readonly why: "nobody" | "not_scored" | "not_placed" | "not_known" | "held" | "later" | "closed" | "changed" }
  | { readonly why: "refused"; readonly code: string; readonly fields?: readonly string[] | undefined };

export type Trying =
  /** To be rung, or rung again. */
  | { readonly at: "form"; readonly came: Came | null }
  /** The press is on its way: the drawer stays until it is answered. */
  | { readonly at: "sending"; readonly id: string }
  /**
   * The phone rings, or may until `isPlaced`, once we were told it does. `lost` counts the reads that found no such call,
   * where the press was not answered.
   */
  | { readonly at: "ringing"; readonly id: string; readonly isPlaced: boolean; readonly lost: number }
  | { readonly at: "ended"; readonly tried: TryRead };

export const TO_RING: Trying = { at: "form", came: null };
const back = (came: Came): Trying => ({ at: "form", came });

/** Past this many reads that find no such call, the press never came to us, as its row is written before anything else. */
const NEVER_CAME = 3;

type Pressed =
  | { readonly ok: true; readonly body: { readonly state: "calling" | "placing" | "not_placed" | "held" } }
  | { readonly ok: false; readonly code: string; readonly fields?: readonly string[] | undefined };

/** What a press's answer makes of it. One that never came may have rung: it is looked for, and never pressed again. */
export function afterPress(now: Trying, answer: Pressed): Trying {
  if (now.at !== "sending") return now;
  if (answer.ok) {
    const { state } = answer.body;
    if (state !== "calling" && state !== "placing") return back({ why: state });
    return { at: "ringing", id: now.id, isPlaced: state === "calling", lost: 0 };
  }
  const { code, fields } = answer;
  // A keyed write is `offline` once it was answered and the answer's body was lost (packages/web-kit/api.ts).
  if (mayBeIn(code) || code === "offline") return { at: "ringing", id: now.id, isPlaced: false, lost: 0 };
  if (code === "window_closed") return back({ why: "closed" });
  // Its words are not ready, which the kind read again shows; else the caller or the phone is not there.
  const isOfKind = code === "invalid_request" && fields?.[0] !== "to" && fields?.[0] !== "caller";
  return back(code === "superseded" || isOfKind ? { why: "changed" } : { why: "refused", code, fields });
}

/** What a read of the one that rings makes of it; null is a read that failed, which is asked again. */
export function afterRead(now: Trying, id: string, read: Pick<Tries, "latest"> | null): Trying {
  if (now.at !== "ringing" || now.id !== id || read === null) return now;
  const { latest } = read;
  if (latest?.id !== id)
    return now.lost + 1 < NEVER_CAME ? { ...now, lost: now.lost + 1 } : back({ why: "not_placed" });
  const { state } = latest;
  if (state === "placing" || state === "calling") return { ...now, isPlaced: state === "calling" };
  return state === "scored" ? { at: "ended", tried: latest } : back({ why: state });
}

/** Asked for long enough: one that rang has its score on the page once it comes, and of any other nothing is known. */
export const gaveUp = (now: Trying, id: string): Trying =>
  now.at === "ringing" && now.id === id ? back({ why: now.isPlaced ? "later" : "not_known" }) : now;

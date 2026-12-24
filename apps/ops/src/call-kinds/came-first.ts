// What somebody did to a kind of call between its being read here and a change of it being refused, told from the two:
// the kind as it was read, and as it now stands.

import { changesBetween, type KindChange } from "@rules/policy/call-kinds.ts";
import type { Kind, Shape } from "./kinds-api.ts";

type Did = NonNullable<Kind["retired"]>;

export type CameFirst =
  | { readonly what: "retired" | "approved"; readonly by: Did }
  /** Another team has the kind now, so it is not theirs to change. */
  | { readonly what: "team"; readonly team: Kind["team"] }
  /** Who let a draft go is not told. */
  | { readonly what: "discarded" }
  | { readonly what: "changed"; readonly by: Did | null; readonly changes: readonly KindChange[] };

/** The version a change is made over: the draft, else the one calls go by. */
export function newestShape({ draft, live }: Pick<Kind, "draft" | "live">): Shape {
  const newest = draft ?? live;
  if (newest === null) throw new Error("a kind of call has no version");
  return newest.shape;
}

/** Null where it stands as it was read, so something else refused the change. */
export function cameFirst(read: Kind, now: Kind): CameFirst | null {
  if (now.retired !== null) return read.retired === null ? { what: "retired", by: now.retired } : null;
  if (!now.mine) return now.team === read.team ? null : { what: "team", team: now.team };
  if (now.revision === read.revision) return null;
  if (now.draft !== null) {
    return { what: "changed", by: now.draft.set, changes: changesBetween(newestShape(read), now.draft.shape) };
  }
  const approved = now.live?.approved ?? null;
  return approved === null || now.live?.version === read.live?.version
    ? { what: "discarded" }
    : { what: "approved", by: approved };
}

/** Whether the draft as it was read is what calls go by now: it was approved, by whoever `by` is. */
export const isApprovedAsRead = (read: Kind, now: Kind): boolean =>
  read.draft !== null &&
  now.live?.version === read.draft.version &&
  changesBetween(read.draft.shape, now.live.shape).length === 0;

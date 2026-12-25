// What somebody did to a kind of call between its being read here and a change of it being refused, told from the two:
// the kind as it was read, and as it now stands.

import { changesBetween, type KindChange } from "@rules/policy/call-kinds.ts";
import type { Kind, Shape } from "./kinds-api.ts";

type Did = NonNullable<Kind["retired"]>;

export type CameFirst =
  | { readonly what: "retired"; readonly by: Did }
  /** `changes` has what they changed of it before that, which nobody here has read. */
  | { readonly what: "approved"; readonly by: Did; readonly changes: readonly KindChange[] }
  /** Another team has the kind now, so it is not theirs to change. */
  | { readonly what: "team"; readonly team: Kind["team"] }
  /** Who let a draft go is not told; `changes` has what calls go by where the draft said otherwise. */
  | { readonly what: "discarded"; readonly changes: readonly KindChange[] }
  | { readonly what: "changed"; readonly by: Did | null; readonly changes: readonly KindChange[] };

/** The version a change is made over: the draft, else the one calls go by. */
export function newestShape({ draft, live }: Pick<Kind, "draft" | "live">): Shape {
  const newest = draft ?? live;
  if (newest === null) throw new Error("a kind of call has no version");
  return newest.shape;
}

/** What they changed of the kind as it was read; none where they did something else to it. */
export const changesIn = (first: CameFirst): readonly KindChange[] => ("changes" in first ? first.changes : []);

/** Null where it stands as it was read, so something else refused the change. */
export function cameFirst(read: Kind, now: Kind): CameFirst | null {
  if (now.retired !== null) return read.retired === null ? { what: "retired", by: now.retired } : null;
  if (!now.mine) return now.team === read.team ? null : { what: "team", team: now.team };
  if (now.revision === read.revision) return null;
  if (now.draft !== null) {
    return { what: "changed", by: now.draft.set, changes: changesBetween(newestShape(read), now.draft.shape) };
  }
  const { live } = now;
  const changes = live === null ? [] : changesBetween(newestShape(read), live.shape);
  return live?.approved && live.version !== read.live?.version
    ? { what: "approved", by: live.approved, changes }
    : { what: "discarded", changes };
}

/** Whether the draft as it was read is what calls go by now: it was approved, by whoever `by` is. */
export const isApprovedAsRead = (read: Kind, now: Kind): boolean =>
  read.draft !== null &&
  now.live?.version === read.draft.version &&
  changesBetween(read.draft.shape, now.live.shape).length === 0;

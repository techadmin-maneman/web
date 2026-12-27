// What somebody says of a call, kept only of the call as it was shown to them (docs/decisions/0465-calls-reviewed.md).
// Where it stands otherwise by then, or somebody else agreed, it is drawn again as it is, and what they say waits for
// another press: a change of somebody else's is told, and one of their own, from another tab, is only drawn.

import { useHeldReads, useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { go } from "@maneman/ui/router";
import type { Failure } from "@maneman/web-kit/refusal";
import { useEffect, useLayoutEffect, useMemo, useRef, type Dispatch, type SetStateAction } from "react";
import { whoami } from "../lib/access.ts";
import { focusHead } from "../lib/focus-head.ts";
import { asUnconfirmed, mayBeIn } from "../lib/may-be-in.ts";
import { callPath } from "./call-path.ts";
import { callsApi, type Call, type CallListed, type Line, type Rule, type Verdict } from "./calls-api.ts";
import { wasTheLast } from "./last-one.ts";

/** Who is signed in, as a review names them; null until that is known. */
function useMe(): string | null {
  const [loaded] = useLoad(whoami);
  return valueOfLoad(loaded)?.signed_in_as ?? null;
}

/** What others said of a call since it was read: each line and rule changed, and who agreed, where that came last. */
export interface Since {
  readonly lines: readonly Line[];
  readonly rules: readonly Rule[];
  readonly agreed: { readonly by: string; readonly at: string } | null;
  /** How many reviews the call had by then. */
  readonly reviews: number;
}

/** What became of a call between `was`, as `me` read it, and `now`; null where nobody else changed or agreed with it. */
function changedSince(was: Call, now: Call, me: string | null): Since | null {
  const { last, reviews } = now;
  if (last === null || reviews <= was.reviews) return null;
  const isTheirs = ({ change }: Line | Rule) => change !== null && change.nth > was.reviews && change.by !== me;
  const [lines, rules] = [now.lines.filter(isTheirs), now.never.filter(isTheirs)];
  const agreed = last.what === "agreed" && last.by !== me ? last : null;
  return lines.length === 0 && rules.length === 0 && agreed === null ? null : { lines, rules, agreed, reviews };
}

export type Came =
  | { readonly what: "kept" }
  /** Somebody else said something of it first: it is drawn as it stands now, and nothing was kept. */
  | { readonly what: "first" }
  /** A change of their own that they were not shown: the call is drawn as it stands `now`, and nothing was kept. */
  | { readonly what: "redrawn"; readonly now: Call }
  /** It would leave the call as it stands, so it was not sent. */
  | { readonly what: "nothing" }
  | { readonly what: "refused"; readonly failure: Failure };

/** Every answer of a call and every rule it broke, as they are, or as `verdict` would leave them. */
const standing = ({ lines, never }: Call, verdict?: Verdict): string =>
  JSON.stringify([
    lines.map(({ key, answer }) => (verdict?.what === "line" && verdict.line === key ? verdict.answer : answer)),
    never.map(({ broken }, nth) => (verdict?.what === "rules" ? verdict.broken.includes(nth) : broken)),
  ]);

/** Whether it is another reason for a line `me` was the last to change, which is kept though the answer is the same. */
export const isNewReason = ({ lines }: Call, line: string, why: string, me: string | null): boolean => {
  const change = lines.find(({ key }) => key === line)?.change ?? null;
  return why !== "" && change !== null && change.by === me && change.said !== why;
};

/** Whether the last review of the call is `verdict` itself, said by `me` of the call as it `was` shown. */
function isKept(was: Call, now: Call, verdict: Verdict, me: string | null): boolean {
  if (now.reviews <= was.reviews || now.last?.by !== me || now.last.what !== verdict.what) return false;
  if (standing(now) !== standing(was, verdict)) return false;
  if (verdict.what !== "line") return true;
  return (now.lines.find(({ key }) => key === verdict.line)?.change?.said ?? "") === (verdict.said ?? "");
}

/** The calls, as shown, that had a review sent whose answer never came: the next press reads the call before it sends. */
const unsure = new WeakSet<Call>();
/** Whether the call may stand otherwise than it is shown, by a review of theirs whose answer never came. */
export const isUnsure = (call: Call): boolean => unsure.has(call);

/** How often it is sent where reviews that changed nothing shown keep coming first, before it is given up. */
const TRIES = 3;

/** Sends what `me` says of the call as it is shown to them, and tells what came of it. */
export async function sendReview(
  call: Call,
  verdict: Verdict,
  me: string | null,
  onCall: (call: Call) => void,
): Promise<Came> {
  let over = call.reviews;
  const isNothing =
    verdict.what !== "agreed" &&
    standing(call, verdict) === standing(call) &&
    !(verdict.what === "line" && isNewReason(call, verdict.line, verdict.said ?? "", me));
  for (let tried = unsure.has(call) ? 0 : 1; ; tried += 1) {
    let failure: Failure = { code: "unconfirmed" };
    if (tried > 0) {
      if (isNothing) return { what: "nothing" };
      const sent = await callsApi.review(call.id, over, verdict);
      if (sent.ok) return { what: "kept" };
      if (mayBeIn(sent.code)) unsure.add(call);
      else if (sent.code !== "superseded") return { what: "refused", failure: sent };
      failure = asUnconfirmed(sent);
    }
    const read = await callsApi.call(call.id);
    if (!read.ok) return { what: "refused", failure: failure.code === "superseded" ? read : failure };
    const now = read.body.call;
    const since = changedSince(call, now, me);
    if (since === null && isKept(call, now, verdict, me)) return { what: "kept" };
    if (since !== null || standing(now) !== standing(call)) {
      onCall(now);
      return since === null ? { what: "redrawn", now } : { what: "first" };
    }
    if (tried === TRIES || (tried > 0 && now.reviews === over)) return { what: "refused", failure };
    over = now.reviews;
  }
}

/** Of those still waiting, the one after `id` in the list as it was read, else the first; null once none is left. */
export function nextOf(id: string, read: readonly CallListed[], waiting: readonly CallListed[]): string | null {
  const left = waiting.filter((call) => call.id !== id).map((call) => call.id);
  const after = read.slice(read.findIndex((call) => call.id === id) + 1).find((call) => left.includes(call.id));
  return after?.id ?? left[0] ?? null;
}

/** A call as this person has met it since it opened: nothing here is worked out from the last answer. */
interface Met {
  /** The call as it was when they last pressed or opened something: what others said since is told against it. */
  readonly heard: Call;
  /** How many reviews it had as it opened. */
  readonly opened: number;
  /** Nobody had reviewed it as it opened, and nothing of this person's own has been kept or seen on it since. */
  readonly openedWaiting: boolean;
  /** What refused the last press. */
  readonly refused: Failure | null;
}

export type Held = readonly [Met | null, Dispatch<SetStateAction<Met | null>>];

const metNow = (call: Call): Met => ({
  ...{ heard: call, opened: call.reviews, openedWaiting: call.reviewed === null, refused: null },
});

/** Whether a review of `me`'s own is seen on the call among those after its first `opened`. */
const hasOwn = ({ lines, never, last, reviews }: Call, opened: number, me: string | null): boolean =>
  (reviews > opened && last?.by === me) ||
  [...lines, ...never].some(({ change }) => change !== null && change.nth > opened && change.by === me);

/**
 * What this person has met of a call, held as each newer one is drawn, whatever brought it: a press, a drawer or the
 * page's own read. `held` is kept by what outlasts the page, as a read that failed takes the page away till the next.
 */
export function useMet(call: Call, [held, hold]: Held) {
  const me = useMe();
  let met = held?.heard.id === call.id ? held : metNow(call);
  if (met.openedWaiting && hasOwn(call, met.opened, me)) met = { ...met, openedWaiting: false, refused: null };
  // Kept as it is drawn, before anything can be pressed: what holds it is drawn already.
  useLayoutEffect(() => {
    if (met !== held) hold(met);
  });
  const { heard } = met;
  const since = useMemo(() => changedSince(heard, call, me), [heard, call, me]);
  const now = (next: Partial<Met>) => {
    hold((was) => (was?.heard.id === call.id ? { ...was, ...next } : was));
  };
  return {
    me,
    /** What others said of it that they have not pressed or opened anything since. */
    since,
    refused: met.refused,
    /** Whether it is still theirs to agree with, whoever else was first. */
    isWaiting: met.openedWaiting,
    /** They go on from the call as it is drawn: what was told of it is behind them. */
    hear: () => {
      now({ heard: call, refused: null });
    },
    /** A review of theirs was kept, of the call as it was drawn. */
    keep: () => {
      now({ heard: call, openedWaiting: false });
    },
    refuse: (refused: Failure) => {
      now({ refused });
    },
  };
}
export type MetCall = ReturnType<typeof useMet>;

/** Agrees with a call's score and goes on to the next that waits, or back to the list after the last. */
export function useAgree(
  call: Call,
  { me, hear, refuse }: MetCall,
  onCall: (call: Call) => void,
  { read, city }: { readonly read: readonly CallListed[]; readonly city: string | null },
) {
  const [busy, once] = useOneAtATime();
  // Read again only once the page has gone on, or the call would be drawn as reviewed for a moment first.
  const held = useHeldReads();
  // Somebody else's review takes the call off the list read again: what comes after it is known from the one it was on.
  const wasOn = useRef(read);
  useEffect(() => {
    if (read.some(({ id }) => id === call.id)) wasOn.current = read;
  }, [read, call.id]);
  const agree = () =>
    once(() =>
      held(async () => {
        hear();
        const sent = await sendReview(call, { what: "agreed" }, me, onCall);
        // It is drawn as reviewed by them, with no more to press.
        if (sent.what === "redrawn") focusHead();
        if (sent.what === "refused") refuse(sent.failure);
        if (sent.what !== "kept") return;
        const waiting = await callsApi.calls("waiting", city);
        // Gone elsewhere meanwhile, they are left where they are.
        if (window.location.pathname !== callPath(call.id)) return;
        const next = nextOf(call.id, wasOn.current, waiting.ok ? waiting.body.calls : read);
        if (next === null) wasTheLast();
        go(next === null ? "/calls" : callPath(next));
      }),
    );
  return { busy, agree };
}

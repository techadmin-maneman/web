// What somebody says of a call, kept only of the call as it was shown to them (docs/decisions/0465-calls-reviewed.md).
// Where it stands otherwise by then, or somebody else agreed, it is drawn again as it is, and what they say waits for
// another press: a change of somebody else's is told, and one of their own, from another tab, is only drawn.

import { useHeldReads, useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { go } from "@maneman/ui/router";
import type { Failure } from "@maneman/web-kit/refusal";
import { useEffect, useRef, useState } from "react";
import { whoami } from "../lib/access.ts";
import { focusHead } from "../lib/focus-head.ts";
import { asUnconfirmed, mayBeIn } from "../lib/may-be-in.ts";
import { callPath } from "./call-path.ts";
import { callsApi, type Call, type CallListed, type Line, type Rule, type Verdict } from "./calls-api.ts";
import { wasTheLast } from "./last-one.ts";

/** Who is signed in, as a review names them; null until that is known. */
export function useMe(): string | null {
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
export function changedSince(was: Call, now: Call, me: string | null): Since | null {
  const { last, reviews } = now;
  if (last === null || reviews <= was.reviews) return null;
  const isTheirs = ({ change }: Line | Rule) => change !== null && change.nth > was.reviews && change.by !== me;
  const [lines, rules] = [now.lines.filter(isTheirs), now.never.filter(isTheirs)];
  const agreed = last.what === "agreed" && last.by !== me ? last : null;
  return lines.length === 0 && rules.length === 0 && agreed === null ? null : { lines, rules, agreed, reviews };
}

export type Came =
  | { readonly what: "kept" }
  | { readonly what: "first"; readonly since: Since }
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
  const isNothing = verdict.what !== "agreed" && standing(call, verdict) === standing(call);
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
      return since === null ? { what: "redrawn", now } : { what: "first", since };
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

/** Agrees with a call's score and goes on to the next that waits, or back to the list after the last. */
export function useAgree(call: Call, onCall: (call: Call) => void, read: readonly CallListed[], city: string | null) {
  const [busy, once] = useOneAtATime();
  // Read again only once the page has gone on, or the call would be drawn as reviewed for a moment first.
  const held = useHeldReads();
  const me = useMe();
  const [came, setCame] = useState<Extract<Came, { what: "first" | "refused" }> | null>(null);
  // Told that somebody else was first, they may still agree, until the last word on the call is their own.
  const [told, setTold] = useState<{ readonly id: string; readonly reviews: number } | null>(null);
  const isTold = told?.id === call.id && !(call.reviews > told.reviews && call.last?.by === me);
  const isWaiting = call.reviewed === null || isTold;
  // One reviewed before they opened it was never theirs to agree with.
  const keepOpen = ({ reviews }: Since) => {
    if (isWaiting) setTold({ id: call.id, reviews });
  };
  const tell = (since: Since) => {
    setCame({ what: "first", since });
    keepOpen(since);
  };
  // Somebody else's review takes the call off the list read again: what comes after it is known from the one it was on.
  const wasOn = useRef(read);
  useEffect(() => {
    if (read.some(({ id }) => id === call.id)) wasOn.current = read;
  }, [read, call.id]);
  const agree = () =>
    once(() =>
      held(async () => {
        setCame(null);
        const sent = await sendReview(call, { what: "agreed" }, me, onCall);
        if (sent.what === "redrawn") {
          // It is drawn as reviewed by them, with no more to press.
          focusHead();
          return;
        }
        if (sent.what === "first") {
          tell(sent.since);
          return;
        }
        if (sent.what === "refused") {
          setCame(sent);
          return;
        }
        const waiting = await callsApi.calls("waiting", city);
        // Gone elsewhere meanwhile, they are left where they are.
        if (window.location.pathname !== callPath(call.id)) return;
        const next = nextOf(call.id, wasOn.current, waiting.ok ? waiting.body.calls : read);
        if (next === null) wasTheLast();
        go(next === null ? "/calls" : callPath(next));
      }),
    );
  return {
    busy,
    came,
    agree,
    /** Whether the call still waits for them, reviewed by somebody else or not. */
    isWaiting,
    /** Somebody else was first, as the drawer they are in tells them: the call stays open to agree with behind it. */
    keepOpen,
    /** Forgets what came of the press before; what was said since a drawer opened, where it tells of it, is told. */
    tell: (since: Since | null) => {
      if (since === null) setCame(null);
      else tell(since);
    },
  };
}

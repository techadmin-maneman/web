// What somebody says of a call, sent over the call as they read it (docs/decisions/0465-calls-reviewed.md). Where
// somebody else reviewed it meanwhile, it is read again and theirs is told, and sending once more counts over it. A
// change of their own, whose answer was lost or made in another tab, is told to nobody: what they say now goes over it.

import { useHeldReads, useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { go } from "@maneman/ui/router";
import type { Failure } from "@maneman/web-kit/refusal";
import { useEffect, useRef, useState } from "react";
import { whoami } from "../lib/access.ts";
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
}

/** What became of a call between `was`, as `me` read it, and `now`; null where nobody else changed or agreed with it. */
export function changedSince(was: Call, now: Call, me: string | null): Since | null {
  const { last, reviews } = now;
  if (last === null || reviews <= was.reviews) return null;
  const isTheirs = ({ change }: Line | Rule) => change !== null && change.nth > was.reviews && change.by !== me;
  const [lines, rules] = [now.lines.filter(isTheirs), now.never.filter(isTheirs)];
  const agreed = last.what === "agreed" && last.by !== me ? last : null;
  return lines.length === 0 && rules.length === 0 && agreed === null ? null : { lines, rules, agreed };
}

export type Came =
  | { readonly what: "kept" }
  | { readonly what: "first"; readonly since: Since }
  | { readonly what: "refused"; readonly failure: Failure };

/** Whether a call their own last review left stands as they now say, and whether a reason they typed is not kept. */
function standsIn({ lines, never }: Call, verdict: Verdict): "no" | "yes" | "but its reason" {
  if (verdict.what === "agreed") return "yes";
  if (verdict.what === "rules")
    return never.every(({ broken }, nth) => broken === verdict.broken.includes(nth)) ? "yes" : "no";
  const line = lines.find(({ key }) => key === verdict.line);
  if (line?.answer !== verdict.answer) return "no";
  const said = verdict.said ?? "";
  return said === "" || said === line.change?.said ? "yes" : "but its reason";
}

/** How often it is sent over changes of their own before it is given up, as while another tab goes on. */
const TRIES = 3;

/** Sends what `verdictOn` makes of the call, over the call as `me` read it, or over changes since that are all their own. */
export async function sendReview(
  call: Call,
  verdictOn: (call: Call) => Verdict,
  me: string | null,
  onCall: (call: Call) => void,
): Promise<Came> {
  let over = call;
  for (let tried = 1; ; tried += 1) {
    const verdict = verdictOn(over);
    const sent = await callsApi.review(call.id, over.reviews, verdict);
    if (sent.ok) return { what: "kept" };
    if (sent.code !== "superseded") return { what: "refused", failure: sent };
    const read = await callsApi.call(call.id);
    if (!read.ok) return { what: "refused", failure: read };
    const now = read.body.call;
    const since = changedSince(call, now, me);
    if (since !== null) {
      onCall(now);
      return { what: "first", since };
    }
    if (tried === TRIES || now.reviews <= over.reviews) return { what: "refused", failure: sent };
    const stands = standsIn(now, verdictOn(now));
    if (stands === "yes") return { what: "kept" };
    if (stands === "but its reason") {
      onCall(now);
      return { what: "refused", failure: { code: "unchanged" } };
    }
    over = now;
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
  const [came, setCame] = useState<Exclude<Came, { what: "kept" }> | null>(null);
  // Somebody else's review takes the call off the list read again: what comes after it is known from the one it was on.
  const wasOn = useRef(read);
  useEffect(() => {
    if (read.some(({ id }) => id === call.id)) wasOn.current = read;
  }, [read, call.id]);
  const agree = () =>
    once(() =>
      held(async () => {
        setCame(null);
        const sent = await sendReview(call, () => ({ what: "agreed" }), me, onCall);
        if (sent.what !== "kept") {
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
    /** Forgets what came of the press before; what was said since a drawer opened, where it tells of it, is told. */
    tell: (since: Since | null) => {
      setCame(since === null ? null : { what: "first", since });
    },
  };
}

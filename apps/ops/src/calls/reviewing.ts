// What somebody says of a call, sent over the call as they read it (docs/decisions/0465-calls-reviewed.md). Where
// somebody else reviewed it meanwhile, it is read again and theirs is told, and sending once more counts over it.

import { useHeldReads } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { go } from "@maneman/ui/router";
import type { Failure } from "@maneman/web-kit/refusal";
import { useEffect, useRef, useState } from "react";
import { callPath } from "./call-path.ts";
import { callsApi, type Call, type CallListed, type LastSaid, type Verdict } from "./calls-api.ts";
import { wasTheLast } from "./last-one.ts";

export type Came =
  | { readonly what: "kept"; readonly call: Call }
  /** Somebody else was first: the last review of theirs, and each line and rule that stands otherwise since. */
  | { readonly what: "first"; readonly last: LastSaid; readonly lines: Call["lines"]; readonly rules: Call["never"] }
  | { readonly what: "refused"; readonly failure: Failure };

export async function sendReview(call: Call, verdict: Verdict, onCall: (call: Call) => void): Promise<Came> {
  const sent = await callsApi.review(call.id, call.reviews, verdict);
  if (sent.ok) return { what: "kept", call: sent.body.call };
  if (sent.code !== "superseded") return { what: "refused", failure: sent };
  const now = await callsApi.call(call.id);
  if (!now.ok) return { what: "refused", failure: now };
  onCall(now.body.call);
  const { last, lines, never } = now.body.call;
  if (last === null) return { what: "refused", failure: sent };
  return {
    ...{ what: "first", last },
    lines: lines.filter(({ change }, nth) => JSON.stringify(change) !== JSON.stringify(call.lines[nth]?.change)),
    rules: never.filter(({ broken }, nth) => broken !== call.never[nth]?.broken),
  };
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
        const sent = await sendReview(call, { what: "agreed" }, onCall);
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
    forget: () => {
      setCame(null);
    },
  };
}

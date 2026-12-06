// The client app's use, measured by PostHog once the app has settled (packages/web-kit/usage.ts; docs/posthog/DESIGN.md).
// Every word on the screen is masked and every picture blanked, as the app's screens are about the person. A client
// signed in is measured under the key Home gives (person_key), never their ID; a session that ends, however it ends,
// starts a new person, so a phone handed on never joins the next client to the last; and a client who turned
// measurement off in Profile › Privacy is given no key, and is not measured.
//
// An event holds only the fields below: none can hold a name, a number, an area or an address
// (test/node/front-ends/app-usage.test.ts).

import { captureUsage, forgetUsage, identifyUsage, resumeUsage, startUsage, stopUsage } from "@maneman/web-kit/usage";
import { USAGE_PROJECTS } from "@maneman/web-kit/usage-ids";
import { useEffect, useRef } from "react";
import type { ConsentPurpose } from "../api.ts";

export type AppUsageEvent =
  | {
      readonly name:
        | "visit_rescheduled"
        | "visit_cancelled"
        | "fit_quote_opened"
        | "fit_approved"
        | "payment_started"
        | "payment_made"
        | "payment_failed"
        | "invite_shared"
        | "issue_reported"
        | "alert_opened"
        | "before_after_opened";
    }
  | {
      /** A switch in Profile › Privacy: a consent, or the measurement of the app's use itself. */
      readonly name: "privacy_choice_changed";
      readonly purpose: ConsentPurpose | "usage_measurement";
      readonly on: boolean;
    };

export function usage(event: AppUsageEvent): void {
  const { name, ...properties } = event;
  captureUsage(name, properties);
}

export function startAppUsage(): void {
  startUsage({ project: USAGE_PROJECTS[import.meta.env.MM_ENV], maskAllText: true });
}

/** The session as PostHog needs it: signed in, under a key or none, or signed out. */
export type UsageSession = { readonly kind: "in"; readonly key: string | null } | { readonly kind: "out" };

type UsageStep = "identify" | "stop" | "resume" | "forget";

/**
 * What PostHog is told as the session turns: a key left behind is forgotten, a new key is joined to, and a client
 * with no key is not measured until they have one again. Nothing, while the session stands as it was.
 */
export function nextUsage(last: UsageSession | null, now: UsageSession): readonly UsageStep[] {
  const lastKey = last?.kind === "in" ? last.key : undefined;
  const nowKey = now.kind === "in" ? now.key : undefined;
  if (last?.kind === now.kind && lastKey === nowKey) return [];
  // On opening, PostHog may still hold whoever this browser was last joined to; found signed out, they are let go.
  const identified = last === null ? now.kind === "out" : typeof lastKey === "string";
  const steps: UsageStep[] = identified ? ["forget"] : [];
  if (nowKey === null) steps.push("stop");
  if (typeof nowKey === "string") steps.push(...(identified ? [] : ["resume" as const]), "identify");
  return steps;
}

const STEPS: Readonly<Record<Exclude<UsageStep, "identify">, () => void>> = {
  stop: stopUsage,
  resume: resumeUsage,
  forget: forgetUsage,
};

/** Tells PostHog of each turn of the session; null while it is being checked, or could not be. */
export function useUsage(now: UsageSession | null): void {
  const last = useRef<UsageSession | null>(null);
  const kind = now?.kind;
  const key = now?.kind === "in" ? now.key : undefined;
  useEffect(() => {
    if (kind === undefined) return;
    const session: UsageSession = kind === "in" ? { kind, key: key ?? null } : { kind };
    for (const step of nextUsage(last.current, session)) {
      if (step !== "identify") STEPS[step]();
      else if (typeof key === "string") identifyUsage(key);
    }
    last.current = session;
  }, [kind, key]);
}

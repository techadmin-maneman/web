// A page's first view, told to PostHog before PostHog itself arrives (./usage.ts), which is some seconds after the
// page has loaded: a visitor who left sooner was never counted, and most who come from an ad do. It is the library's
// own $pageview, made by the library's own code for an event's properties and sent as it sends a batch, in a chunk a
// tenth of the size.
//
// The visitor and the session it names are kept where the library keeps them, under its own names, so the library
// goes on under both once it arrives, and so does the next page; it then leaves out its own first view of this page
// (./usage-library.ts). Nothing is told of a page not on show, which the library waits for too; by a browser run by a
// program, where the project leaves those out; or where the browser refuses storage, as the library could not go on
// under the same visitor.

import { isLikelyBot } from "@posthog/browser-common/utils/blocked-uas";
import { getCampaignParams, getEventProperties, getReferrerInfo } from "@posthog/browser-common/utils/event-utils";
import { uuidv7 } from "@posthog/browser-common/utils/uuidv7";
import { cleanUsageEvent } from "./usage-address.ts";
import type { UsageProject } from "./usage-ids.ts";

/** A session ends after half an hour with nothing done, or a day, as the library's does. */
const SESSION_IDLE_MS = 30 * 60_000;
const SESSION_MOST_MS = 24 * 60 * 60_000;

/** What the library keeps of a visitor in this browser, by its own names (posthog-js, lib/src/constants.js). */
interface Kept {
  readonly distinct_id?: string;
  readonly $device_id?: string;
  readonly $user_state?: "anonymous" | "identified";
  /** The session: when something was last done in it, its ID, and when it began. */
  readonly $sesid?: readonly [number | null, string | null, number | null];
}

function sessionOf(kept: Kept, now: number): { readonly id: string; readonly began: number } {
  const [active = null, id = null, began = null] = kept.$sesid ?? [];
  const goesOn =
    active !== null && id !== null && began !== null && now - active < SESSION_IDLE_MS && now - began < SESSION_MOST_MS;
  return goesOn ? { id, began } : { id: uuidv7(), began: now };
}

/** The visitor and their session, kept for the library to go on under; null where the browser refuses storage. */
function visitorNow(token: string, now: number): { readonly kept: Kept; readonly id: string; session: string } | null {
  const key = `ph_${token}_posthog`;
  try {
    const before = (JSON.parse(localStorage.getItem(key) ?? "null") ?? {}) as Kept;
    const id = before.distinct_id ?? uuidv7();
    const session = sessionOf(before, now);
    const kept: Kept = {
      $device_id: id,
      $user_state: "anonymous",
      ...before,
      distinct_id: id,
      $sesid: [now, session.id, session.began],
    };
    localStorage.setItem(key, JSON.stringify(kept));
    return { kept, id, session: session.id };
  } catch {
    return null;
  }
}

/** Tells PostHog of this page's view, outliving the page; the path told of, or null where nothing was. */
export function tellFirstView(project: UsageProject, ownOrigin: string): string | null {
  if (document.visibilityState !== "visible" || (!project.keepBots && isLikelyBot(navigator, []))) return null;
  const now = Date.now();
  const visitor = visitorNow(project.token, now);
  if (visitor === null) return null;
  const identified = visitor.kept.$user_state === "identified";
  const campaign = Object.entries(getCampaignParams(undefined, true)).filter(([, value]) => Boolean(value));
  const event = cleanUsageEvent(
    {
      uuid: uuidv7(),
      event: "$pageview",
      timestamp: new Date(now).toISOString(),
      properties: {
        // As the library is set up (./usage-library.ts): click IDs masked, Google's own app named, no fragment.
        ...getEventProperties(true, undefined, true, true),
        ...getReferrerInfo(),
        ...Object.fromEntries(campaign),
        $lib: "web",
        title: document.title,
        token: project.token,
        distinct_id: visitor.id,
        $device_id: visitor.kept.$device_id,
        $session_id: visitor.session,
        $is_identified: identified,
        // An anonymous visitor makes no person, as the library's person_profiles has it.
        $process_person_profile: identified,
        told_before_library: true,
      },
    },
    ownOrigin,
  );
  fetch(`${ownOrigin}/api/usage/e/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ api_key: project.token, batch: [event] }),
    keepalive: true,
  })
    // Read to its end: one left unread keeps the request open, and Lighthouse then waits on into PostHog's own start.
    .then((answer) => answer.text())
    .catch(() => {
      // Offline, or refused by a blocker: the view goes uncounted, as the library's own would.
    });
  return location.pathname;
}

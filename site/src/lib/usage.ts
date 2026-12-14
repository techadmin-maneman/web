// The site's use, measured by PostHog once the page has settled (packages/web-kit/usage.ts; docs/posthog/DESIGN.md). It
// follows the cookie bar: it starts unless the visitor declined, a Decline stops it at once (./analytics.ts), and one
// made in another tab stops it here too. It never starts on /stop or a payment link's page, as the tags do not.
//
// Recordings hide what is typed and anything marked NOT_RECORDED, and leave our own words. A friend's invite names the
// friend in its heading, its card and its confirmation, so there every word and picture is hidden, as in the app.
//
// Once a WhatsApp code proves the visitor's number, what they do is joined to them under the key the API gave, which
// names nobody, and the key is kept for the pages after; each later page asks the API whether it may still be used, and
// goes on as nobody in particular where it may not, or no answer comes in time.
//
// An event holds only the fields below: none can hold a name, a number, an area or an address
// (test/dom/site-usage.test.ts).

import { captureUsage, forgetUsage, identifyUsage, startUsage, stopUsage } from "@maneman/web-kit/usage";
import { USAGE_PROJECTS } from "@maneman/web-kit/usage-ids";
import type { BookingWindow } from "@rules/config/scheduling.ts";
import { CONSENT_KEY, consentAnswer, tagsStartHere } from "./analytics.ts";
import { checkUsageKey } from "./api.ts";
import { ENVIRONMENT } from "./build.ts";
import { INVITE_PATH_IN_URL } from "./invite.ts";
import { keep, KEY_KEPT, keptKey } from "./usage-key-kept.ts";

/** Which booking page: the site's own /book, a friend's invite at /r/:code, or a city's page, whose hero books. */
export type BookingPage = "book" | "invite" | "city";

export type SiteUsageEvent =
  | { readonly name: "try_on_started" | "try_on_gate_shown" | "try_on_claimed" }
  | { readonly name: "try_on_failed"; readonly failure_code: string }
  | { readonly name: "generate_lead" | "waitlist_submitted"; readonly page: BookingPage }
  | {
      readonly name: "booking_confirmed";
      readonly page: BookingPage;
      readonly state: "booked" | "requested";
      readonly window: BookingWindow;
    }
  | {
      /**
       * Each step of the booking reached once the number is proved and the area known: the visit or the list, the
       * address, and done.
       */
      readonly name: "booking_step";
      readonly page: BookingPage;
      readonly step: "form" | "address" | "done";
      /** Whether the pincode is one we come to; null where the step was reached with no answer for it. */
      readonly served: boolean | null;
    }
  | { readonly name: "whatsapp_click" | "call_click" | "hero_film_watched" };

export function usage(event: SiteUsageEvent): void {
  const { name, ...properties } = event;
  captureUsage(name, properties);
}

/** The booking page this is: a friend's invite, or /book. */
export const bookingPage = (): BookingPage => (INVITE_PATH_IN_URL.test(location.pathname) ? "invite" : "book");

/** How long a page waits to hear whether the key it kept may still be used, before it goes on without it. */
const KEY_CHECK_MS = 3_000;

/** How long a tab goes before it asks again, as the visitor comes back to it, whether its key may still be used. */
const KEY_RECHECK_MS = 60_000;

/**
 * The visitor's number is proved: they are joined to the key the API gave, kept for the pages after. No key, for a
 * test record or someone who turned measurement off, or a visitor who declined, and nothing more is sent from this
 * page. Either way, whoever this browser was joined to before, someone else, is let go first.
 */
export function provedVisitor(given: string | null): void {
  const before = keptKey();
  const key = consentAnswer() === "denied" ? null : given;
  keep(key);
  if (key === null) {
    stopUsage();
    forgetUsage();
    return;
  }
  if (before !== null && before !== key) forgetUsage();
  identifyUsage(key);
}

/** The key let go where the API no longer says it may be used: the page goes on as nobody in particular. */
function letGoUnlessMeasured(kept: string): Promise<void> {
  return checkUsageKey(kept, KEY_CHECK_MS).then((answer) => {
    if (answer.ok || keptKey() !== kept) return;
    keep(null);
    forgetUsage();
  });
}

/** A tab left open while the visitor turned measurement off in the app asks again when they come back to it. */
function askAgainOnReturn(): void {
  let askedAt = Date.now();
  document.addEventListener("visibilitychange", () => {
    const kept = keptKey();
    if (document.visibilityState !== "visible" || kept === null || Date.now() - askedAt < KEY_RECHECK_MS) return;
    askedAt = Date.now();
    void letGoUnlessMeasured(kept);
  });
}

export function startSiteUsage(): void {
  if (!tagsStartHere()) return;
  // A Decline in another tab: this tab's PostHog, which still knows whom it was told, lets go too, or it would write
  // them back to the storage the tabs share.
  window.addEventListener("storage", (event) => {
    if (event.key === CONSENT_KEY && event.newValue === "denied") stopUsage();
    // A key let go in another tab, as once measurement is turned off in the app, is let go here.
    else if (event.key !== KEY_KEPT || event.newValue !== null) return;
    forgetUsage();
  });
  if (consentAnswer() === "denied") return;
  const start = () => {
    const under = keptKey();
    startUsage({
      project: USAGE_PROJECTS[ENVIRONMENT],
      maskAllText: bookingPage() === "invite",
      declined: () => consentAnswer() === "denied",
      firstView: {
        chunk: () => import("@maneman/web-kit/usage-first-view"),
        sameVisitor: () => under === null || keptKey() === under,
      },
    });
  };
  askAgainOnReturn();
  const kept = keptKey();
  if (kept === null) {
    start();
    return;
  }
  void letGoUnlessMeasured(kept).then(start);
}

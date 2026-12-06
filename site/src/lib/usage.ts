// The site's use, measured by PostHog once the page has settled (packages/web-kit/usage.ts; docs/posthog/DESIGN.md). It
// follows the cookie bar: it starts unless the visitor declined, a Decline stops it at once (./analytics.ts), and one
// made in another tab stops it here too. It never starts on /stop or a payment link's page, as the tags do not.
//
// Recordings hide what is typed and anything marked NOT_RECORDED, and leave our own words. A friend's invite names the
// friend in its heading, its card and its confirmation, so there every word and picture is hidden, as in the app.
//
// An event holds only the fields below: none can hold a name, a number, an area or an address
// (test/dom/site-usage.test.ts).

import { captureUsage, startUsage, stopUsage } from "@maneman/web-kit/usage";
import { USAGE_PROJECTS } from "@maneman/web-kit/usage-ids";
import type { BookingWindow } from "@rules/config/scheduling.ts";
import { CONSENT_KEY, consentAnswer, tagsStartHere } from "./analytics.ts";
import { ENVIRONMENT } from "./build.ts";
import { INVITE_PATH_IN_URL } from "./invite.ts";

/** Which booking page: the site's own /book, or a friend's invite at /r/:code. */
export type BookingPage = "book" | "invite";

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
      /** Each step of the booking reached: the pincode's, then the visit or the list, the address, and done. */
      readonly name: "booking_step";
      readonly page: BookingPage;
      readonly step: "pincode" | "form" | "address" | "done";
      /** Whether the pincode is one we come to; null at the pincode's own step, before it is known. */
      readonly served: boolean | null;
    }
  | { readonly name: "whatsapp_click" | "call_click" | "hero_film_watched" };

export function usage(event: SiteUsageEvent): void {
  const { name, ...properties } = event;
  captureUsage(name, properties);
}

/** The booking page this is: a friend's invite, or /book. */
export const bookingPage = (): BookingPage => (INVITE_PATH_IN_URL.test(location.pathname) ? "invite" : "book");

export function startSiteUsage(): void {
  if (!tagsStartHere()) return;
  window.addEventListener("storage", (event) => {
    if (event.key === CONSENT_KEY && event.newValue === "denied") stopUsage();
  });
  if (consentAnswer() === "denied") return;
  startUsage({ project: USAGE_PROJECTS[ENVIRONMENT], maskAllText: bookingPage() === "invite" });
}

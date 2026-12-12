// The named actions Care and Growth pick from in PostHog (docs/posthog/DESIGN.md): each an event we send on purpose, or
// a page opened, under a plain name, so a cohort never depends on a button's label. Written here, reviewed in a pull
// request, and created in the project by scripts/ops/usage-actions.ts, with the project's own capture settings.
// test/node/front-ends/usage-actions.test.ts holds each event the site, the app and the API send to an action.

import { SURFACE_HOSTS } from "./environments.ts";

export type UsageAction =
  | {
      readonly name: string;
      readonly where: "site" | "app" | "server";
      /** Each is a step: the action matches any of them. */
      readonly events: readonly string[];
      /** What an event must carry to count, where one event names several things. */
      readonly properties?: Readonly<Record<string, string | boolean>>;
    }
  | {
      readonly name: string;
      readonly where: "site" | "app";
      /** The page's path, as a regex over the address PostHog is told of (packages/web-kit/usage-address.ts). */
      readonly pageview: string;
    };

/** The end of a page's address: only the campaign tags are left after the path. */
const END = String.raw`(\?.*)?$`;

export const USAGE_ACTIONS: readonly UsageAction[] = [
  { name: "Opened the home page", where: "site", pageview: `^/${END}` },
  { name: "Opened a city page", where: "site", pageview: "^/areas/" },
  { name: "Opened a guide", where: "site", pageview: "^/guides/" },
  // An invite is a booking page too; its code never reaches PostHog, so every invite is /r/.
  { name: "Opened an invite link", where: "site", pageview: `^/r/${END}` },
  { name: "Started booking", where: "site", pageview: `^/(book|r/)${END}` },
  { name: "Watched the hero film", where: "site", events: ["hero_film_watched"] },
  { name: "Started a try-on", where: "site", events: ["try_on_started"] },
  // The gate shows once the photo is in and the looks are made.
  { name: "Uploaded a photo", where: "site", events: ["try_on_gate_shown"] },
  // A look is made for the visitor once their number is proved, one claim a look.
  { name: "Made a try-on look", where: "site", events: ["try_on_claimed"] },
  { name: "Try-on failed", where: "site", events: ["try_on_failed"] },
  { name: "Gave name and number", where: "site", events: ["generate_lead"] },
  { name: "Entered a pincode", where: "site", events: ["booking_step"], properties: { step: "form", served: true } },
  { name: "Area not served", where: "site", events: ["booking_step"], properties: { step: "form", served: false } },
  { name: "Picked a consultation time", where: "site", events: ["booking_step"], properties: { step: "address" } },
  { name: "Booked a consultation", where: "site", events: ["booking_confirmed"] },
  { name: "Joined the waitlist", where: "site", events: ["waitlist_submitted"] },
  { name: "Tapped WhatsApp", where: "site", events: ["whatsapp_click"] },
  { name: "Tapped call", where: "site", events: ["call_click"] },

  // A visit's ID never reaches PostHog: every visit is /visits/:id.
  { name: "Opened a visit", where: "app", pageview: `^/visits/:id${END}` },
  // The page was /hair-systems until the app said "hair patch" (docs/decisions/0387-hair-patch.md).
  { name: "Compared hair patches", where: "app", pageview: `^/hair-(patches|systems)${END}` },
  { name: "Opened photos", where: "app", pageview: `^/photos${END}` },
  { name: "Opened rewards", where: "app", pageview: "^/rewards" },
  { name: "Opened the app", where: "app", pageview: "^/" },
  { name: "Rescheduled", where: "app", events: ["visit_rescheduled"] },
  { name: "Cancelled a visit", where: "app", events: ["visit_cancelled"] },
  { name: "Opened the fit quote", where: "app", events: ["fit_quote_opened"] },
  { name: "Approved the fit", where: "app", events: ["fit_approved"] },
  { name: "Started paying", where: "app", events: ["payment_started"] },
  { name: "Paid in the app", where: "app", events: ["payment_made"] },
  { name: "Payment failed", where: "app", events: ["payment_failed"] },
  { name: "Shared an invite", where: "app", events: ["invite_shared"] },
  { name: "Raised an issue", where: "app", events: ["issue_reported"] },
  // An alert opened from the app's inbox.
  { name: "Opened an alert", where: "app", events: ["alert_opened"] },
  { name: "Opened before and after", where: "app", events: ["before_after_opened"] },
  { name: "Changed a privacy choice", where: "app", events: ["privacy_choice_changed"] },

  { name: "Consultation booked", where: "server", events: ["consultation_booked"] },
  { name: "Consultation done", where: "server", events: ["consultation_done"] },
  { name: "Fit booked", where: "server", events: ["fit_booked"] },
  { name: "Fit done", where: "server", events: ["fit_done"] },
  { name: "First fit paid", where: "server", events: ["first_fit_paid"] },
  { name: "Service paid", where: "server", events: ["service_paid"] },
  { name: "Refunded", where: "server", events: ["refunded"] },
  { name: "Visit missed", where: "server", events: ["visit_missed"] },
  { name: "Issue raised", where: "server", events: ["issue_raised"] },
  { name: "Cohort message sent", where: "server", events: ["cohort_message_sent"] },
  { name: "Paid by link", where: "server", events: ["first_fit_paid", "service_paid"], properties: { by_link: true } },
];

const hostPattern = (host: string) => host.replaceAll(".", String.raw`\.`);

/** Where each surface's pages are, in production: the one project PostHog keeps. */
const ORIGINS: Readonly<Record<"site" | "app", string>> = {
  site: `https://(www\\.)?${hostPattern(SURFACE_HOSTS.production.public)}`,
  app: `https://${hostPattern(SURFACE_HOSTS.production.client)}`,
};

export interface UsageActionStep {
  readonly event: string;
  readonly url?: string;
  readonly url_matching?: "regex";
  readonly properties?: readonly {
    readonly key: string;
    readonly value: string | boolean;
    readonly operator: "exact";
    readonly type: "event";
  }[];
}

/** The action's steps, as PostHog's API takes them. */
export function usageActionSteps(action: UsageAction): readonly UsageActionStep[] {
  if ("pageview" in action) {
    return [{ event: "$pageview", url: `^${ORIGINS[action.where]}${action.pageview.slice(1)}`, url_matching: "regex" }];
  }
  const { properties } = action;
  return action.events.map((event) =>
    properties === undefined
      ? { event }
      : {
          event,
          properties: Object.entries(properties).map(([key, value]) => ({
            key,
            value,
            operator: "exact" as const,
            type: "event" as const,
          })),
        },
  );
}

/** An event as PostHog recorded it: its name, the page's address and what it carried. */
export interface RecordedEvent {
  readonly event: string;
  readonly url: string | null;
  readonly properties: Readonly<Record<string, unknown>>;
}

/**
 * The named action an event is, as PostHog would count it. Where several are, the one that asks most of it; between
 * equals, the first listed, so a page's own name is listed before a wider one.
 */
export function usageActionNameOf(recorded: RecordedEvent): string | null {
  let best: { readonly name: string; readonly asks: number } | null = null;
  for (const action of USAGE_ACTIONS) {
    for (const step of usageActionSteps(action)) {
      const asks = step.properties ?? [];
      const matches =
        step.event === recorded.event &&
        (step.url === undefined || new RegExp(step.url).test(recorded.url ?? "")) &&
        asks.every(({ key, value }) => recorded.properties[key] === value);
      if (matches && (best === null || asks.length > best.asks)) best = { name: action.name, asks: asks.length };
    }
  }
  return best?.name ?? null;
}

/**
 * The project's own capture settings (docs/posthog/DESIGN.md, 5.2 and 5.5): recordings over two seconds; clicks and dead clicks; no console, network, errors, web vitals, heatmaps or surveys; no IP address kept.
 * PostHog records every tab the site or the app chose to: the share each chooses, `recordingRate` in
 * packages/web-kit/usage-ids.ts, is the lever on the free plan's 5,000 recordings a month.
 */
export const USAGE_PROJECT_SETTINGS = {
  session_recording_opt_in: true,
  session_recording_sample_rate: "1.00",
  session_recording_minimum_duration_milliseconds: 2000,
  // PostHog reads a page's domain from its Origin, which the forwarder leaves behind: with a list, it records nobody.
  recording_domains: null,
  capture_console_log_opt_in: false,
  capture_performance_opt_in: false,
  autocapture_opt_out: false,
  capture_dead_clicks: true,
  autocapture_exceptions_opt_in: false,
  autocapture_web_vitals_opt_in: false,
  heatmaps_opt_in: false,
  surveys_opt_in: false,
  anonymize_ips: true,
} as const;

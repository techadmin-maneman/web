// The site's analytics: GA4, the Google Ads conversion tag and the Meta Pixel,
// each loaded only when its ID is set for this environment (analytics-ids.ts).
//
// Every event goes onto GA's dataLayer queue whether or not a tag is loaded,
// so the browser tests can read exactly what would be sent. No event carries a
// name, a number or an image: the types below allow nothing else. The one
// exception is a lead's number, hashed with SHA-256 in the browser, which Google's
// enhanced conversions match the lead by; it is never sent once the visitor has
// declined (docs/decisions/0288-attribution-and-conversions.md).
//
// The referral landing's address holds a person's invite code, so no tag reads
// it: Google's tags are given the address without the code, and the Meta Pixel,
// which reports the address as it stands, is not loaded there. No tag is given
// an address's fragment, where /stop keeps its token, and none loads on /stop.
//
// What a booking says of the person, the area they live in, reaches no tag:
// each event goes without it.
//
// The tags start with consent granted, and a visitor's Decline on the cookie bar
// switches them off: Google's consent is updated to denied, a Meta Pixel already
// running on the page has its consent revoked and is sent no more events, and the
// Pixel is never loaded on a page after it (CONSENT_KEY; ADR 0288). PostHog follows the same answer (./usage.ts),
// and is told each event without the area or the number.

import { scriptAddress } from "@maneman/web-kit/trusted-scripts";
import { captureUsage, forgetUsage, resumeUsage, stopUsage } from "@maneman/web-kit/usage";
import { CAMPAIGN_TAGS } from "@maneman/web-kit/usage-address";
import type { BookingWindow } from "@rules/config/scheduling.ts";
import { ANALYTICS_IDS } from "./analytics-ids.ts";
import { fromOurPage } from "./attribution.ts";
import { ENVIRONMENT } from "./build.ts";
import { INVITE_PATH_IN_URL } from "./invite.ts";
import { keep } from "./usage-key-kept.ts";
import type { SiteUsageEvent } from "./usage.ts";

/** Which booking page: the site's own /book, a friend's invite at /r/:code, or a city's page, whose hero books. */
type BookingPage = "book" | "invite" | "city";

type AnalyticsEvent =
  /**
   * The try-on's steps, for GA4's funnel alone: none is a lead, and none reaches Meta or Google Ads. The look reaching
   * WhatsApp, the one try-on signal our ads use, is known only to the server, which sends it
   * (docs/decisions/0362-tryon-look-shared.md).
   */
  | { readonly name: "try_on_started" | "try_on_gate_shown" | "try_on_claimed" }
  | { readonly name: "try_on_failed"; readonly failure_code: string }
  | {
      /**
       * A lead: Book pressed for a pincode we serve, on /book's first step or a city page's hero, or a booking on an
       * invite's page, which has no first step of its own.
       */
      readonly name: "generate_lead";
      readonly page: BookingPage;
      /** Where on the page the form was: a city page's hero (docs/decisions/0364-the-form-in-the-city-hero.md). */
      readonly form_location?: "hero";
      /** The ID the server's copy for Meta carries, so Meta counts the two once. */
      readonly event_id: string;
      /** The number, hashed in the browser for Google's enhanced conversions; null where there is none. */
      readonly phone_hash: string | null;
    }
  | {
      readonly name: "booking_confirmed";
      readonly page: BookingPage;
      readonly area: string;
      readonly window: BookingWindow;
      /** "requested" while self-serve booking is off and ops fix the hour. */
      readonly state: "booked" | "requested";
    }
  | { readonly name: "waitlist_submitted"; readonly page: BookingPage; readonly area: string | null }
  /** A WhatsApp chat or a call begun from a link on the page. */
  | { readonly name: "whatsapp_click" | "call_click"; readonly page_path: string };

type Command = (...args: unknown[]) => void;

declare global {
  interface Window {
    dataLayer?: unknown[];
    fbq?: Command & {
      callMethod?: Command;
      queue?: unknown[];
      push?: Command;
      loaded?: boolean;
      version?: string;
      disablePushState?: boolean;
    };
    _fbq?: Window["fbq"];
  }
}

/** Query parameters a page address may keep: the campaign tags, and outside production the preview switches. */
const PREVIEW_SWITCHES = new Set(["state", "kind"]);
const kept = (key: string) => CAMPAIGN_TAGS.test(key) || (ENVIRONMENT !== "production" && PREVIEW_SWITCHES.has(key));

// gtag.js reads each command as an `arguments` object, not an array.
function gtag(..._args: unknown[]): void {
  // eslint-disable-next-line prefer-rest-params
  (window.dataLayer ??= []).push(arguments);
}

function loadScript(src: string): void {
  const script = document.createElement("script");
  script.async = true;
  script.src = scriptAddress(src);
  document.head.append(script);
}

/** Meta's loader, as its snippet defines it: commands queue until fbevents.js arrives. */
function startMetaPixel(pixelId: string): void {
  const fbq: NonNullable<Window["fbq"]> = function (this: unknown) {
    // eslint-disable-next-line prefer-rest-params
    if (fbq.callMethod) fbq.callMethod(...arguments);
    // eslint-disable-next-line prefer-rest-params
    else fbq.queue?.push(arguments);
  };
  // The booking page writes each of its steps into the history; the pixel would count each as a page view.
  Object.assign(fbq, { push: fbq, loaded: true, version: "2.0", queue: [], disablePushState: true });
  window.fbq = fbq;
  window._fbq ??= fbq;
  loadScript("https://connect.facebook.net/en_US/fbevents.js");
  // Automatic collection reads the page's buttons and meta tags, a referrer's first name among them.
  fbq("set", "autoConfig", false, pixelId);
  fbq("init", pixelId);
  fbq("track", "PageView");
}

/** The address as the tags are told it: its fragment and an invite's code taken out. */
function reportedAddress(address: string): string {
  return (address.split("#")[0] ?? "").replace(INVITE_PATH_IN_URL, "/r/");
}

/** Where the visitor's answer to the site's ad and measurement cookies is kept, "granted" once they agree. */
export const CONSENT_KEY = "mm-ad-consent";

/** The visitor's answer to the ad tags: granted, denied, or null while they have not answered. */
export function consentAnswer(): "granted" | "denied" | null {
  try {
    const kept = localStorage.getItem(CONSENT_KEY);
    return kept === "granted" || kept === "denied" ? kept : null;
  } catch {
    // Storage refused, as in a private window: no answer kept.
    return null;
  }
}

/** Whether the tags may run: until the visitor declines, they may. */
const consented = (): boolean => consentAnswer() !== "denied";

/**
 * The visitor's answer, kept, and the tags told. Nothing is kept where storage is refused, and the bar asks again on the
 * next page.
 */
export function answerConsent(answer: "granted" | "denied"): void {
  try {
    localStorage.setItem(CONSENT_KEY, answer);
  } catch {
    // Not kept; the tags are told for this page alone.
  }
  applyConsent(answer);
}

/**
 * This page's tags told an answer, given here or in another tab: Google's consent updated, and the Meta Pixel started,
 * or let go on, once they agree and stopped once they decline.
 */
export function applyConsent(answer: "granted" | "denied"): void {
  gtag("consent", "update", {
    ad_storage: answer,
    ad_user_data: answer,
    ad_personalization: answer,
    analytics_storage: answer,
  });
  const ids = ANALYTICS_IDS[ENVIRONMENT];
  const onInvite = INVITE_PATH_IN_URL.test(location.pathname);
  // A Pixel already running on the page stops at a Decline and goes on at an Accept; else an Accept starts it.
  if (window.fbq !== undefined) window.fbq("consent", answer === "granted" ? "grant" : "revoke");
  else if (answer === "granted" && ids.metaPixel !== null && !onInvite) startMetaPixel(ids.metaPixel);
  // PostHog stops at once at a Decline, and the key a proved number is measured under goes, the site's copy and
  // PostHog's own; at an Accept, one that was stopped on this page goes on.
  if (answer === "denied") {
    stopUsage();
    forgetUsage();
    keep(null);
  } else resumeUsage();
}

/** The page whose address carries the token that stops a person's messages. */
const STOP_PATH = "/stop";

/**
 * A payment link's pages, whose address the site's Worker never lets hold its token: no tag starts as they open, as on
 * /stop, a client's own link (docs/decisions/0300-payment-links-on-whatsapp.md). An Accept there starts them, as there.
 */
const PAY_PATH = /^\/pay(?:-again)?(?:\/|$)/;

/** Whether the tags, and PostHog, start as this page opens: never on /stop or a payment link's pages. */
export const tagsStartHere = (): boolean => location.pathname !== STOP_PATH && !PAY_PATH.test(location.pathname);

/** What an event says of the person, which no tag is given as a parameter: the area, and the hashed number. */
const PERSONAL_PARAMETERS = new Set(["area", "phone_hash"]);

const withoutPersonal = (parameters: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(parameters).filter(([key]) => !PERSONAL_PARAMETERS.has(key)));

/**
 * Removes any query parameter that is not a campaign tag from the address, so
 * no tag reads a name or number someone put in a link; and the campaign tags too
 * from a page opened from another of ours, where an ad's browser copied them, so
 * no tag counts a second campaign. Runs before the tags load.
 */
function clearUnknownParameters(): void {
  const url = new URL(location.href);
  const inside = fromOurPage(url, document.referrer);
  const unknown = [...url.searchParams.keys()].filter((key) => !kept(key) || (inside && CAMPAIGN_TAGS.test(key)));
  if (unknown.length === 0) return;
  for (const key of unknown) url.searchParams.delete(key);
  history.replaceState(history.state, "", url);
}

export function startAnalytics(): void {
  clearUnknownParameters();
  window.dataLayer ??= [];
  if (!tagsStartHere()) return;
  const ids = ANALYTICS_IDS[ENVIRONMENT];
  const agreed = consented() ? "granted" : "denied";
  gtag("consent", "default", {
    ad_storage: agreed,
    ad_user_data: agreed,
    ad_personalization: agreed,
    analytics_storage: agreed,
  });
  const googleTag = ids.ga4 ?? ids.googleAds?.id;
  if (googleTag !== undefined) {
    loadScript(`https://www.googletagmanager.com/gtag/js?id=${googleTag}`);
    gtag("js", new Date());
  }
  gtag("set", { page_location: reportedAddress(location.href) });
  // Outside production, GA4 marks every hit as debug traffic.
  if (ids.ga4 !== null) gtag("config", ids.ga4, ENVIRONMENT === "production" ? {} : { debug_mode: true });
  if (ids.googleAds !== null) gtag("config", ids.googleAds.id);
  const onInvite = INVITE_PATH_IN_URL.test(location.pathname);
  if (ids.metaPixel !== null && !onInvite && agreed === "granted") startMetaPixel(ids.metaPixel);
}

/** Ours that GA4 alone is sent: the try-on's steps, which no ad platform is told of. */
const GA4_ONLY: ReadonlySet<AnalyticsEvent["name"]> = new Set([
  "try_on_started",
  "try_on_gate_shown",
  "try_on_claimed",
  "try_on_failed",
]);

/** Meta's standard event for each of ours that is one; the rest go to it as custom events. */
const META_EVENT: Partial<Record<AnalyticsEvent["name"], string>> = {
  generate_lead: "Lead",
  whatsapp_click: "Contact",
  call_click: "Contact",
};

/** What PostHog is told of an event: its name and the few fields SiteUsageEvent allows, never the area or the number. */
function usageOf(event: AnalyticsEvent): SiteUsageEvent {
  switch (event.name) {
    case "generate_lead":
    case "waitlist_submitted":
      return { name: event.name, page: event.page };
    case "booking_confirmed":
      return { name: event.name, page: event.page, state: event.state, window: event.window };
    case "try_on_failed":
      return { name: event.name, failure_code: event.failure_code };
    case "try_on_started":
    case "try_on_gate_shown":
    case "try_on_claimed":
    case "whatsapp_click":
    case "call_click":
      return { name: event.name };
  }
}

export function track(event: AnalyticsEvent): void {
  const { name: told, ...usageFields } = usageOf(event);
  captureUsage(told, usageFields);
  const { name, ...all } = event;
  const parameters = withoutPersonal(all);
  if (event.name === "generate_lead" && event.phone_hash !== null && consented()) {
    gtag("set", "user_data", { sha256_phone_number: event.phone_hash });
  }
  gtag("event", name, parameters);

  // A lead is the conversion the Google Ads tag counts, by its event ID; a call reaches Google Ads from GA4.
  const ads = ANALYTICS_IDS[ENVIRONMENT].googleAds;
  if (ads !== null && event.name === "generate_lead") {
    gtag("event", "conversion", { send_to: `${ads.id}/${ads.bookingLabel}`, transaction_id: event.event_id });
  }

  // Nothing more reaches Meta from a page whose visitor declined, the Pixel already running included, nor any of the
  // try-on's steps, which are GA4's alone.
  if (window.fbq === undefined || !consented() || GA4_ONLY.has(name)) return;
  const standard = META_EVENT[name];
  if (standard === undefined) window.fbq("trackCustom", name, parameters);
  else if (event.name === "generate_lead") window.fbq("track", standard, {}, { eventID: event.event_id });
  else window.fbq("track", standard);
}

/** A number as Google's enhanced conversions take it: its E.164 form, "+91" and the ten digits, hashed with SHA-256. */
export async function phoneHash(tenDigits: string): Promise<string | null> {
  if (!/^[6-9]\d{9}$/.test(tenDigits) || !("subtle" in crypto)) return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`+91${tenDigits}`));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * GA4's IDs for this browser and its session, as its cookies hold them, so the server can tell GA4 of what happens
 * after the page is left: the client ID from _ga ("GA1.1.<id>.<time>"), and
 * the session's start from the stream's own cookie, in either of the forms gtag writes ("GS1.1.<session>.…" or
 * "GS2.1.s<session>$…"); no session where the build has no stream to name its cookie. Null for a visitor who declined,
 * or a browser with no _ga cookie.
 */
export function gaIds(cookies: string = document.cookie): { clientId: string; sessionId: string | null } | null {
  if (!consented()) return null;
  const read = (name: string) =>
    cookies
      .split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${name}=`))
      ?.slice(name.length + 1);
  const client = /^GA\d\.\d\.(\d{1,12}\.\d{9,11})$/.exec(read("_ga") ?? "")?.[1];
  if (client === undefined) return null;
  const ga4 = ANALYTICS_IDS[ENVIRONMENT].ga4;
  const stream = (ga4 === null ? undefined : read(`_ga_${ga4.replace(/^G-/, "")}`)) ?? "";
  const session = /^GS1\.\d\.(\d{9,11})\./.exec(stream)?.[1] ?? /^GS2\.\d\.s(\d{9,11})\$/.exec(stream)?.[1];
  return { clientId: client, sessionId: session ?? null };
}

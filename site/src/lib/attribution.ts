// What a landing says of where the visitor came from (docs/decisions/0288-attribution-and-conversions.md): the
// campaign's tags, Google's and Meta's click IDs, Meta's cookies where the Pixel set them, any code of ours, the page
// before and the page landed on. Never a query string, which could hold anything. site/src/lib/visit.ts keeps it.
// The browser inside Instagram and Facebook writes the ad's own tags onto every page of ours opened after the landing:
// those are no new landing (docs/decisions/0399-one-tap-on-an-ad-one-landing.md).

import type { Attribution } from "./api.ts";

const UTM = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"] as const;
const CLICK_IDS = ["gclid", "gbraid", "wbraid", "fbclid"] as const;
const TAGS = [...UTM, ...CLICK_IDS] as const;

/** Codes of ours a link may carry: a friend's or a partner's invite, a society's, an offer's. */
const CODES = ["ref", "soc", "offer"] as const;

/**
 * What a landing carries that a campaign put there: only such a landing is a new last touch. Meta adds its click ID to
 * any link tapped in its apps, so on its own that is no campaign's.
 */
const CAMPAIGN = [...UTM, "gclid", "gbraid", "wbraid", ...CODES] as const;

const MAX = { tag: 200, clickId: 500, code: 20, referrer: 500, path: 500 };

/** A cookie's value, or undefined. */
function cookie(cookies: string, name: string): string | undefined {
  for (const pair of cookies.split(";")) {
    const [key, value] = pair.trim().split("=");
    if (key !== name || value === undefined || value === "") continue;
    try {
      return decodeURIComponent(value);
    } catch {
      // A cookie written badly is no cookie: the form it goes with is sent all the same.
      return undefined;
    }
  }
  return undefined;
}

/**
 * A touch with Meta's cookies as the browser holds them now. The Pixel sets them after the page is first read, so a
 * landing reported, or a lead sent, reads them again; one the browser does not hold leaves the touch's own.
 */
export function withMetaCookies<T extends Partial<Attribution>>(touch: T, cookies: string): T {
  const fbp = cookie(cookies, "_fbp");
  const fbc = cookie(cookies, "_fbc");
  return {
    ...touch,
    ...(fbp === undefined ? {} : { fbp: fbp.slice(0, MAX.clickId) }),
    ...(fbc === undefined ? {} : { fbc: fbc.slice(0, MAX.clickId) }),
  };
}

/** Whether a page was opened from another of ours. */
export const fromOurPage = (url: URL, referrer: string): boolean =>
  referrer !== "" && new URL(referrer).origin === url.origin;

/** A tag as its campaign meant it: a "+" read as the space it stands for, and nothing for a macro left unfilled. */
function tagOf(written: string): string {
  const value = written.replace(/[+\s]+/g, " ").trim();
  return /\{\{.*\}\}|^\{.*\}$/.test(value) ? "" : value;
}

/** What this page view says about where the visit came from, and Meta's cookies as the browser holds them. */
export function attributionFrom(url: URL, referrer: string, cookies: string): Attribution {
  // A payment link's address is kept as /pay alone: its token is the client's
  // (docs/decisions/0300-payment-links-on-whatsapp.md).
  const path = url.pathname.startsWith("/pay/") ? "/pay" : url.pathname;
  const found: Attribution = { landing_path: path.slice(0, MAX.path) };
  const inside = fromOurPage(url, referrer);
  for (const tag of inside ? [] : TAGS) {
    const value = url.searchParams.get(tag) ?? "";
    const kept = tag.startsWith("utm_") ? tagOf(value).slice(0, MAX.tag) : value.slice(0, MAX.clickId);
    if (kept !== "") found[tag] = kept;
  }
  for (const code of CODES) {
    const value = url.searchParams.get(code);
    if (value !== null && /^[A-Za-z0-9]{3,16}$/.test(value)) found[code] = value.slice(0, MAX.code);
  }
  // A society's code as a link to the try-on may carry it, /try?s=<code>, where its own link carries none.
  const society = url.searchParams.get("s");
  if (found.soc === undefined && society !== null && /^[A-Za-z0-9]{3,16}$/.test(society)) {
    found.soc = society.slice(0, MAX.code);
  }
  Object.assign(found, withMetaCookies({}, cookies));
  // Only another site counts as a referrer; the path alone, with no query.
  if (referrer !== "" && !inside) {
    const from = new URL(referrer);
    found.referrer = `${from.origin}${from.pathname}`.slice(0, MAX.referrer);
  }
  return found;
}

/** Whether a landing carries anything a campaign put there. */
export const carriesCampaign = (touch: Attribution): boolean => CAMPAIGN.some((key) => touch[key] !== undefined);

/** The click a landing came by: Google's, or where it has none Meta's. A gbraid or a wbraid is not one per click. */
export const clickOf = (touch: Attribution): string | undefined => touch.gclid ?? touch.fbclid;

/**
 * Whether a page is a landing its visitor already made, by one of the `clicks` they came by, or by the tags of the ad
 * they last landed from and nothing of its own: the ad's browser wrote those there, as a tap on the ad brings a click
 * ID. One with a code of ours never is.
 */
export function sameAd(touch: Attribution, last: Attribution, clicks: readonly (string | undefined)[]): boolean {
  if (CODES.some((key) => touch[key] !== undefined)) return false;
  const click = clickOf(touch);
  if (click !== undefined) return clicks.includes(click);
  return (
    (touch.utm_content !== undefined || touch.utm_term !== undefined) &&
    CLICK_IDS.every((key) => touch[key] === undefined) &&
    (["utm_source", "utm_content", "utm_term"] as const).every((key) => touch[key] === last[key])
  );
}

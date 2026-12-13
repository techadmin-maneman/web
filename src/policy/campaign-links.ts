// The links Growth make for a campaign (docs/decisions/0288-attribution-and-conversions.md, docs/tracking.md): a
// society activation's, at /s/<slug>, and an offer's for an ad, a post or a newsletter, at /o/<slug>. Each sends the
// visitor to the page chosen as it was made (docs/decisions/0351-a-campaign-links-landing.md) with its campaign tags,
// so the touch they make carries them, and with its code. The tags follow one vocabulary: small letters and hyphens, a
// source and a medium from the lists below.

export type LinkKind = "society" | "offer";

/** Where an offer link is put. */
export const OFFER_SOURCES = [
  "google",
  "meta",
  "chatgpt",
  "reddit",
  "youtube",
  "whatsapp",
  "newsletter",
  "partner",
] as const;

/** How it is put there: a paid ad, an unpaid post, an e-mail, or print. */
export const OFFER_MEDIUMS = ["cpc", "paid_social", "social", "email", "offline"] as const;

/** A society's tags are fixed. */
export const SOCIETY_SOURCE = "society";
export const SOCIETY_MEDIUM = "offline";

/** A slug or a campaign: small letters and digits, words joined by single hyphens. */
export const TAG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const SLUG_MAX = 40;
export const CAMPAIGN_MAX = 80;

/**
 * The pages a link may send its visitor to: /book, the home page, the try-on, the range, one of the four hair systems,
 * or its city's Areas page.
 */
export const LANDINGS = [
  "book",
  "home",
  "try",
  "range",
  "essential",
  "active",
  "natural",
  "celebrity",
  "areas",
] as const;
export type Landing = (typeof LANDINGS)[number];

/** A city's address under /areas/, as the site names its pages (site/src/lib/cities.ts): "gurgaon", "navi-mumbai". */
export const areasSlug = (city: string): string =>
  city
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-");

/**
 * A landing as mm-api answers it and the site's Worker redirects to: one of these pages of our own, with or without a
 * query, and never another host's, so a link can send no visitor off the site.
 */
export const LANDING_PAGE = /^\/(?:book|try|hair-(?:patches|systems)(?:\/[a-z]+)?|areas\/[a-z0-9-]+)?(?:\?|$)/;

/** Each page's path, but an Areas page's, which is its city's. */
const PATHS: Readonly<Record<Exclude<Landing, "areas">, string>> = {
  book: "/book",
  home: "/",
  try: "/try",
  range: "/hair-patches",
  essential: "/hair-patches/essential",
  active: "/hair-patches/active",
  natural: "/hair-patches/natural",
  celebrity: "/hair-patches/celebrity",
};

/** The page itself, with nothing on it: an Areas page needs the link's city, which a link that names none lacks. */
export function landingPath(landing: Landing, city: string | null): string {
  if (landing !== "areas") return PATHS[landing];
  return city === null ? PATHS.book : `/areas/${areasSlug(city)}`;
}

/** Each link's path prefix on the site. */
export const LINK_PATH: Readonly<Record<LinkKind, string>> = { society: "/s/", offer: "/o/" };

/** Words as a slug: "Green Valley Towers" is green-valley-towers. */
export function slugFrom(words: string): string {
  return words
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SLUG_MAX)
    .replace(/-+$/, "");
}

/** A society activation's campaign: its slug and its day, green-valley-towers-20261122. */
export const societyCampaign = (slug: string, heldDate: string): string => `${slug}-${heldDate.replaceAll("-", "")}`;

/**
 * Where a link sends the visitor: its page with the link's tags and code, which the visitor's touch keeps for a booking
 * made later; and to /book a society's pincode, which /book fills in and checks, so a resident goes straight to a time.
 */
export function landingOf(link: {
  readonly kind: LinkKind;
  readonly landing: Landing;
  readonly city: string | null;
  readonly code: string;
  readonly utmSource: string;
  readonly utmMedium: string;
  readonly utmCampaign: string;
  readonly pincode: string | null;
}): string {
  const query = new URLSearchParams({
    utm_source: link.utmSource,
    utm_medium: link.utmMedium,
    utm_campaign: link.utmCampaign,
    [link.kind === "society" ? "soc" : "offer"]: link.code,
  });
  const page = landingPath(link.landing, link.city);
  if (link.kind === "society" && link.pincode !== null && page === "/book") query.set("pincode", link.pincode);
  return `${page}?${query.toString()}`;
}

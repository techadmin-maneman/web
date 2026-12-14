// What PostHog is told of an address. A page's address can carry what names a person: an invite's code in /r/<code>,
// /stop's token in its fragment, a pincode in /book's query, a visit's or an issue's ID in the app's paths. PostHog
// is told each of our own addresses without them, and of another site's only its origin, as a search page's address
// holds what was searched for. Every address an event carries is cleaned, the session recording's included; and a
// recording keeps no place the pointer was over something it leaves out, which would say what was chosen there. Nor is
// it told what was searched for, which a search page's address may say and PostHog reads out of it.

/**
 * Query parameters an address may keep: the campaign tags. Google's own (gad_*, _gl, dclid) stay for gtag to read on
 * the site, or GA4 loses the campaign of an ad's visit.
 */
export const CAMPAIGN_TAGS = /^(utm_[a-z]+|gclid|gbraid|wbraid|dclid|fbclid|gad_[a-z_]+|_gl)$/;

const ID = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|MM-[A-Z]+-\d+)$/i;
const ADDRESS = /^(https?:\/\/|\/)/;
const SITE_ADDRESS = /^(\d+\.\d+\.\d+\.\d+|localhost)$/;

/** The host and the ones beside it, maneman.in and app.maneman.in; a local server is its own alone. */
function ours(host: string, ownHost: string): boolean {
  if (host === ownHost) return true;
  if (SITE_ADDRESS.test(ownHost)) return false;
  const base = ownHost.split(".").slice(-2).join(".");
  return host === base || host.endsWith(`.${base}`);
}

function cleanPath(path: string): string {
  const parts = path.split("/");
  if (parts[1] === "r") return "/r/";
  return parts.map((part) => (ID.test(part) ? ":id" : part)).join("/");
}

/** The address as PostHog is told it: as given, relative or whole, without what could name a person. */
export function usageAddress(address: string, ownOrigin: string): string {
  const relative = address.startsWith("/") && !address.startsWith("//");
  let url: URL;
  try {
    url = new URL(address, ownOrigin);
  } catch {
    return "";
  }
  if (!relative && !ours(url.hostname, new URL(ownOrigin).hostname)) return url.origin;
  const tags = new URLSearchParams([...url.searchParams].filter(([key]) => CAMPAIGN_TAGS.test(key))).toString();
  const path = `${cleanPath(url.pathname)}${tags === "" ? "" : `?${tags}`}`;
  return relative ? path : `${url.origin}${path}`;
}

type Properties = Record<string, unknown>;

/** What was searched for, where a search page says: "ph_keyword", and as each event says of the session and the visitor. */
const SEARCHED = "ph_keyword";

export const withoutSearched = (properties: object): Properties =>
  Object.fromEntries(Object.entries(properties).filter(([key]) => !key.endsWith(SEARCHED)));

function cleanStrings(properties: Properties, ownOrigin: string): Properties {
  return Object.fromEntries(
    Object.entries(withoutSearched(properties)).map(([key, value]) => [
      key,
      typeof value === "string" && ADDRESS.test(value) ? usageAddress(value, ownOrigin) : value,
    ]),
  );
}

/** rrweb's entry of a page's address, and what it calls an element the recording leaves out. */
const META = 4;
const LEFT_OUT = -1;

interface Entry {
  readonly type?: unknown;
  readonly data?: { readonly href?: unknown; readonly positions?: unknown };
}

/**
 * A recording's entries, the page's own address in each meta entry cleaned, and each place the pointer was over what is
 * not recorded (NOT_RECORDED, ./usage.ts) left out: an entry of those alone goes whole, as its player needs one.
 */
function cleanSnapshot(entries: unknown[], ownOrigin: string): unknown[] {
  return entries.flatMap((entry) => {
    if (typeof entry !== "object" || entry === null) return [entry];
    const { type, data } = entry as Entry;
    if (type === META && typeof data?.href === "string") {
      return [{ ...entry, data: { ...data, href: usageAddress(data.href, ownOrigin) } }];
    }
    if (!Array.isArray(data?.positions)) return [entry];
    const positions = (data.positions as { id?: unknown }[]).filter(({ id }) => id !== LEFT_OUT);
    return positions.length === 0 ? [] : [{ ...entry, data: { ...data, positions } }];
  });
}

/** What an event sets on the person, cleaned where it is an object. */
function cleanSet(value: unknown, ownOrigin: string): unknown {
  return typeof value === "object" && value !== null ? cleanStrings(value as Properties, ownOrigin) : value;
}

/** Whether the event was on an invite's page, /r/<code>, whose title names who sent it. */
function onInvite(properties: Properties, ownOrigin: string): boolean {
  const address = properties.$current_url ?? properties.$pathname;
  if (typeof address !== "string") return false;
  try {
    return new URL(address, ownOrigin).pathname.split("/")[1] === "r";
  } catch {
    return false;
  }
}

/**
 * The event with every address it carries cleaned: its properties, what it sets on the person (inside its properties
 * and beside them, where PostHog keeps it), and its recording. An invite's page's title is left out.
 */
export function cleanUsageEvent<E extends { properties: Properties; $set?: unknown; $set_once?: unknown }>(
  event: E,
  ownOrigin: string,
): E {
  const properties = cleanStrings(event.properties, ownOrigin);
  if (onInvite(event.properties, ownOrigin)) delete properties.title;
  for (const key of ["$set", "$set_once"]) {
    if (key in properties) properties[key] = cleanSet(properties[key], ownOrigin);
  }
  if (Array.isArray(properties.$snapshot_data)) {
    properties.$snapshot_data = cleanSnapshot(properties.$snapshot_data, ownOrigin);
  }
  const cleaned: E = { ...event, properties };
  if ("$set" in event) cleaned.$set = cleanSet(event.$set, ownOrigin);
  if ("$set_once" in event) cleaned.$set_once = cleanSet(event.$set_once, ownOrigin);
  return cleaned;
}

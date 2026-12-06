// The words the Words page published for an environment, which the site's build lays over its copy
// (docs/decisions/0127-publishing-the-words.md): read from that environment's own site, past Access on staging. A
// build that cannot read them stops, so a deploy never puts the code's wording back over what was published. With
// them come Customer Care's times, which the site gives as its opening hours; the cities ops serve, which have the
// site's city pages (docs/decisions/0325-search-pages-and-opening-hours.md); and how long ops book a consultation and
// fit in one visit for, which the build lays over the site's own length for it, though no line names it now
// (docs/decisions/0346-the-sites-visit-lengths.md, decision 4).

import { keptWhole } from "../../packages/web-kit/kept-whole.ts";
import { lengthWords } from "../../packages/web-kit/visit-length.ts";

/** Where each environment's site answers, mm-api behind it. A local build lays nothing over the copy. */
export const SITE_ORIGINS: Readonly<Record<string, string>> = {
  staging: "https://staging.maneman.in",
  production: "https://maneman.in",
};

/** A fetch as the build makes it: Access's headers, and no redirect followed, so they never reach another host. */
export type Fetcher = (
  url: string,
  init: { readonly headers: Record<string, string>; readonly redirect: "error" },
) => Promise<Response>;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** The headers that take a request past Access, where its service token is given. */
function accessHeaders(env: Readonly<Record<string, string | undefined>>): Record<string, string> {
  const id = env.CF_ACCESS_CLIENT_ID ?? "";
  const secret = env.CF_ACCESS_CLIENT_SECRET ?? "";
  return id === "" || secret === "" ? {} : { "CF-Access-Client-Id": id, "CF-Access-Client-Secret": secret };
}

/** Customer Care's times, minutes past midnight in India. */
export interface CareTimes {
  readonly opens: number;
  readonly closes: number;
}

/** What a site's build reads from its environment. */
export interface SiteBuild {
  /** Each changed line's key and words, each value in a drawn line kept on one line as the copy's own are. */
  readonly words: Record<string, string>;
  /** Care's times as ops set them; null where the API gives none it can read. */
  readonly careTimes: CareTimes | null;
  /** The cities ops serve, in the console's order; null for a build that reads none. */
  readonly cities: readonly string[] | null;
}

/** The published words, Care's times and the cities served for an environment; none for a local build. */
export async function fetchSiteBuild(
  environment: string,
  env: Readonly<Record<string, string | undefined>>,
  fetcher: Fetcher,
): Promise<SiteBuild> {
  const origin = SITE_ORIGINS[environment];
  if (origin === undefined) return { words: {}, careTimes: null, cities: null };
  const url = `${origin}/api/site-words`;
  const answer = await fetcher(url, { headers: accessHeaders(env), redirect: "error" });
  if (!answer.ok) throw new Error(`the published words could not be read: HTTP ${String(answer.status)} from ${url}`);
  const body: unknown = await answer.json();
  if (!isRecord(body) || !isRecord(body.words)) {
    throw new Error(`the published words from ${url} came back in a shape the build does not know`);
  }
  const words = Object.fromEntries(
    Object.entries(body.words)
      .filter((entry): entry is [string, string] => typeof entry[1] === "string")
      .map(([key, text]) => [key, leavesThePage(key) ? text : keptWhole(text)]),
  );
  return {
    words: { ...words, ...oneVisitLine(body.one_visit_minutes) },
    careTimes: careTimesOf(body.care_times),
    cities: await servedCities(origin, env, fetcher),
  };
}

/** The cities ops serve, as GET /api/served-cities answers them. A build that cannot read them stops, as for the words. */
async function servedCities(
  origin: string,
  env: Readonly<Record<string, string | undefined>>,
  fetcher: Fetcher,
): Promise<string[]> {
  const url = `${origin}/api/served-cities`;
  const answer = await fetcher(url, { headers: accessHeaders(env), redirect: "error" });
  if (!answer.ok) throw new Error(`the cities served could not be read: HTTP ${String(answer.status)} from ${url}`);
  const body: unknown = await answer.json();
  const cities = isRecord(body) ? body.cities : undefined;
  if (!Array.isArray(cities) || !cities.every((city) => typeof city === "string" && city !== "")) {
    throw new Error(`the cities served from ${url} came back in a shape the build does not know`);
  }
  return cities as string[];
}

const isMinuteOfDay = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 24 * 60;

/** A chat's greeting, sent as WhatsApp's first message, and a page's description, read by search engines: as written. */
const leavesThePage = (key: string): boolean => key.endsWith(".greeting") || key.includes("/pageDescriptions.");

/** The one visit's length line, by its key in src/config/words.json, where the API gave a length; else none. */
function oneVisitLine(minutes: unknown): Record<string, string> {
  return typeof minutes === "number" && Number.isInteger(minutes) && minutes > 0
    ? { "site:service/visitLength.oneVisit": keptWhole(lengthWords(minutes)) }
    : {};
}

/** Care's times, where the API gave two minutes of the day in order; else none, and the site keeps its own. */
function careTimesOf(value: unknown): CareTimes | null {
  if (!isRecord(value) || !isMinuteOfDay(value.opens) || !isMinuteOfDay(value.closes)) return null;
  return value.opens < value.closes ? { opens: value.opens, closes: value.closes } : null;
}

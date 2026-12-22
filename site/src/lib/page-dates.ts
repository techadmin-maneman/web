// When each page's words last changed in the code, for the sitemap; a line reworded on the console's Words page does not
// move its date. Only a page whose date is kept with its words has one: a search engine stops trusting a date that
// moves with every build, and does without one happily.

import { cityWords, guides } from "../content/guides.ts";
import { legalPages } from "../content/site.ts";
import { citySlug } from "./cities.ts";
import { shownIn, type SiteEnvironment } from "./environment.ts";

const LEGAL = [
  ["/privacy", legalPages.privacy],
  ["/terms", legalPages.terms],
  ["/aftercare", legalPages.aftercare],
  ["/offer-terms", legalPages.offers],
] as const;

/** "13 December 2026" as "2026-12-13". */
function isoDay(written: string): string {
  const day = new Date(`${written} UTC`);
  if (Number.isNaN(day.getTime())) throw new Error(`"${written}" is not a date the sitemap can give`);
  return day.toISOString().slice(0, 10);
}

/** Each dated page's day, by its path: the guides and their list, the legal pages, and a city with words of its own. */
export function pageDates(environment: SiteEnvironment, cities: readonly string[]): ReadonlyMap<string, string> {
  const shown = guides.filter((guide) => shownIn(environment, guide));
  const newest = shown
    .map((guide) => guide.updated)
    .sort()
    .at(-1);
  return new Map([
    ...shown.map((guide) => [`/guides/${guide.slug}`, guide.updated] as const),
    ...(newest === undefined ? [] : [["/guides", newest] as const]),
    ...LEGAL.map(([path, page]) => [path, isoDay(page.version.date)] as const),
    ...cities.flatMap((city) => {
      const own = cityWords[city];
      return own === undefined ? [] : [[`/areas/${citySlug(city)}`, own.updated] as const];
    }),
  ]);
}

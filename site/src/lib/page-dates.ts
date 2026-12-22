// When each page's words last changed, for the sitemap. Only a page whose date is kept with its words has one: a search
// engine stops trusting a date that moves with every build, and does without one happily.

import { legalPages } from "../content/site.ts";
import { citySlug } from "./cities.ts";
import type { SiteEnvironment } from "./environment.ts";
import { cityWordsFor, guidesFor } from "./guides.ts";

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
  const guides = guidesFor(environment);
  const newest = guides
    .map((guide) => guide.updated)
    .sort()
    .at(-1);
  return new Map([
    ...guides.map((guide) => [`/guides/${guide.slug}`, guide.updated] as const),
    ...(newest === undefined ? [] : [["/guides", newest] as const]),
    ...LEGAL.map(([path, page]) => [path, isoDay(page.version.date)] as const),
    ...cities.flatMap((city) => {
      const own = cityWordsFor(environment, city);
      return own === undefined ? [] : [[`/areas/${citySlug(city)}`, own.updated] as const];
    }),
  ]);
}

// The guides and city wording a build shows. Production has the approved words alone; elsewhere a draft stands in for
// them, unpublished, so its page wears the "Placeholder" tag (src/content/guide-drafts.ts).

import { cityRewrites, guideRewrites, newGuides } from "../content/guide-drafts.ts";
import { guides, type CityWords, type Guide } from "../content/guides.ts";
import { shownIn, type SiteEnvironment } from "./environment.ts";

export function guidesFor(environment: SiteEnvironment): readonly Guide[] {
  if (environment === "production") return guides.filter((guide) => shownIn(environment, guide));
  const redrafted = guides.map((guide) => {
    const draft = guideRewrites[guide.slug];
    return draft === undefined ? guide : { ...guide, ...draft, publish: false };
  });
  return [...redrafted, ...newGuides];
}

/** The guides after this one, coming round to the first, so each is linked from as many others; never itself. */
export function guidesAfter(environment: SiteEnvironment, slug: string): readonly Guide[] {
  const shown = guidesFor(environment);
  const at = shown.findIndex((guide) => guide.slug === slug);
  return [...shown.slice(at + 1), ...shown.slice(0, at)];
}

/** A city's own wording, where it has some to show; the page's shared words stand otherwise. */
export function cityWordsFor(environment: SiteEnvironment, city: string): CityWords | undefined {
  return environment === "production" ? undefined : cityRewrites[city];
}

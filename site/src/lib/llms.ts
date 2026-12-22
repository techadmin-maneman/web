// What llms.txt says of us and the pages it lists, from the site's own words (static-files.ts writes the file).

import { guides, guidesPage } from "../content/guides.ts";
import { business, llmsWords } from "../content/site.ts";
import { shownIn, type SiteEnvironment } from "./environment.ts";
import { llmsFile } from "./static-files.ts";

export function llmsText(environment: SiteEnvironment): string {
  return llmsFile(business.name, business.description, [
    { heading: llmsWords.service, links: llmsWords.pages },
    {
      heading: guidesPage.title,
      links: guides
        .filter((guide) => shownIn(environment, guide))
        .map((guide) => ({ name: guide.title, path: `/guides/${guide.slug}`, about: guide.description })),
    },
  ]);
}

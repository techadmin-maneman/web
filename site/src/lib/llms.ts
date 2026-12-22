// What llms.txt says of us and the pages it lists, from the site's own words (static-files.ts writes the file).

import { guidesPage } from "../content/guides.ts";
import { business, llmsWords } from "../content/site.ts";
import type { SiteEnvironment } from "./environment.ts";
import { guidesFor } from "./guides.ts";
import { llmsFile } from "./static-files.ts";

export function llmsText(environment: SiteEnvironment): string {
  return llmsFile(business.name, business.description, [
    { heading: llmsWords.service, links: llmsWords.pages },
    {
      heading: guidesPage.title,
      links: guidesFor(environment).map((guide) => ({
        name: guide.title,
        path: `/guides/${guide.slug}`,
        about: guide.description,
      })),
    },
  ]);
}

// The site's words as the Words page last published them (docs/decisions/0127-publishing-the-words.md), which each
// build of this environment's site fetches and lays over its copy (scripts/build/build-site.ts); when Customer Care are
// on, which its business details give as opening hours (docs/decisions/0325-search-pages-and-opening-hours.md); and how
// long a consultation and fit in one visit is booked for, which no line names now (docs/decisions/0346-the-sites-visit-lengths.md).
// Published words and these settings are the site's own text and the console's, so nothing here is private; staging's
// hosts sit behind Access as ever.

import { createRoute, z } from "@hono/zod-openapi";
import type { App } from "../../http/context.ts";
import { latestPublish } from "../../domain/words/publish.ts";
import { opsInputs } from "../../http/ops-inputs.ts";

const SiteWordsSchema = z
  .object({
    id: z.union([z.uuid(), z.null()]).openapi({ description: "The publish; null before any." }),
    published_at: z.union([z.iso.datetime(), z.null()]),
    words: z
      .record(z.string(), z.string())
      .openapi({ description: "Each changed line's key, as src/config/words.json names it, and its words." }),
    care_times: z
      .object({ opens: z.number().int(), closes: z.number().int() })
      .strict()
      .openapi({ description: "When Customer Care are on, in minutes past midnight in India, as ops set them." }),
    one_visit_minutes: z
      .number()
      .int()
      .openapi({ description: "How long a consultation and fit in one visit is booked for, as ops set it." }),
  })
  .strict()
  .openapi("SiteWords");

const siteWordsRoute = createRoute({
  method: "get",
  path: "/api/site-words",
  summary: "The site's words as last published, which each build of the site lays over its copy",
  responses: {
    200: { description: "The latest publish", content: { "application/json": { schema: SiteWordsSchema } } },
  },
});

export function registerSiteWords(app: App): void {
  app.openapi(siteWordsRoute, async (c) => {
    const [publish, inputs] = await Promise.all([latestPublish(c.env.DB), opsInputs(c)]);
    c.header("Cache-Control", "no-store");
    return c.json(
      {
        id: publish?.id ?? null,
        published_at: publish?.published_at ?? null,
        words: publish?.words ?? {},
        care_times: { opens: inputs.careHours.opens, closes: inputs.careHours.closes },
        one_visit_minutes: inputs.oneVisitMinutes,
      },
      200,
    );
  });
}

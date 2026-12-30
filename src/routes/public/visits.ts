// What the site's pages report of their visitor (docs/decisions/0288-attribution-and-conversions.md):
//
// - POST /api/landings: a landing, from the page's own script, kept as a touch where it is the visitor's first or a
//   campaign's; it answers the reference the visitor's WhatsApp message ends with. A browser the site's Worker gave no
//   visitor cookie, a robot's, or an address past its hour's reports, is answered with nothing kept.
// - POST /api/landings/declined: the visitor declined the cookie bar, so what their browser's touches kept for Meta
//   goes, and nothing kept before is sent.
// - GET /api/links/{kind}/{slug}: where a campaign link sends the visitor, for the site's Worker, which redirects
//   /s/<slug> and /o/<slug> there.

import { createRoute, z } from "@hono/zod-openapi";
import { landingOfLink } from "../../domain/growth/campaign-links.ts";
import { declineVisitor, recordVisit } from "../../domain/attribution/page-visit.ts";
import { takeOne } from "../../domain/sign-in/rate-limit.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { sentByARobot, visitContextOf } from "../../http/visit-context.ts";
import { visitorOf } from "../../http/visitor.ts";
import { LandingSchema } from "../schemas/attribution.ts";
import { LANDING_PAGE } from "../../policy/campaign-links.ts";

const VisitAnswerSchema = z
  .object({
    ref: z.union([z.string(), z.null()]).openapi({
      example: "M7K2Q9XP",
      description: 'What the visitor\'s WhatsApp message ends with, "(code M7K2Q9XP)"; null where nothing was kept.',
    }),
  })
  .strict()
  .openapi("VisitAnswer");

const visitRoute = createRoute({
  method: "post",
  path: "/api/landings",
  summary: "A page's report of its visitor's landing, kept where it is their first or a campaign's",
  request: { body: { required: true, content: { "application/json": { schema: LandingSchema } } } },
  responses: {
    200: { description: "Seen", content: { "application/json": { schema: VisitAnswerSchema } } },
    400: errorResponse("invalid_request"),
  },
});

const declinedRoute = createRoute({
  method: "post",
  path: "/api/landings/declined",
  summary: "The visitor declined the cookie bar: their browser's touches keep nothing for Meta",
  responses: {
    204: { description: "Done, or nothing kept for this browser" },
    429: errorResponse("rate_limited: the address's reports for the hour are spent; the page sends it again later"),
  },
});

const linkRoute = createRoute({
  method: "get",
  path: "/api/links/{kind}/{slug}",
  summary:
    "Where a campaign link sends the visitor: its page with its tags and its code, or the page alone once retired",
  request: {
    params: z.object({ kind: z.enum(["s", "o"]), slug: z.string().regex(/^[a-z0-9-]{1,40}$/) }),
  },
  responses: {
    200: {
      description: "The link's landing",
      content: {
        "application/json": {
          schema: z
            .object({ landing: z.string().regex(LANDING_PAGE) })
            .strict()
            .openapi("LinkLanding"),
        },
      },
    },
    404: errorResponse("not_found: no link has that slug"),
  },
});

export function registerVisits(app: App): void {
  app.openapi(visitRoute, async (c) => {
    const { visitorId } = visitContextOf(c);
    if (visitorId === null || sentByARobot(c)) return c.json({ ref: null }, 200);
    const db = c.env.DB;
    const now = c.var.deps.now();
    const { ipHash } = await visitorOf(c);
    if (!(await takeOne(db, "visit:ip", ipHash, { now, settings: c.var.config.settings }))) {
      return c.json({ ref: null }, 200);
    }
    const { landing_key: landingKey, on_screen: onScreen, ...page } = c.req.valid("json");
    const landing = { landingKey: landingKey ?? null, onScreen: onScreen ?? null };
    const { ref } = await recordVisit(db, { visitorId, page, ...landing, now });
    return c.json({ ref }, 200);
  });

  app.openapi(declinedRoute, async (c) => {
    const { visitorId } = visitContextOf(c);
    if (visitorId === null) return c.body(null, 204);
    const db = c.env.DB;
    const { ipHash } = await visitorOf(c);
    const now = c.var.deps.now();
    if (!(await takeOne(db, "visit:ip", ipHash, { now, settings: c.var.config.settings }))) {
      return refuse(c, "rate_limited");
    }
    await declineVisitor(db, visitorId, now);
    return c.body(null, 204);
  });

  app.openapi(linkRoute, async (c) => {
    const { kind, slug } = c.req.valid("param");
    const landing = await landingOfLink(c.env.DB, kind, slug);
    return landing === null ? refuse(c, "not_found") : c.json({ landing }, 200);
  });
}

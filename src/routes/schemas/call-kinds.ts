// A kind of AI call as its own routes, the week of its calls and a review of one name it: which one, what a version of it
// changed, and a caller to try it with.

import { z } from "@hono/zod-openapi";

export const params = z.object({ kind: z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/) });

export const ChangeSchema = z
  .object({
    part: z.enum([
      ...(["opening_en", "opening_hi", "brief", "finds", "scorecard"] as const),
      ...(["never", "low_below", "worked", "told", "library", "books", "model", "voice", "team"] as const),
    ]),
    name: z.string().optional().openapi({ description: "The answer or the line, for finds and scorecard." }),
    how: z.enum(["added", "changed", "removed"]).optional(),
  })
  .strict();

export const CallerKept = z
  .object({
    name: z.string(),
    part: z.string().openapi({ description: "What to say, a line each." }),
    goes_well: z.string().openapi({ description: "When a call with this caller goes well." }),
  })
  .strict()
  .openapi("CallerKept");

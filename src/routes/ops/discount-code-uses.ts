// Discount codes' Every use (docs/decisions/0338-every-use.md): every use of every code, newest first, found by a
// client's name or a code, one code, or the days it was made on, a page at a time; each kept to its client's
// city within the reader's reach.

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { routeReach } from "../../http/staff-access.ts";
import { DaysQuery } from "../schemas/days.ts";
import { reachBinding } from "../../domain/clients/places.ts";
import { codeUses, monthDays } from "../../domain/money/discount-uses-list.ts";

const UseSchema = z
  .object({
    id: z.string(),
    at: z.string(),
    code: z.string(),
    person_id: z.string(),
    client: z.string().nullable(),
    visit: z.string().nullable().openapi({ description: "The visit's kind; null for a booking not yet a visit." }),
    amount_off: z
      .number()
      .int()
      .nullable()
      .openapi({ description: "Paise taken off; null until the visit is priced." }),
    given_by: z.enum(["client", "technician", "ops"]),
    given_by_id: z.string().openapi({ description: "The client's, the technician's or the member of staff's ID." }),
  })
  .strict();

const CURSOR = /^[^|]+\|[^|]+$/;

const usesRoute = opsRoute({
  method: "get",
  path: "/api/discount-code-uses",
  summary: "Every use of every discount code, newest first, within the caller's cities",
  request: {
    query: z.object({
      search: z.string().max(80).optional().openapi({ description: "Any part of a client's name or a code." }),
      code: z.string().max(40).optional(),
      ...DaysQuery,
      month: z
        .string()
        .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
        .optional()
        .openapi({
          description: "A whole month in India, as 2026-11, for a page of the build before from and to; they go first.",
        }),
      cursor: z.string().max(120).optional().openapi({ description: "The last page's next_cursor." }),
    }),
  },
  responses: {
    200: {
      description: "A page of uses",
      ...json(
        z
          .object({ uses: z.array(UseSchema), next_cursor: z.string().nullable() })
          .strict()
          .openapi("DiscountCodeUses"),
      ),
    },
    400: errorResponse("invalid_request: a cursor no page gave, or a day that is not one"),
  },
});

export function registerOpsDiscountCodeUses(app: App): void {
  app.openapi(usesRoute, async (c) => {
    const { search = "", code, from, to, month, cursor } = c.req.valid("query");
    if (cursor !== undefined && !CURSOR.test(cursor)) return refuse(c, "invalid_request", ["cursor"]);
    const [at = "", id = ""] = cursor?.split("|") ?? [];
    const days = month === undefined ? {} : monthDays(month);
    const page = await codeUses(c.env.DB, {
      search,
      code: code ?? null,
      from: from ?? days.from,
      to: to ?? days.to,
      reach: reachBinding(await routeReach(c)),
      before: cursor === undefined ? null : { at, id },
      now: c.var.deps.now(),
    });
    return c.json(
      {
        uses: page.uses.map((use) => ({
          id: use.id,
          at: use.at,
          code: use.code,
          person_id: use.personId,
          client: use.client,
          visit: use.visit,
          amount_off: use.amountOff,
          given_by: use.givenBy,
          given_by_id: use.givenById,
        })),
        next_cursor: page.nextBefore,
      },
      200,
    );
  });
}

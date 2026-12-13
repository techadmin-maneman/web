// The audit log, read by ops (docs/decisions/0031-access-and-audit.md), on the ops surface behind Access:
// Admin's View reads it, nationally: it shows what everyone did, everywhere. Reading it is an ops call like any other,
// written to the log it reads.

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import { SURFACES } from "../../config/environments.ts";
import { ACTIVITY_AREAS, ACTIVITY_KINDS } from "../../domain/ops/activity-areas.ts";
import { activity } from "../../domain/ops/activity.ts";
import { staffSeenSince } from "../../domain/ops/task-owners.ts";
import { AUDIT_ACTIONS, type AuditActor } from "../../domain/platform/audit.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { CursorQuery, cursorOf, NextCursor, placeOf } from "../../http/paging.ts";
import { DaysQuery } from "../schemas/days.ts";

const ACTOR_KINDS = [
  "staff",
  "service",
  "client",
  "technician",
  "system",
] as const satisfies readonly AuditActor["kind"][];

const EntrySchema = z
  .object({
    id: z.number().int(),
    at: z.iso.datetime(),
    surface: z.enum(SURFACES),
    actor: z
      .object({
        kind: z.enum(ACTOR_KINDS),
        id: z.string().openapi({
          description:
            "A member of staff's e-mail, a service token's client ID, a client's or a technician's ID, or a job's name.",
        }),
        name: z.string().nullable().openapi({
          description: "A client's name, unless they were erased, a technician's, or a service token's label.",
        }),
      })
      .strict(),
    action: z.enum(AUDIT_ACTIONS),
    subject: z
      .object({
        kind: z.string(),
        id: z.string(),
        label: z.union([z.string(), z.null()]).openapi({
          description:
            "Its name or number, where it has one: an item's name, a purchase order's, a setting's title, a visit's client's.",
        }),
      })
      .strict()
      .nullable(),
    detail: z
      .record(z.string(), z.unknown())
      .nullable()
      .openapi({ description: "IDs, counts and codes; for a call, its method, route and path, IDs only." }),
  })
  .strict()
  .openapi("ActivityEntry");

const listRoute = opsRoute({
  method: "get",
  path: "/api/activity",
  summary: "The audit log, newest first: who did what, on which record, when",
  request: {
    query: z.object({
      actor_kind: z
        .enum([...ACTOR_KINDS, "automatic"])
        .optional()
        .openapi({ description: "automatic: what nobody did, a job of ours or another system's token." }),
      actor: z.string().trim().min(1).max(320).optional(),
      action: z.enum(AUDIT_ACTIONS).optional(),
      area: z.enum(ACTIVITY_AREAS).optional().openapi({ description: "The part of the business it is about." }),
      kind: z.enum(ACTIVITY_KINDS).optional().openapi({
        description: "What was done. refused: what the API refused, which none of the others holds.",
      }),
      person: z.string().trim().min(1).max(64).optional().openapi({
        description: "A client's ID: what they did, and what was done to their record, visits, holds and requests.",
      }),
      visit: z.string().trim().min(1).max(64).optional(),
      ...DaysQuery,
      cursor: CursorQuery,
      reads: z.enum(["include"]).optional().openapi({
        description: "include: the calls that only read, as each page opened makes, too. Left out, what changed alone.",
      }),
    }),
  },
  responses: {
    200: {
      description: "A page of the log",
      ...json(
        z
          .object({
            entries: z.array(EntrySchema),
            next_cursor: NextCursor,
          })
          .strict(),
      ),
    },
    400: errorResponse("invalid_request: a cursor this list did not give, or a day that is not one"),
  },
});

const staffRoute = opsRoute({
  method: "get",
  path: "/api/activity/staff",
  summary: "The members of staff in the audit log, by e-mail: those who have left among them",
  responses: {
    200: {
      description: "Their e-mail addresses, in order",
      ...json(z.object({ staff: z.array(z.string()) }).strict()),
    },
  },
});

export function registerOpsActivity(app: App): void {
  app.openapi(staffRoute, async (c) => c.json({ staff: await staffSeenSince(c.env.DB, new Date(0)) }, 200));

  app.openapi(listRoute, async (c) => {
    const query = c.req.valid("query");
    const before = query.cursor === undefined ? undefined : Number(placeOf(query.cursor));
    if (before !== undefined && !(Number.isSafeInteger(before) && before > 0)) return refuse(c, "invalid_request");
    const page = await activity(c.env.DB, {
      actorKind: query.actor_kind,
      actor: query.actor,
      action: query.action,
      area: query.area,
      kind: query.kind,
      person: query.person,
      visit: query.visit,
      from: query.from,
      to: query.to,
      before,
      reads: query.reads === "include",
    });
    return c.json(
      {
        entries: page.entries.map((entry) => ({
          ...entry,
          detail: entry.detail === null ? null : { ...entry.detail },
        })),
        next_cursor: page.nextBefore === null ? null : cursorOf(String(page.nextBefore)),
      },
      200,
    );
  });
}

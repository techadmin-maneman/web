// A person's photographs in the console (./clients.ts): which exist, by visit, and their try-ons; opening them, which is
// logged; and one photograph or one try-on's image, served only within a logged opening (docs/decisions/0031-access-and-audit.md).

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { VISIT_TYPES } from "../../config/visit-types.ts";
import { PHOTO_VIEW_MINUTES, earlierViews, logPhotoView, viewInForce } from "../../domain/field/photo-views.ts";
import { ANGLES, PHASES } from "../../domain/field/visit-photos.ts";
import { ownTryOnImage, personTryOns, TRY_ON_IMAGES } from "../../domain/try-on/client-try-ons.ts";
import { ownPhotoKey } from "../../domain/visits/client-photo-keys.ts";
import { actorOf } from "../../http/audit.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { clientInReach } from "../../http/staff-access.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { clientId, unknownClient } from "../schemas/clients.ts";

const PhotoSchema = z
  .object({
    id: z.uuid().openapi({ description: "For GET /api/clients/{id}/photos/{photo_id}, which is audited." }),
    phase: z.enum(PHASES),
    angle: z.enum(ANGLES),
    width: z.union([z.number().int(), z.null()]),
    height: z.union([z.number().int(), z.null()]),
    taken_at: z.iso.datetime(),
  })
  .strict()
  .openapi("ClientPhoto");

const words = z.union([z.string(), z.null()]);

const TryOnSchema = z
  .object({
    id: z.uuid().openapi({ description: "For GET /api/clients/{id}/try-ons/{try_on_id}/{image}, which is audited." }),
    made_on: z.iso.date().openapi({ description: "India's date the look was asked for." }),
    stage: words.openapi({ description: "How far their hair loss had gone, as they chose it." }),
    colour: words.openapi({ description: "Null on one made since the site stopped asking." }),
    photo: z.boolean().openapi({ description: "Whether the photograph they uploaded is held; false once deleted." }),
    look: z.boolean().openapi({ description: "Whether the look made from it is held; false once deleted." }),
  })
  .strict()
  .openapi("ClientTryOn");

const ClientPhotosSchema = z
  .object({
    visits: z.array(
      z
        .object({
          visit_id: z.uuid(),
          date: z.iso.date(),
          type: z.union([z.enum(VISIT_TYPES), z.null()]),
          technician: z.union([z.object({ name: z.string(), initials: z.string() }).strict(), z.null()]),
          photos: z.array(PhotoSchema).openapi({ description: "Before then after, each in the design's angle order." }),
        })
        .strict(),
    ),
    try_ons: z.array(TryOnSchema).openapi({
      description: "Their try-ons claimed with their proved number, once made, newest first.",
    }),
  })
  .strict()
  .openapi("ClientPhotos");

interface PhotoListRow {
  id: string;
  appointment_id: string;
  window_start: string;
  type: (typeof VISIT_TYPES)[number] | null;
  technician_name: string | null;
  technician_initials: string | null;
  phase: (typeof PHASES)[number];
  angle: (typeof ANGLES)[number];
  width: number | null;
  height: number | null;
  taken_at: string;
}

const photoOf = (row: PhotoListRow) => ({
  id: row.id,
  phase: row.phase,
  angle: row.angle,
  width: row.width,
  height: row.height,
  taken_at: row.taken_at,
});

const photosRoute = opsRoute({
  method: "get",
  path: "/api/clients/{id}/photos",
  summary: "Which photographs the client has, by visit, and their try-ons, newest first. No image is served here",
  request: { params: clientId },
  responses: {
    200: { description: "Visits that have photographs, and try-ons", ...json(ClientPhotosSchema) },
    404: unknownClient,
  },
});

const viewRoute = opsRoute({
  method: "post",
  path: "/api/clients/{id}/photos/view",
  summary: "Open the client's photographs: one audit entry, written before any image is served",
  request: { params: clientId },
  responses: {
    200: {
      description: "Logged",
      ...json(
        z
          .object({
            logged_at: z.iso.datetime().openapi({ description: "When the opening was logged, by our clock." }),
            before: z
              .array(z.object({ by: z.string(), at: z.iso.datetime() }).strict())
              .openapi({ description: "Who opened them before, and when, the latest first." }),
          })
          .strict()
          .openapi("PhotoView"),
      ),
    },
    404: unknownClient,
    503: errorResponse("unavailable: the opening could not be logged, so nothing is shown"),
  },
});

const photoRoute = opsRoute({
  method: "get",
  path: "/api/clients/{id}/photos/{photo_id}",
  summary: `One of the client's photographs, within an opening logged in the last ${String(PHOTO_VIEW_MINUTES)} minutes; asked for outside one, it logs one first`,
  request: { params: clientId.extend({ photo_id: z.uuid() }) },
  responses: {
    200: {
      description: "The image",
      content: { "image/jpeg": { schema: z.string() }, "image/png": { schema: z.string() } },
    },
    404: errorResponse("not_found: no such photograph of this client's"),
    503: errorResponse("unavailable: the view could not be audited, so no photograph is served"),
  },
});

const tryOnRoute = opsRoute({
  method: "get",
  path: "/api/clients/{id}/try-ons/{try_on_id}/{image}",
  summary: `A try-on's photograph or look, within an opening logged in the last ${String(PHOTO_VIEW_MINUTES)} minutes; asked for outside one, it logs one first`,
  request: { params: clientId.extend({ try_on_id: z.uuid(), image: z.enum(TRY_ON_IMAGES) }) },
  responses: {
    200: {
      description: "The image",
      content: { "image/jpeg": { schema: z.string() }, "image/png": { schema: z.string() } },
    },
    404: errorResponse("not_found: no such try-on of this person's, or the image is deleted"),
    503: errorResponse("unavailable: the view could not be audited, so no image is served"),
  },
});

/** Within an opening already logged, nothing; outside one, the opening logged now. False where it could not be. */
async function openingLogged(c: Context<AppEnv>, personId: string, now: Date): Promise<boolean> {
  const db = c.env.DB;
  const staff = actorOf(c);
  if (await viewInForce(db, personId, staff, now)) return true;
  try {
    await logPhotoView(db, { personId, actor: staff, requestId: c.var.requestId, now });
    return true;
  } catch (error) {
    c.var.log.error("audit_write_failed", { action: "photo.view", error });
    return false;
  }
}

const imageOf = (body: ReadableStream, contentType: string) =>
  new Response(body, { headers: { "Content-Type": contentType, "Cache-Control": "private, no-store" } });

export function registerOpsClientPhotos(app: App): void {
  app.openapi(photosRoute, async (c) => {
    const { id } = c.req.valid("param");
    const db = c.env.DB;
    if ((await clientInReach(c, id)) === null) return refuse(c, "not_found");

    const { results } = await db
      .prepare(
        `SELECT p.id, s.appointment_id, s.phase, p.angle, p.width, p.height, p.taken_at,
           a.window_start, a.type, t.name AS technician_name, t.initials AS technician_initials
         FROM photos p
         JOIN photo_sets s ON s.id = p.photo_set_id
         JOIN appointments a ON a.id = s.appointment_id
         LEFT JOIN technicians t ON t.id = a.technician_id
         WHERE a.person_id = ?1 AND a.deleted_at IS NULL AND a.window_start IS NOT NULL
         ORDER BY a.window_start DESC`,
      )
      .bind(id)
      .all<PhotoListRow>();

    // The rows arrive newest visit first; each visit keeps that order, and its
    // photographs are sorted before then after, each in the design's angle order.
    const byVisit = new Map<string, { visit: PhotoListRow; photos: PhotoListRow[] }>();
    for (const row of results) {
      const group = byVisit.get(row.appointment_id) ?? { visit: row, photos: [] };
      group.photos.push(row);
      byVisit.set(row.appointment_id, group);
    }
    const order = (row: PhotoListRow) => PHASES.indexOf(row.phase) * ANGLES.length + ANGLES.indexOf(row.angle);

    return c.json(
      {
        visits: [...byVisit.values()].map(({ visit, photos }) => ({
          visit_id: visit.appointment_id,
          date: indiaDate(new Date(visit.window_start)),
          type: visit.type,
          technician:
            visit.technician_name === null || visit.technician_initials === null
              ? null
              : { name: visit.technician_name, initials: visit.technician_initials },
          photos: photos.sort((a, b) => order(a) - order(b)).map(photoOf),
        })),
        try_ons: await personTryOns(db, id, c.var.deps.now()),
      },
      200,
    );
  });

  app.openapi(viewRoute, async (c) => {
    const { id } = c.req.valid("param");
    const db = c.env.DB;
    if ((await clientInReach(c, id)) === null) return refuse(c, "not_found");
    const now = c.var.deps.now();
    try {
      await logPhotoView(db, { personId: id, actor: actorOf(c), requestId: c.var.requestId, now });
    } catch (error) {
      c.var.log.error("audit_write_failed", { action: "photo.view", error });
      return refuse(c, "unavailable");
    }
    return c.json({ logged_at: now.toISOString(), before: await earlierViews(db, id, now) }, 200);
  });

  app.openapi(photoRoute, async (c) => {
    const { id, photo_id: photoId } = c.req.valid("param");
    const db = c.env.DB;
    if ((await clientInReach(c, id)) === null) return refuse(c, "not_found");
    // The same lookup the client's own photographs go through: a photograph of
    // anyone else is not found, whatever ID is asked for.
    const photo = await ownPhotoKey(db, id, photoId);
    if (photo === null) return refuse(c, "not_found");

    if (!(await openingLogged(c, id, c.var.deps.now()))) return refuse(c, "unavailable");

    const object = await c.env.CLIENT_PHOTOS.get(photo.key);
    if (object === null) return refuse(c, "not_found");
    return imageOf(object.body, photo.contentType);
  });

  app.openapi(tryOnRoute, async (c) => {
    const { id, try_on_id: jobId, image } = c.req.valid("param");
    if ((await clientInReach(c, id)) === null) return refuse(c, "not_found");
    const now = c.var.deps.now();
    // The same lookup the client's own app goes through: one of anyone else's, or with no proved number, is not found.
    const held = await ownTryOnImage({ db: c.env.DB, personId: id, jobId, image, now });
    if (held === null) return refuse(c, "not_found");
    if (!(await openingLogged(c, id, now))) return refuse(c, "unavailable");

    const object = await c.env[held.bucket].get(held.key);
    if (object === null) return refuse(c, "not_found");
    // Each bucket holds only JPEG and PNG, each checked on its way in (src/domain/try-on/photo.ts, src/queues/render.ts).
    return imageOf(object.body, object.httpMetadata?.contentType === "image/png" ? "image/png" : "image/jpeg");
  });
}

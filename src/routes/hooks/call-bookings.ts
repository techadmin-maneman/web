// What the calling provider asks us for the person it is on a call with (docs/decisions/0473-free-times-on-a-call.md): the
// free times for a demo. No request can name a person, a number or a visit: whose call it is, our own record of it says.
// Whatever goes wrong there is an answer in time that the assistant can act on.

import { createRoute, z } from "@hono/zod-openapi";
import { type TimesAnswer, timesOnCall } from "../../domain/calls/demo-on-a-call.ts";
import { liveCall } from "../../domain/calls/whose-call.ts";
import { afterResponse } from "../../http/after-response.ts";
import { askedByProvider } from "../../http/calling-provider.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { cappedBody } from "../../lib/capped-body.ts";
import { PINCODE } from "../../policy/booking-form.ts";

const TimeSaid = z.object({ day: z.iso.date(), time: z.string(), said: z.string() });

const ANSWERS = [
  "times",
  "not_free",
  "no_times",
  "need_pincode",
  "not_served",
  "has_visit",
  "not_yet",
  "call_care",
] as const;

const timesRoute = createRoute({
  method: "post",
  path: "/api/hooks/calls/times",
  summary: "The calling provider asks for free times for a demo, during a call",
  description:
    'The token as "Authorization: Bearer <token>". The body is { reference, pincode?, day? }: the reference the call was ' +
    "given, and what the person said. One that is empty or cannot be read is as one left out.",
  responses: {
    200: {
      description:
        "times: free ones, of the day asked or the next two. not_free: none that day, and the next two. no_times: none " +
        "in the two weeks looked through. need_pincode, not_served (its area where we know it) and has_visit (the " +
        "visit they have to come) say why there are none. not_yet: too late to say. call_care: pass them to Care",
      ...json(
        z.object({
          answer: z.enum(ANSWERS),
          times: z.array(TimeSaid).optional(),
          visit: TimeSaid.optional(),
          area: z.string().nullable().optional(),
        }),
      ),
    },
    401: errorResponse("unauthorized: the token is wrong, or it came from another address"),
    404: errorResponse("not_found: no provider asks us anything, or there is no CALLING_WEBHOOK_TOKEN"),
  },
});

const MAX_BODY_BYTES = 16 * 1024;

/** A field as it was said; null for one missing or empty, and for one the assistant left unfilled or filled with "None". */
const given = (shape: z.ZodType<string, string>) =>
  z
    .union([z.string(), z.number()])
    .transform((value) => String(value).trim())
    .pipe(shape)
    .nullish()
    .catch(null)
    .transform((value) => value ?? null);

const TimesAsked = z.object({
  reference: z.string().min(1),
  pincode: given(
    z
      .string()
      .transform((value) => value.replaceAll(/[\s-]/g, ""))
      .pipe(z.string().regex(PINCODE)),
  ),
  day: given(z.iso.date()),
});

function read<Shape extends z.ZodType>(shape: Shape, bytes: Uint8Array | null): z.infer<Shape> | null {
  try {
    return bytes === null ? null : (shape.safeParse(JSON.parse(new TextDecoder().decode(bytes))).data ?? null);
  } catch {
    return null;
  }
}

const CARE = { answer: "call_care" } as const;
const NOT_YET = { answer: "not_yet" } as const;

export function registerCallBookingsHook(app: App): void {
  app.openapi(timesRoute, async (c) => {
    const asks = await askedByProvider(c);
    if (typeof asks === "string") return refuse(c, asks);
    const { calling, now, late, isWithin, taken } = asks;
    const { log } = c.var;
    const db = c.env.DB;
    const asked = read(TimesAsked, await cappedBody(c.req.raw, MAX_BODY_BYTES));
    if (asked === null) {
      log.warn("call_times_unreadable");
      return c.json(CARE, 200);
    }
    if (!(await isWithin("call_booking"))) return c.json(CARE, 200);
    const work = async (): Promise<TimesAnswer> => {
      const call = await liveCall(db, { reference: asked.reference, provider: calling.name, now });
      if (call !== null) return timesOnCall({ db, now, call }, asked);
      log.warn("call_times_of_no_call");
      return CARE;
    };
    const found = work().catch((error: unknown): TimesAnswer => {
      log.error("call_times_failed", { error });
      return CARE;
    });
    const answer = await Promise.race([found, late.then(() => NOT_YET)]);
    if (answer === NOT_YET) log.warn("call_times_late");
    await afterResponse(c, Promise.all([found, taken()]));
    return c.json(answer, 200);
  });
}

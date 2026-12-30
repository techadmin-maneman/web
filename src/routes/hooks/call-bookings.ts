// What the calling provider asks us for the person it is on a call with: the free times, a demo booked, and their visit moved
// (docs/decisions/0473-free-times-on-a-call.md, docs/decisions/0475-a-demo-booked-on-a-call.md,
// docs/decisions/0476-a-visit-moved-on-a-call.md). No request can name a person, a number or a visit: whose call it is, our own record of it says.
// Whatever goes wrong there is an answer in time that the assistant can act on.

import { createRoute, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { type BookingAnswer, bookOnCall } from "../../domain/calls/booking-on-a-call.ts";
import { CARE, timesOnCall } from "../../domain/calls/demo-on-a-call.ts";
import { moveOnCall, timesToMove } from "../../domain/calls/moving-on-a-call.ts";
import { answeredInTime, keepLateYes, type KnownOfIt, type LateYes } from "../../domain/calls/late-yeses.ts";
import { callNamed, type LiveCall, liveCall } from "../../domain/calls/whose-call.ts";
import { indiaInstant } from "../../lib/india-time.ts";
import { afterResponse } from "../../http/after-response.ts";
import { askedByProvider } from "../../http/calling-provider.ts";
import { bookHold } from "../../http/book-hold.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { driveCheckOf } from "../../http/drive-check.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { clearingTasks } from "../../http/task-board.ts";
import { json } from "../../http/openapi.ts";
import { servesItself } from "../../http/self-serve.ts";
import type { VisitType } from "../../config/visit-types.ts";
import { cappedBody } from "../../lib/capped-body.ts";
import type { Messages } from "../../domain/messages/said-on-a-call.ts";
import { enqueue } from "../../domain/platform/enqueue.ts";
import { PINCODE } from "../../policy/booking-form.ts";
import { booksDemos, movesVisits } from "../../policy/call-kinds.ts";
import { testRecordAtCreation } from "../../policy/staging-test-records.ts";

const TimeSaid = z.object({ day: z.iso.date(), time: z.string(), said: z.string() }).openapi("TimeSaidOnCall");

export const ANSWERS = [
  "times",
  "not_free",
  "no_times",
  "need_pincode",
  "not_served",
  "has_visit",
  "not_yet",
  "call_care",
  "booked",
  "need_name",
  "moved",
  "late",
  "no_visit",
] as const;

const Answer = z
  .object({
    answer: z.enum(ANSWERS),
    times: z.array(TimeSaid).optional(),
    visit: TimeSaid.optional(),
    area: z.string().nullable().optional(),
    messages: z.enum(["yes", "no"]).optional(),
  })
  .openapi("AnswerOnCall");
type AnswerOnCall = z.infer<typeof Answer>;

const timesRoute = createRoute({
  method: "post",
  path: "/api/hooks/calls/times",
  summary: "The calling provider asks for free times, for a demo or to move their visit, during a call",
  description:
    'The token as "Authorization: Bearer <token>". The body is { reference, pincode?, day? }: the reference the call was ' +
    "given, and what the person said. One that is empty or cannot be read is as one left out.",
  responses: {
    200: {
      description:
        "times: free ones, of the day asked or the next two. not_free: none that day, and the next two. no_times: none " +
        "in the two weeks looked through. need_pincode, not_served (its area where we know it) and has_visit (their " +
        "visit to come) say why there are none. Where the kind of call moves visits, visit is the one to be moved, and " +
        "late and no_visit are as for a move. not_yet: too late to say. call_care: pass them to Care",
      ...json(Answer),
    },
    401: errorResponse("unauthorized: the token is wrong, or it came from another address"),
    404: errorResponse("not_found: no provider asks us anything, or there is no CALLING_WEBHOOK_TOKEN"),
  },
});

const demoRoute = createRoute({
  method: "post",
  path: "/api/hooks/calls/demo",
  summary: "The calling provider asks for a demo to be booked, during a call",
  description:
    "As for the free times. The body is { reference, day, time, pincode?, name?, messages? }: the start they said yes to, " +
    "and messages true or false only where they answered whether we may message them. Asked again it books no second.",
  responses: {
    200: {
      description:
        "booked: their visit, and whether a WhatsApp about it can go. not_yet: under way, so never say it is booked. " +
        "need_name: ask for it, and ask again. The others are as for the free times, not_free also of a time gone since",
      ...json(Answer),
    },
    401: errorResponse("unauthorized: the token is wrong, or it came from another address"),
    404: errorResponse("not_found: no provider asks us anything, or there is no CALLING_WEBHOOK_TOKEN"),
  },
});

const moveRoute = createRoute({
  method: "post",
  path: "/api/hooks/calls/move",
  summary: "The calling provider asks for their visit to be moved, during a call",
  description:
    "As for a demo. The body is { reference, day, time, messages? }: the start they said yes to. It is moved only where " +
    "that costs nothing. Asked again it is moved once, and of two moves the one asked for last stands.",
  responses: {
    200: {
      description:
        "moved: where their visit is now, and whether a WhatsApp about it can go. late: moving it has a charge, so nothing " +
        "is moved, and Care do it. no_visit: none we can see to come. has_visit: it is at that time already, or was moved " +
        "since. not_yet: under way, so never say it is moved. The others are as for the free times",
      ...json(Answer),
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

const YES_OR_NO = new Map([
  ["true", "yes"],
  ["yes", "yes"],
  ["false", "no"],
  ["no", "no"],
]);
/** Said as true or false, or in a word; null for neither, which is no answer of theirs. */
const yesOrNo = z.preprocess(
  (value) => YES_OR_NO.get(String(value).trim().toLowerCase()) ?? null,
  z.enum(["yes", "no"]).nullable(),
);

const DemoAsked = TimesAsked.extend({
  time: given(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)),
  name: given(z.string().min(1).max(100)),
  messages: yesOrNo,
});
const MoveAsked = DemoAsked.omit({ name: true, pincode: true });

function read<Shape extends z.ZodType>(shape: Shape, bytes: Uint8Array | null): z.infer<Shape> | null {
  try {
    return bytes === null ? null : (shape.safeParse(JSON.parse(new TextDecoder().decode(bytes))).data ?? null);
  } catch {
    return null;
  }
}

interface OnCall<Asked> {
  readonly now: Date;
  readonly call: LiveCall;
  readonly asked: Asked;
}

/** A request that says yes to a time, and what is known of it as the work goes on (../../domain/calls/late-yeses.ts). */
interface SaysYes {
  readonly what: LateYes["what"];
  readonly known: KnownOfIt;
}

/** The time said yes to; null where none could be read, or where nothing is asked for but times. */
function yesOf(asked: { reference: string; day?: unknown; time?: unknown }, now: Date, yes?: SaysYes): LateYes | null {
  const call = callNamed(asked.reference);
  if (yes === undefined || call === null || typeof asked.day !== "string" || typeof asked.time !== "string")
    return null;
  const startsAt = indiaInstant(asked.day, asked.time).toISOString();
  return { callId: call.id, what: yes.what, startsAt, askedAt: now.toISOString() };
}

/** Answers in time what is asked on a live call; `notYet` is what is said where the work goes on after the answer. */
async function answered<Shape extends z.ZodType<{ readonly reference: string }>>(
  c: Context<AppEnv>,
  as: { readonly log: string; readonly shape: Shape; readonly notYet: () => AnswerOnCall; readonly yes?: SaysYes },
  work: (on: OnCall<z.infer<Shape>>) => Promise<AnswerOnCall>,
): Promise<AnswerOnCall | "not_found" | "unauthorized"> {
  const asks = await askedByProvider(c, "tool");
  if (typeof asks === "string") return asks;
  const { log: named, shape } = as;
  const { calling, now, late, isWithin, taken } = asks;
  const { log } = c.var;
  const asked = read(shape, await cappedBody(c.req.raw, MAX_BODY_BYTES));
  if (asked === null) {
    log.warn(`${named}_unreadable`);
    return CARE;
  }
  const ours = callNamed(asked.reference);
  if (ours !== null && !(await isWithin("call_booking:call", ours.id))) return CARE;
  if (!(await isWithin("call_booking"))) return CARE;
  const doIt = async (): Promise<AnswerOnCall> => {
    const call = await liveCall(c.env.DB, { reference: asked.reference, provider: calling.name, now });
    if (call !== null) {
      if (as.yes && call.personId !== null) as.yes.known.personId = call.personId;
      return work({ now, call, asked });
    }
    log.warn(`${named}_of_no_call`);
    return CARE;
  };
  const [db, yes] = [c.env.DB, yesOf(asked, now, as.yes)];
  /** With no time that could be read nothing is kept to be confirmed, so no message is spoken of. */
  const notYet = (): AnswerOnCall => (as.yes && yes === null ? { ...as.notYet(), messages: "no" } : as.notYet());
  let isLate = false;
  let isInTime = false;
  let kept: Promise<unknown> = Promise.resolve();
  const found = doIt()
    .catch((error: unknown): AnswerOnCall => {
      log.error(`${named}_failed`, { error });
      return CARE;
    })
    .then((answer) => {
      if (isLate) log.warn(`${named}_late`, { came_to: answer.answer });
      else isInTime = true;
      if (as.yes && (answer.answer === "not_free" || answer.answer === "no_times")) as.yes.known.isTaken = true;
      return answer;
    });
  const answering = Promise.race([
    found,
    late.then(() => {
      // The time runs out all the same once they are answered.
      if (isInTime) return notYet();
      isLate = true;
      const { alertOnce } = c.var.deps;
      if (yes && as.yes) kept = keepLateYes(yes, { db, alertOnce, log, known: as.yes.known, worked: found });
      return notYet();
    }),
  ]);
  const settled = answering.then((answer) => {
    if (yes && !["not_yet", "booked", "moved"].includes(answer.answer))
      kept = answeredInTime(db, yes).catch((error: unknown) => {
        log.warn("call_yes_not_taken_out", { error });
      });
    return Promise.all([kept, taken()]);
  });
  // Given over as it begins: whoever hangs up may end the request before it is answered, and leaves nothing half booked.
  await afterResponse(c, Promise.all([found, settled]));
  return answering;
}

/** What a booking and a move on a call both work with: how a hold is booked, what it clears, and what is known of messages. */
function booksWith(c: Context<AppEnv>, messagesKnown: (known: Messages) => void) {
  return {
    ...{ requestId: c.var.requestId, drives: driveCheckOf(c), messagesKnown },
    bookHold: (holdId: string) => bookHold(c, holdId),
    clearing: <T>(person: string, work: () => Promise<T>) =>
      clearingTasks(c, { person, how: "visit_booked", by: null }, work),
  };
}

export function registerCallBookingsHook(app: App): void {
  const serving = (c: Context<AppEnv>) => (kind: VisitType, oneVisit: boolean) => servesItself(c, kind, oneVisit);

  app.openapi(timesRoute, async (c) => {
    const as = { log: "call_times", shape: TimesAsked, notYet: () => ({ answer: "not_yet" }) as const };
    const answer = await answered(c, as, async ({ asked, ...on }): Promise<AnswerOnCall> => {
      const at = { db: c.env.DB, ...on };
      if (!movesVisits(on.call.books)) return timesOnCall(at, asked);
      const toMove = await timesToMove({ ...at, servesItself: serving(c) }, asked.day);
      return toMove.answer === "no_visit" && booksDemos(on.call.books) ? timesOnCall(at, asked) : toMove;
    });
    if (typeof answer === "string") return refuse(c, answer);
    return c.json(answer, 200);
  });

  app.openapi(demoRoute, async (c) => {
    const { log, requestId, config } = c.var;
    let messages: Messages = "no";
    const yes = { what: "demo", known: {} } as const;
    const as = { log: "call_booking", shape: DemoAsked, notYet: () => ({ answer: "not_yet", messages }) as const, yes };
    const answer = await answered(c, as, ({ asked, ...on }): Promise<BookingAnswer> => {
      const booking = {
        ...{ db: c.env.DB, ...on },
        ...booksWith(c, (known) => {
          messages = known;
        }),
        isTest: (name: string) => testRecordAtCreation(config.environment, name),
        newLead: (id: string) =>
          enqueue(c.env.CRM_QUEUE, { lead_id: id, request_id: requestId }, { log, ifLost: "sweeper" }).then(
            () => undefined,
          ),
      };
      return bookOnCall(booking, asked);
    });
    if (typeof answer === "string") return refuse(c, answer);
    return c.json(answer, 200);
  });

  app.openapi(moveRoute, async (c) => {
    let messages: Messages = "no";
    const known: KnownOfIt = {};
    const yes = { what: "move", known } as const;
    const as = { log: "call_move", shape: MoveAsked, notYet: () => ({ answer: "not_yet", messages }) as const, yes };
    const answer = await answered(c, as, ({ asked, ...on }): Promise<AnswerOnCall> => {
      const using = booksWith(c, (known) => {
        messages = known;
      });
      const visitKnown = (visit: { readonly id: string; readonly start: string }) => {
        known.visit = visit;
      };
      return moveOnCall({ db: c.env.DB, ...on, ...using, servesItself: serving(c), visitKnown }, asked);
    });
    if (typeof answer === "string") return refuse(c, answer);
    return c.json(answer, 200);
  });
}

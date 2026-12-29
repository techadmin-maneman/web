// Every route the technician app calls, named once, apart from the browser so
// a Node test can put the list beside the API's own document
// (`docs/openapi-tech.json`, `test/node/apps/tech/tech-routes.test.ts`).
//
// The shapes are no longer read off the boards: `npm run openapi` writes
// `apps/tech/src/api-schema.ts` from the same schemas that serve the routes, so
// the app cannot drift from them without failing to compile.

import type { paths } from "./api-schema.ts";

interface TechRoute {
  readonly method: "GET" | "POST" | "PUT";
  /** The path under the technician host's /api, as the OpenAPI document writes it. */
  readonly path: string;
}

/** Every route the app calls. Each one is in the document; the test checks that. */
export const ROUTES: readonly TechRoute[] = [
  { method: "POST", path: "/tech/auth/otp" },
  { method: "POST", path: "/tech/auth/verify" },
  { method: "POST", path: "/tech/auth/logout" },
  { method: "GET", path: "/tech/me" },
  { method: "GET", path: "/tech/jobs" },
  { method: "GET", path: "/tech/jobs/{id}" },
  { method: "POST", path: "/tech/jobs/{id}/checkin" },
  { method: "POST", path: "/tech/jobs/{id}/start" },
  { method: "POST", path: "/tech/jobs/{id}/photos/upload-url" },
  { method: "PUT", path: "/tech/photos/{token}" },
  { method: "POST", path: "/tech/jobs/{id}/photos" },
  { method: "POST", path: "/tech/jobs/{id}/checklist" },
  { method: "POST", path: "/tech/jobs/{id}/consumables" },
  { method: "POST", path: "/tech/jobs/{id}/piece" },
  { method: "POST", path: "/tech/jobs/{id}/profile" },
  { method: "POST", path: "/tech/jobs/{id}/outcome" },
  { method: "POST", path: "/tech/jobs/{id}/no-show" },
  { method: "POST", path: "/tech/jobs/{id}/discount-code" },
  { method: "POST", path: "/tech/jobs/{id}/updates" },
  { method: "GET", path: "/tech/pieces/lookup" },
  { method: "GET", path: "/tech/kit" },
  { method: "POST", path: "/tech/kit/transfers/{id}/receive" },
  { method: "POST", path: "/tech/kit/hand-back" },
  { method: "POST", path: "/tech/kit/deliveries/{id}/receive" },
  { method: "POST", path: "/tech/kit/requests" },
  { method: "POST", path: "/tech/kit/requests/{id}/cancel" },
  { method: "POST", path: "/tech/kit/requests/{id}/restore" },
  { method: "POST", path: "/tech/kit/tools/check" },
];

/** The header every write carries, which makes it idempotent however often it is replayed. */
export const EVENT_ID_HEADER = "X-Client-Event-Id";

/** The job's start as the phone held it: a job ops moved to another time answers `409 superseded`, field `time`. */
export const JOB_STARTS_AT_HEADER = "X-Job-Starts-At";

/** The job changed underneath the phone. The job stops and the technician is told what changed. */
export const SUPERSEDED = "superseded";

/** The job has closed, so nothing more of it lands. The job stops and the technician is told. */
export const ALREADY_CLOSED = "already_closed";

/** A step reached us before the one ahead of it. The queue is ordered, so this is a fault worth showing. */
export const OUT_OF_ORDER = "out_of_order";

/** Ops revoked this phone. The app wipes what it holds, as it does for any 401, and says which it was. */
export const DEVICE_REVOKED = "device_revoked";

/** Ops switched the technician off. The app drops the clients' cards and keeps what it has not sent, for them alone. */
export const TECHNICIAN_INACTIVE = "technician_inactive";

/** The no-show wait has not run out. The job is untouched and the countdown goes on. */
export const TOO_EARLY_TO_CLOSE = "too_early_to_close";

/** A check-in before the earliest the job takes one. The job is untouched; the card says when to tap again. */
export const TOO_EARLY_TO_ARRIVE = "too_early_to_arrive";

/** The kinds of write the phone queues, named as the API's job events are, and the client's hair profile. */
export type EventKind =
  | "check_in"
  | "start"
  | "before_photos"
  | "checklist"
  | "consumables"
  | "piece"
  | "profile"
  | "after_photos"
  | "outcome"
  | "no_show"
  // A word to the client from the card (docs/decisions/0145-technician-presets.md): no step of the job.
  | "update"
  // The client's sign-off of a fit (docs/decisions/0254-client-signs-off-the-fit.md): asking, and recording that they
  // declined; the client signs in their own app. Neither is a step the API orders.
  | "sign_off_request"
  | "sign_off_declined"
  // A one visit's hair system sent to the client to approve and pay for in their app (docs/decisions/0358-the-fit-is-
  // paid-before-it-starts.md): no step of the job either.
  | "fit_approval"
  // The line on a patch we did not supply, sent to the client to accept (docs/decisions/0406-service-your-own-patch.md):
  // no step of the job either.
  | "own_patch_request";

/** The route one of the outbox's events is sent to. Both photograph sets go to the one route. */
const ROUTE_OF = {
  check_in: "checkin",
  start: "start",
  before_photos: "photos",
  after_photos: "photos",
  checklist: "checklist",
  consumables: "consumables",
  piece: "piece",
  profile: "profile",
  outcome: "outcome",
  no_show: "no-show",
  update: "updates",
  sign_off_request: "sign-off-request",
  sign_off_declined: "sign-off-declined",
  fit_approval: "fit-approval",
  own_patch_request: "own-patch-request",
} as const satisfies Record<EventKind, string>;

type EventRoute<K extends EventKind> = paths[`/api/tech/jobs/{id}/${(typeof ROUTE_OF)[K]}`]["post"];

/** What an event of this kind sends: its route's request body, as the API's document has it; null for a route that takes none. */
export type EventBody<K extends EventKind> = K extends EventKind
  ? EventRoute<K> extends { requestBody: { content: { "application/json": infer Body } } }
    ? Body
    : null
  : never;

export function pathFor(kind: EventKind, jobId: string): string {
  return `/tech/jobs/${jobId}/${ROUTE_OF[kind]}`;
}

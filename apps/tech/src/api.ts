// The technician app's calls to mm-api (docs/api-tech.md), made with the one
// client the apps share (packages/web-kit/api.ts). Every shape here is the
// API's own: `npm run openapi` writes ./api-schema.ts from the schemas that
// serve the routes, and each call's path, query, body and answer are checked
// against it, so nothing below is this app's reading of a board. A step's body
// is checked as the outbox queues it (EventBody, ./routes.ts); `send` replays it
// as the phone kept it, which may be from an earlier build.
//
// Every call is same-origin, so the session cookie goes with it and the Origin
// matches (docs/decisions/0026-hosts-and-surfaces.md). Every write carries the
// client-generated `X-Client-Event-Id`, which makes it idempotent however often
// the outbox replays it (docs/decisions/0038-offline-writes.md).

import { signInAgain } from "@maneman/web-kit/access";
import { dataChanged, forgetKept } from "@maneman/ui/useLoad";
import { createClient, type Answer as Answered } from "@maneman/web-kit/api";
import { puttingBack } from "@maneman/web-kit/putting-back";
import type { components, paths } from "./api-schema.ts";
import { EVENT_ID_HEADER, JOB_STARTS_AT_HEADER, SUPERSEDED } from "./routes.ts";
import { sameHands } from "./store/db.ts";
import { heardClock } from "./store/device.ts";
import { heedRefusal } from "./store/jobs.ts";
import { give, markNow, visitsOwed } from "./store/refused.ts";

export {
  ALREADY_CLOSED,
  DEVICE_REVOKED,
  OUT_OF_ORDER,
  pathFor,
  SUPERSEDED,
  TECHNICIAN_INACTIVE,
  TOO_EARLY_TO_ARRIVE,
  TOO_EARLY_TO_CLOSE,
  type EventBody,
  type EventKind,
} from "./routes.ts";

type Schema = components["schemas"];

export type Me = Schema["TechnicianMe"];
export type Challenge = Schema["TechnicianChallenge"];
/** A job on the day's list: its address once unlocked, and the next job still to do from it. */
export type JobSummary = Schema["TechnicianDayJob"];
/** Fit today's offer at a consultation's close: the piece in the kit, when the fit would start, how it is paid. */
export type FitTodayOffer = NonNullable<Schema["TechnicianFitToday"]["offer"]>;
/** A demo changed into a service of the client's own hair patch: how long it takes, when it would be done, its price. */
export type ServiceInsteadOffer = NonNullable<Schema["TechnicianServiceInstead"]["offer"]>;
/** An add-on the visit under way may take (docs/decisions/0431-add-ons.md): its price, length, kit count, and lateness. */
export type AddOnOffer = Schema["TechnicianAddOnOffer"];
/** An add-on on the visit: whether the client has agreed to it, and where its payment link stands. */
export type AddedAddOn = Schema["TechnicianAddedAddOn"];
/** A job of a past week on Schedule: its time, length, kind, drive and how it closed, and nothing of its client. */
export type PastJob = Schema["TechnicianPastJob"];
/** A job's card. One an earlier build kept on the phone carries no check-in radius. */
export type Job = Omit<Schema["TechnicianJobDetail"], "checkin_radius_m"> & {
  readonly checkin_radius_m: Schema["TechnicianJobDetail"]["checkin_radius_m"] | null;
};
/** How a technician suggests finishing a visit left partly done: a time, or ops to call the client. */
export type FinishAsk = Schema["TechnicianFinishAsk"]["ask"];
/** A visit of the technician's, of any day, with steps ops sent back (docs/decisions/0246-closed-and-sent-back.md). */
export type VisitToFix = Schema["TechnicianJobs"]["sent_back"][number];
/** What the day's list carries of a job's progress: when it began and how it closed. */
export type JobState = Schema["TechnicianJobState"];
export type CheckIn = Schema["CheckIn"];
export type PieceLookup = Schema["PieceLookup"];
export type Kit = Schema["TechnicianKit"];
export type ItemRequest = Schema["TechnicianItemRequest"];
export type LeaveRequests = Schema["TechnicianLeaveRequests"];
/** A kind of leave, as Frappe HR counts balances. */
export type LeaveKind = NonNullable<Schema["TechnicianLeaveAsk"]["leave_type"]>;
/** A month's payslip: Frappe's name for it, the month it pays and the net pay, in paise. */
export type Payslip = Schema["Payslips"]["payslips"][number];
export type Checklists = Schema["TechnicianChecklists"]["checklists"];
export type Alerts = Schema["TechnicianAlerts"];
export type Alert = Alerts["alerts"][number];
export type AlertSettings = Schema["TechnicianAlertSettings"];
export type Options = Schema["TechnicianOptions"];
export type Position = Schema["TechnicianPosition"];
type PhotoTaken = Schema["TechnicianPhotoTaken"];
/** The client's hair profile, which the profile step sends and the piece card reads (ADR 0106). */
export type HairProfile = Schema["HairProfile"];
export type FitSpec = Schema["HairFitSpec"];
export type History = Schema["HairHistory"];
/** The profile as this build sends it, with nothing the API takes from the build before alone. */
export type ProfileRequest = Omit<Schema["TechnicianProfileRequest"], "fit"> & { fit: FitSpec };
export type ChecklistRequest = Schema["ChecklistRequest"];
export type PieceFitted = Schema["PieceFitted"];
export type PieceDeclined = Schema["PieceDeclined"];
export type OutcomeRequest = Schema["OutcomeRequest"];

export type Step = Job["steps"][number];
export type PartialReason = Job["partial_reasons"][number];
export type Angle = Schema["TechnicianPhotoUrlRequest"]["angle"];
export type Phase = Schema["TechnicianPhotoUrlRequest"]["phase"];

/** The codes the API refuses with, as its document writes them. */
type ErrorCode = Schema["ErrorResponse"]["error"]["code"];

/**
 * A failed call carries the API's error code, or "offline" when it never
 * reached the API. The API never returns a message — a stable code and, on a
 * 409 or a 400, the fields that changed or failed — so the words a screen shows
 * are the app's own (apps/tech/src/content.ts).
 */
export type Answer<T> = Answered<T, ErrorCode>;

interface Write {
  /** The UUIDv7 that makes this write idempotent, whatever it takes to arrive. */
  readonly eventId: string;
  /** The job's start as the phone held it when the write was queued; null for a write an older build queued. */
  readonly startsAt: string | null;
}

/**
 * Whether a failed call means the API could not be reached, or could not answer
 * just now, so that trying again later — or working from what the phone holds —
 * is the right thing. Any other failure is the API's answer.
 */
export function unreachable(answer: { readonly status: number; readonly code: string }): boolean {
  return answer.code === "offline" || answer.status === 429 || answer.status >= 500;
}

/**
 * How long a call waits before it counts as not having reached us. A
 * weak signal that never answers is worse than none: without a limit a screen
 * would wait on it for as long as the browser does, which is minutes.
 */
const PATIENCE_MS = {
  /** A read the phone holds its own copy of: better to show that than to wait. */
  read: 4_000,
  /** A write, a sign-in or a lookup, which nothing on the phone can stand in for. */
  write: 15_000,
  /** An SOS: with the wait for a place and the question after it, 19 seconds at most until the technician is told. */
  sos: 12_000,
  /** One photograph, the largest thing the app sends. */
  upload: 60_000,
} as const;

const reachListeners = new Set<(reached: boolean) => void>();

/**
 * After every call: whether anything answered, truer than whether the phone says it has a network. Of a file's upload
 * that did not go up, nothing is said.
 */
export function onReach(listener: (reached: boolean) => void): () => void {
  reachListeners.add(listener);
  return () => {
    reachListeners.delete(listener);
  };
}

function reached(answered: boolean): void {
  for (const listener of reachListeners) listener(answered);
}

const turns = puttingBack();
/** Runs an Undo, ahead of every write but the SOS's (docs/decisions/0474-one-undo-at-a-time.md). */
export const putBack = turns.anew;

/** A visit's own calls: which visit, and what is asked of it, "" for its card. */
const OF_VISIT = /^\/api\/tech\/jobs\/([^/?]+)\/?([^?]*)/;
/** The calls whose "not found" says only that the visit is not this technician's, as docs/openapi-tech.json has them. */
const ONLY_NOT_THEIRS: ReadonlySet<string> = new Set([
  "checkin",
  "start",
  "no-show",
  "photos",
  "photos/upload-url",
  "door-photo/upload-url",
  "checklist",
  "consumables",
  "piece",
  "profile",
  "outcome",
  "updates",
  "sign-off-request",
  "sign-off-declined",
  "own-patch-request",
  "fit-approval",
  "discount-code",
  "finish-ask",
  "position",
  "reschedule-request",
]);

/** The visits a good answer gives: its own card's, or a day's list's, those with steps sent back too. */
function visitsIn(url: string, body: unknown): string[] {
  const [, id, asked] = OF_VISIT.exec(url) ?? [];
  if (id !== undefined && asked === "") return [id];
  if (!url.startsWith("/api/tech/jobs?")) return [];
  const { jobs, sent_back: sentBack } = (body ?? {}) as Partial<Schema["TechnicianJobs"]>;
  return [jobs, sentBack].flatMap((list) => (Array.isArray(list) ? list.map(({ id }: { id: string }) => id) : []));
}

const asking = new Set<string>();

/**
 * Asks a visit's card whether it is this technician's, where another answer leaves it open: one read out at a time, sent
 * now rather than shared with one asked before. `hears` acts on what it says. With no answer it is owed, and asked for
 * again with the next good answer to any call.
 */
async function askCard(id: string): Promise<void> {
  visitsOwed().add(id);
  if (asking.has(id)) return;
  asking.add(id);
  const theirs = sameHands();
  while (theirs() && visitsOwed().delete(id)) {
    const answer = await client.get("/api/tech/jobs/{id}", { path: { id }, headers: {}, patience: PATIENCE_MS.read });
    if (answer.ok || !unreachable(answer)) continue;
    if (theirs()) visitsOwed().add(id);
    break;
  }
  asking.delete(id);
}

/**
 * Hears every answer about a visit, before whoever asked: whatever call the API refuses because the visit is not this
 * technician's, its copies leave the phone, and only a later answer of the API's brings it back. A refusal that may mean
 * something else has the visit's card asked.
 */
function hears(url: string): (answer: Answered<unknown>) => void {
  const mark = markNow();
  const [, id, asked] = OF_VISIT.exec(url) ?? [];
  return (answer) => {
    if (!mark.theirs()) return;
    if (answer.ok) {
      for (const each of visitsIn(url, answer.body)) if (!give(each, mark)) void askCard(each);
      for (const each of visitsOwed()) if (!asking.has(each)) void askCard(each);
      return;
    }
    if (id === undefined || asked === undefined || (answer.status !== 404 && answer.status !== 409)) return;
    const isNotTheirs =
      answer.code === "not_found"
        ? asked === "" || ONLY_NOT_THEIRS.has(asked)
        : answer.code === SUPERSEDED && answer.fields.includes("technician");
    if (isNotTheirs ? !heedRefusal(id, mark) : asked !== "") void askCard(id);
  };
}

const client = createClient<paths, ErrorCode>({
  turns,
  onAsk: hears,
  // Staging's Access sign-in ran out: the page goes back through it, past the service worker. The outbox keeps every
  // write it had, as it does with no connection.
  onAccessLapsed: signInAgain,
  onAnswer: () => {
    reached(true);
  },
  // The technician's day, the no-show wait and the close-out are dated on the API's clock.
  onFreshAnswer: (response) => {
    if (response.ok) void heardClock(response.headers.get("Date")).catch(() => undefined);
  },
  onUnreached: () => {
    reached(false);
  },
  // The job changed under the phone and the answer lost its body on the way: still a job to stop.
  missingCode: (status) => (status === 409 ? SUPERSEDED : "unknown"),
  // Every screen showing data reads it again once a write lands, so none shows what the write changed.
  onWrite: dataChanged,
});
// A session that ends forgets what its screens showed, so the next person on the device sees none of it.
client.onSessionEnded(forgetKept);

/**
 * A 401 from any call ends the session: ops revoked the phone, or it ran out. App wipes the phone and shows the sign-in
 * (apps/tech/src/App.tsx).
 */
export const onSessionEnded = (listener: (code: string) => void) => client.onSessionEnded(listener);

/** A payslip's PDF, which the API streams from Frappe HR and keeps nowhere. */
export const payslipUrl = (id: string) => `/api/tech/payslips/pdf?slip=${encodeURIComponent(id)}`;

/** The headers that make a write idempotent, and say which start of the job the phone held. */
function headersOf(write: Write): Record<string, string> {
  const headers: Record<string, string> = { [EVENT_ID_HEADER]: write.eventId };
  if (write.startsAt !== null) headers[JOB_STARTS_AT_HEADER] = write.startsAt;
  return headers;
}

export const api = {
  /** The code goes to the technician's mobile on WhatsApp; the phone names itself, and Turnstile's token goes too. */
  sendCode: (mobile: string, deviceId: string, turnstileToken: string) =>
    client.post("/api/tech/auth/otp", {
      body: { mobile, device_id: deviceId, turnstile_token: turnstileToken },
      patience: PATIENCE_MS.write,
    }),
  /**
   * Checks the code. A wrong one is a 200 with the attempts left, not an error:
   * only a closed challenge is refused (410). The right one opens the session
   * bound to this phone (docs/decisions/0052-technician-sessions.md).
   */
  verify: (challengeId: string, code: string, deviceId: string) =>
    client.post("/api/tech/auth/verify", {
      body: { challenge_id: challengeId, code, device_id: deviceId },
      patience: PATIENCE_MS.write,
    }),
  /** Who is signed in, and on which phone. A 401 says the session ended, or that ops revoked the phone. */
  me: () => client.get("/api/tech/me", { patience: PATIENCE_MS.read }),
  logout: () => client.post("/api/tech/auth/logout", { patience: PATIENCE_MS.write }),

  /** Today and tomorrow in full; later dates carry time, type and sector only. */
  jobs: (date: string) => client.get("/api/tech/jobs", { query: { date }, patience: PATIENCE_MS.read }),
  /** A past week of the technician's own jobs, from its first day, with nothing of the clients. */
  pastWeek: (from: string) => client.get("/api/tech/past-week", { query: { from }, patience: PATIENCE_MS.read }),
  /** The card, which respects the day-before unlock: the API withholds it, not the screen. */
  job: (id: string) => client.get("/api/tech/jobs/{id}", { path: { id }, patience: PATIENCE_MS.read }),
  /** The piece a label names, and whether it is one of this job's client's. */
  piece: (code: string, jobId: string) =>
    client.get("/api/tech/pieces/lookup", { query: { code, job: jobId }, patience: PATIENCE_MS.write }),

  /**
   * A discount code on a one visit, before its payment link goes (docs/decisions/0108-discount-codes.md). Asked
   * straight, not through the outbox: the technician must hear at once whether it applies.
   */
  discountCode: (jobId: string, code: string) =>
    client.post("/api/tech/jobs/{id}/discount-code", {
      path: { id: jobId },
      body: { code },
      patience: PATIENCE_MS.write,
    }),

  /** Whether the consultation just closed may become the client's fit on the spot (ADR 0299). Asked with signal. */
  fitToday: (jobId: string) =>
    client.get("/api/tech/jobs/{id}/fit-today", { path: { id: jobId }, patience: PATIENCE_MS.read }),
  /** Books it, with this technician, as a consultation and fit in one visit. Asked straight, with signal. */
  bookFitToday: (jobId: string) =>
    client.post("/api/tech/jobs/{id}/fit-today", { path: { id: jobId }, patience: PATIENCE_MS.write }),
  /** Whether the demo under way may become a service of the client's own hair patch (ADR 0425). Asked with signal. */
  serviceInstead: (jobId: string) =>
    client.get("/api/tech/jobs/{id}/service-instead", { path: { id: jobId }, patience: PATIENCE_MS.read }),
  /** Changes it, for good; the same again where it was changed already. Asked straight, with signal. */
  changeToService: (jobId: string) =>
    client.post("/api/tech/jobs/{id}/service-instead", { path: { id: jobId }, patience: PATIENCE_MS.write }),
  /** The add-ons the visit under way may take, and those on it. Asked with signal. */
  addOns: (jobId: string) =>
    client.get("/api/tech/jobs/{id}/add-ons", { path: { id: jobId }, patience: PATIENCE_MS.read }),
  /** Adds one, for the client to agree to in their app; the same again where it is on already. Asked straight. */
  addAddOn: (jobId: string, code: string) =>
    client.post("/api/tech/jobs/{id}/add-ons", { path: { id: jobId }, body: { code }, patience: PATIENCE_MS.write }),
  /** Takes one off: its unpaid link closes, and what was paid for it goes back. Asked straight, with signal. */
  removeAddOn: (jobId: string, code: string) =>
    client.delete("/api/tech/jobs/{id}/add-ons/{code}", { path: { id: jobId, code }, patience: PATIENCE_MS.write }),
  /** An add-on's payment link texted to the client again. Asked straight, with signal. */
  resendAddOnLink: (jobId: string, code: string) =>
    client.post("/api/tech/jobs/{id}/add-ons/{code}/payment-link/resend", {
      path: { id: jobId, code },
      patience: PATIENCE_MS.write,
    }),
  /**
   * Whether the client has paid for the hair system sent to them, asked of Razorpay where its word has not come
   * (docs/decisions/0358-the-fit-is-paid-before-it-starts.md). Asked straight, with signal.
   */
  checkFitPayment: (jobId: string) =>
    client.post("/api/tech/jobs/{id}/fit-approval/check", { path: { id: jobId }, patience: PATIENCE_MS.write }),
  /** A one visit's payment link texted to the client again, from the close. Asked straight, with signal. */
  resendLink: (jobId: string) =>
    client.post("/api/tech/jobs/{id}/payment-link/resend", { path: { id: jobId }, patience: PATIENCE_MS.write }),
  /** A demo's client sent an advance link on their fit, for the amount the server works out. Asked straight, with signal. */
  sendAdvance: (jobId: string) =>
    client.post("/api/tech/jobs/{id}/advance-link", { path: { id: jobId }, patience: PATIENCE_MS.write }),
  /** The client's open advance link texted again, from the close. Asked straight, with signal. */
  resendAdvance: (jobId: string) =>
    client.post("/api/tech/jobs/{id}/advance-link/resend", { path: { id: jobId }, patience: PATIENCE_MS.write }),
  /** How the technician suggests finishing a visit left partly done, for ops to book. Asked straight, with signal. */
  finishAsk: (jobId: string, ask: FinishAsk) =>
    client.post("/api/tech/jobs/{id}/finish-ask", { path: { id: jobId }, body: { ask }, patience: PATIENCE_MS.write }),

  /** Where the technician is, from the visit's check-in to its close (docs/decisions/0248-safety.md). Never queued. */
  position: (jobId: string, position: Position) =>
    client.post("/api/tech/jobs/{id}/position", { path: { id: jobId }, body: position, patience: PATIENCE_MS.write }),
  /**
   * The technician's SOS not yet handled by ops, if any; or what became of the hold with this key. Its headers, though
   * none, keep it a request of its own: one shared with an earlier question would answer from before what was heard since.
   */
  ownSos: (hold: string | null) =>
    client.get("/api/tech/sos", { query: { hold: hold ?? undefined }, headers: {}, patience: PATIENCE_MS.read }),
  /**
   * Raises an SOS, with the visit and where they are: ops are paged at once. Asked straight, never queued, and it goes
   * though the app is put away meanwhile.
   */
  sos: (hold: string, jobId: string | null, position: Position | null) =>
    client.post("/api/tech/sos", {
      // Not in the body, which an API older than the key would refuse.
      headers: { [EVENT_ID_HEADER]: hold },
      body: { job_id: jobId, position },
      patience: PATIENCE_MS.sos,
      keepalive: true,
      ahead: true,
    }),
  /** A closer reading of where the technician is, for their open SOS; it pages nobody. */
  sosPosition: (id: string, position: Position) =>
    client.post("/api/tech/sos/{id}/position", {
      path: { id },
      body: position,
      patience: PATIENCE_MS.write,
      ahead: true,
    }),
  /** The technician says they are safe after their SOS, as it was raised and held by then. */
  sosSafe: (id: string, body: components["schemas"]["TechnicianSafeSaid"]) =>
    client.post("/api/tech/sos/{id}/safe", { path: { id }, body, patience: PATIENCE_MS.write, ahead: true }),

  /** The kit: what it holds, what is coming to it, and its pieces to hand back (docs/decisions/0164-the-kit-screen.md). */
  kit: () => client.get("/api/tech/kit", { patience: PATIENCE_MS.read }),
  /** This month's visits closed, by kind and city, at the technician's own rates. */
  month: () => client.get("/api/tech/month", { patience: PATIENCE_MS.read }),
  /** Asks ops for items, in place of the request open. Asked straight, with signal, as the rest of the kit's writes. */
  requestItems: (asked: ItemRequest) =>
    client.post("/api/tech/kit/requests", { body: asked, patience: PATIENCE_MS.write }),
  /** Takes the technician's request back. */
  cancelRequest: (id: string) =>
    client.post("/api/tech/kit/requests/{id}/cancel", { path: { id }, patience: PATIENCE_MS.write }),
  /** Puts back the request taken back, where none has been asked since. */
  restoreRequest: (id: string) =>
    client.post("/api/tech/kit/requests/{id}/restore", { path: { id }, patience: PATIENCE_MS.write }),
  /** A kit or items received, all but what is named as not received. */
  receiveDelivery: (id: string, notReceived: Schema["TechnicianDeliveryReceipt"]["not_received"]) =>
    client.post("/api/tech/kit/deliveries/{id}/receive", {
      path: { id },
      body: { not_received: notReceived },
      patience: PATIENCE_MS.write,
    }),
  /** The tools the technician has, and those they cannot find, by their labels. */
  checkTools: (said: Schema["TechnicianToolCheck"]) =>
    client.post("/api/tech/kit/tools/check", { body: said, patience: PATIENCE_MS.write }),
  /** Asks ops to move a visit, with why. Asked straight, with signal. */
  reschedule: (jobId: string, reason: "client_asked" | "running_late" | "kit_problem") =>
    client.post("/api/tech/jobs/{id}/reschedule-request", {
      path: { id: jobId },
      body: { reason },
      patience: PATIENCE_MS.write,
    }),
  /** Every kind of visit's checklist as ops set it, for Guides. */
  checklists: () => client.get("/api/tech/checklists", { patience: PATIENCE_MS.read }),
  /** The technician's alerts of the last seven days, the kinds they have on, and the key to subscribe to pushes with. */
  alerts: () => client.get("/api/tech/alerts", { patience: PATIENCE_MS.read }),
  /** Every alert read: the inbox was opened. */
  alertsRead: () => client.post("/api/tech/alerts/read", { patience: PATIENCE_MS.write }),
  /** Kinds of alert turned on or off, made with signal. */
  alertSettings: (change: Schema["TechnicianAlertSettingsChange"]) =>
    client.patch("/api/tech/alerts/settings", { body: change, patience: PATIENCE_MS.write }),
  /** This phone takes the technician's pushes, by the address its browser gave. */
  pushSubscribe: (endpoint: string) =>
    client.post("/api/tech/push-subscriptions", { body: { endpoint }, patience: PATIENCE_MS.write }),
  /** The technician's on-time visits and hairline redo rate over the last 30 days. */
  quality: () => client.get("/api/tech/quality", { patience: PATIENCE_MS.read }),
  /** A consultation's packages and what each costs the client, and the looks they made with the try-on. */
  options: (id: string) => client.get("/api/tech/jobs/{id}/options", { path: { id }, patience: PATIENCE_MS.read }),
  /** The client's alerts and their visits closed before this job (docs/decisions/0242-client-record.md). */
  clientHistory: (id: string) =>
    client.get("/api/tech/jobs/{id}/client-history", { path: { id }, patience: PATIENCE_MS.read }),
  /** The technician's asks for leave not yet past, and where each stands. */
  leave: () => client.get("/api/tech/leave", { patience: PATIENCE_MS.read }),
  /** An ask for leave, which ops decide on Tasks. Asked straight, with signal. */
  askLeave: (ask: { from: string; to: string; note?: string; leave_type: LeaveKind }) =>
    client.post("/api/tech/leave", { body: ask, patience: PATIENCE_MS.write }),
  /** The technician's payslips, the latest first, read from Frappe HR as they open Payslips. */
  payslips: () => client.get("/api/tech/payslips", { patience: PATIENCE_MS.read }),
  /**
   * A top-up received in hand: all of it, or of a hair system the pieces scanned, the rest still to come or missing.
   * Asked straight, with signal.
   */
  receiveTopUp: (id: string, units: readonly string[] | null, rest: "on_its_way" | "missing" = "on_its_way") =>
    client.post("/api/tech/kit/transfers/{id}/receive", {
      path: { id },
      body: units === null ? { rest } : { units: [...units], rest },
      patience: PATIENCE_MS.write,
    }),
  /** Returned pieces, and the kit's expired stock, back to its stockroom. */
  handBack: (body: { pieces: string[]; expired: boolean }) =>
    client.post("/api/tech/kit/hand-back", { body, patience: PATIENCE_MS.write }),

  /** A link to PUT one photograph to, good for fifteen minutes. */
  uploadLink: (jobId: string, phase: Phase, angle: Angle) =>
    client.post("/api/tech/jobs/{id}/photos/upload-url", {
      path: { id: jobId },
      body: { phase, angle },
      patience: PATIENCE_MS.write,
    }),

  /** The photograph itself. The link is a path on this host, so this call is same-origin too. */
  upload: (link: string, frame: Blob) =>
    client.request<PhotoTaken | null>("PUT", link, { body: frame, upload: true, patience: PATIENCE_MS.upload }),

  /** A link to PUT the photograph of the door to, before the job is closed as a no-show. */
  doorUploadLink: (jobId: string) =>
    client.post("/api/tech/jobs/{id}/door-photo/upload-url", { path: { id: jobId }, patience: PATIENCE_MS.write }),
  /** The photograph of the door; the no-show names the take it is answered with. */
  uploadDoor: async (jobId: string, link: string, frame: Blob) => {
    const theirs = sameHands();
    const answer = await client.request<{ take: string }>("PUT", link, {
      body: frame,
      upload: true,
      patience: PATIENCE_MS.upload,
    });
    // The API says the same of a link that lapsed and of a visit given to another since.
    if (!answer.ok && answer.status === 404 && theirs()) void askCard(jobId);
    return answer;
  },

  /** Its thumbnail, naming the take the photograph's upload answered, so it is kept beside that take alone. */
  uploadThumbnail: (link: string, take: string, small: Blob) =>
    client.request<null>("PUT", `${link}?take=${encodeURIComponent(take)}`, {
      body: small,
      upload: true,
      patience: PATIENCE_MS.write,
    }),

  /**
   * Every write below goes through the outbox, never straight from a screen
   * (./store/outbox.ts). The outbox keeps each write's path as it queued it,
   * under the API's /api (./routes.ts), and sends it as it was queued.
   */
  send: <T>(path: string, body: unknown, write: Write) =>
    client.request<T>("POST", `/api${path}`, {
      ...(body === undefined ? {} : { json: body }),
      headers: headersOf(write),
      patience: PATIENCE_MS.write,
    }),
};

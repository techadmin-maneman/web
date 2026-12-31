// The technician API, faked in the browser (./fixtures.ts): each call answered from the day's jobs and cards, each
// write kept, and a refusal where mm-api would refuse.

import type { Route, Page, BrowserContext } from "@playwright/test";
import { randomUUID } from "crypto";
// The API's own rule, so the fake cannot drift from it: the piece label it refuses a write for.
import { CHECKLIST as CHECKLISTS } from "../../src/config/job-sheet.ts";
import { isPieceCode } from "../../src/config/pieces.ts";
import { VISIT_TYPES } from "../../src/config/visit-types.ts";
import { assertInContract } from "../contract.ts";
import { type FakeSos, sosOf, sosRaised, sosSafe, sosTold } from "./fake-sos.ts";
import {
  type VisitType,
  type Card,
  type Piece,
  type HairProfile,
  type AddressParts,
  type Progress,
  type TechReply,
  CHECKLIST,
  NOTHING_DONE,
  card,
  todayInIndia,
  CHALLENGE_ID,
  ME,
  jobsToday,
  dayAfter,
  jobsTomorrow,
  jobsYesterday,
  dayBefore,
  ROHITS_PIECE,
  JOB_ID,
  LOCKED_JOB_ID,
  lockedCard,
  SECOND_JOB_ID,
  secondCard,
  TOMORROW_JOB_ID,
  relockedOf,
  tomorrowCard,
  type Step,
} from "./fixtures.ts";

export interface Write {
  readonly path: string;
  readonly eventId: string | null;
  /** The job's start as the phone held it when it queued the write. */
  readonly startsAt: string | null;
  readonly body: unknown;
}

export interface Fake {
  /** False stands for a basement: every call fails as it does with no signal. */
  online: boolean;
  /** How long the job's card takes to come, as on a slow network. */
  slowCardMs: number;
  /** How long who is signed in takes to come once a code is verified, as on a slow network. */
  slowMeMs: number;
  /** Holds the sign-out's answer until it settles, for a test to look at the screen while it is on its way. */
  signOutHeld: Promise<void> | null;
  /** False until a code is verified: the API has no session for this phone, and every call but the sign-in's is a 401. */
  signedIn: boolean;
  /** True once ops revoke the phone: every call is a 401 `device_revoked`. */
  revoked: boolean;
  /** True once ops switch the technician off: every call but the sign-in's is a 401 `technician_inactive`. */
  switchedOff: boolean;
  /** True makes the next code the phone checks one the API has closed, a `410`. */
  codeClosed: boolean;
  /** Every mobile number a code was asked for, in order. */
  readonly codesSent: string[];
  /** True makes the day's list arrive in a shape the app cannot draw, as a broken release might send it. */
  malformed: boolean;
  /** Set to make the next write answer `409 superseded` with these fields. */
  supersede: readonly string[] | null;
  /** Set with `supersede` to name whom the job went to, and when, as the API does (open point 92). */
  wentTo: WentTo;
  /**
   * True once ops have given the job to someone else: its card and a
   * photograph's PUT answer 404, as the API answers for a job that is not this
   * technician's, and a write or an upload link answers `409 superseded`
   * naming the field, and whom the job went to where `wentTo` says.
   */
  moved: boolean;
  /**
   * Set to move the job to another time: a write that holds any other answers
   * `409 superseded`, field time, and the card answers the new time, as the
   * API does once the phone asks again.
   */
  movedTo: string | null;
  /** Set to make the no-show refuse with `409 too_early_to_close`, as it does before the wait runs. */
  tooEarly: boolean;
  /** Set to make a check-in refuse with `409 too_early_to_arrive`, as it does before the job's earliest check-in. */
  checkInEarly: boolean;
  /** Set to a photograph's slot, as `before-top`, to refuse its file with `422 photo_invalid_file`, as an empty one is. */
  refusedPhoto: string | null;
  /** What the check-in answers: pass, or a distance outside the radius. */
  checkIn: { passed: boolean; distance_m: number | null };
  /** How long the no-show wait runs from the check-in, in whole minutes, as ops set it. */
  waitMinutes: number;
  /** The card's booked start, for a test whose wait depends on it; the fixture's 9:30 am when null. */
  startsAt: string | null;
  /**
   * Set to answer a passing check-in with only this many milliseconds of the wait
   * left, so a test need not wait whole minutes. The API answers so for a check-in
   * the phone made earlier and sent late, which keeps its claimed time (ADR 0065).
   */
  waitLeftMs: number | null;
  /** False for an address saved by typing, which has no coordinate for Navigate to take. */
  pin: boolean;
  /** The first job's type: a replacement or a first fit has the piece step. */
  type: VisitType;
  /** True makes the first job a consultation and fit in one visit. */
  oneVisit: boolean;
  /** The discount code already on the one visit, or none. */
  discountCode: Card["discount_code"];
  /** The service the first job was sold as, or none. */
  service: Card["service"];
  /** What the one visit's client decided, as its piece step landed; the fake records it as the step lands. */
  clientChoice: Card["client_choice"];
  /** Whether the one visit's client pays in their app before the fit (ADR 0358), and that approval as it stands. */
  payBeforeFit: boolean;
  fitApproval: Card["fit_approval"];
  /** Whether the client accepted the line on a patch we did not supply (ADR 0406); null for any other visit. */
  ownPatch: Card["own_patch"];
  /** Whether the demo may become a service of the client's own hair patch (ADR 0425). */
  mayBeService: boolean;
  currentPatch: Card["current_patch"];
  serviceEvery?: Card["service_every"];
  /** How the visit is paid; null for the fixture's own. */
  badge: Card["badge"] | null;
  /** The fit's sign-off as it stands; none asked for until a test gives one. */
  signOff: Card["sign_off"];
  /** The client's pieces on the card. */
  pieces: Piece[];
  /** The hair systems the technician's kit holds, on the card. */
  kitHairSystems: Card["kit_hair_systems"];
  /** The kit screen: what it holds, what is coming, and its pieces to hand back; and what it is after a kit write. */
  kit: Omit<TechReply<"/api/tech/kit">, "today">;
  kitAfter: Omit<TechReply<"/api/tech/kit">, "today"> | null;
  /** The technician's month, as GET /api/tech/month answers. */
  month: TechReply<"/api/tech/month">;
  /** The technician's quality over the last 30 days, for Me. */
  quality: TechReply<"/api/tech/quality">;
  /** The technician's alerts, the kinds on, and the push key; empty, all on and no key to begin. */
  inbox: TechReply<"/api/tech/alerts">;
  /** Each kind's checklist as ops set it, for Guides; null answers as the committed lists do. */
  checklists: TechReply<"/api/tech/checklists">["checklists"] | null;
  /** The push addresses this phone gave, in order. */
  pushSubscriptions: string[];
  /** A consultation's options: its packages and prices, and the client's try-on looks. */
  options: TechReply<"/api/tech/jobs/{id}/options">;
  /** The client's alerts and the last technician's note on the card; none unless a test gives them. */
  alerts: Card["client_alerts"];
  handoff: Card["handoff"];
  /** The steps ops sent back on the first job, with why (docs/decisions/0246-closed-and-sent-back.md); none to begin. */
  sentBack: Card["sent_back"];
  /** The technician's open ask that ops move the first job; none to begin. */
  rescheduleAsked: Card["reschedule_asked"];
  /** A one visit's payment link on the card; none to begin. */
  paymentLink: Card["payment_link"];
  /** A demo's advance on the client's fit, as the card says it stands; none to begin. */
  advance?: Card["advance"];
  /** Set to refuse the link texted again with this code: `rate_limited`, past three a day, is a 429; any other a 503. */
  resendRefused: string | null;
  /** What sending the link again comes to: resent, unless a test says otherwise. */
  resendOutcome: "resent" | "sent" | "closed";
  /** True once ops have closed the job by hand: a write answers `409 already_closed`. */
  closedByOps: boolean;
  /** Each position the phone sent (docs/decisions/0248-safety.md). */
  readonly positions: unknown[];
  /** The technician's SOS not yet handled; none unless the phone raised one or a test gives one. */
  sos: FakeSos | null;
  /** Milliseconds the read of the technician's SOS takes, answering what was open when it was asked. */
  slowSosReadMs: number;
  /** Set to refuse an SOS and its "I'm safe", as with no signal neither reaches the API. */
  sosRefused: boolean;
  /** True for a past visit whose card has locked again, the day after it: no client, no address. */
  relocked: boolean;
  /** Whether there is a photograph to compare each angle with, before the visit and after it. */
  compare: boolean;
  /** The client's earlier visits counted, as the card carries them; none to begin. */
  clientVisits: Card["client_visits"];
  /** Where the visit was booked, as the card says. */
  bookedVia: Card["booked_via"];
  /** The client's history, as GET /api/tech/jobs/{id}/client-history answers. */
  history: TechReply<"/api/tech/jobs/{id}/client-history">;
  /** The technician's asks for leave, as GET /api/tech/leave answers; an ask adds one, with ops. */
  leave: TechReply<"/api/tech/leave">;
  /** The technician's payslips, as GET /api/tech/payslips answers; each one's PDF is a few bytes naming it. */
  payslips: TechReply<"/api/tech/payslips">;
  /** The client's hair profile on the card, or none recorded. */
  profile: HairProfile | null;
  /** Their birth year on the card; null until someone asks them. */
  birthYear: number | null;
  /** The checklist on the card: three items unless a test gives a longer one. */
  checklist: Card["checklist"];
  /** Why a client may not go ahead, as ops set it; the committed list while null. */
  lostReasons: Card["lost_reasons"] | null;
  /** Parts of the address beyond the fixture's two lines. */
  address: AddressParts;
  /** Whether the client has a last visit with an after photograph. */
  lastVisit: boolean;
  /** The day-before WhatsApp: undefined when none was sent, null when it never arrived. */
  reminderDelivered: string | null | undefined;
  /** True puts one unlocked job on tomorrow's list. */
  tomorrow: boolean;
  /** How long the day's first job lasts on its list, in place of its type's; null for its type's. */
  firstMinutes: number | null;
  /** True puts a job begun and never closed on yesterday's list. */
  yesterday: boolean;
  /** True fails the call for today's list, as a network having a bad minute would. */
  dayFails: boolean;
  /** Every write that reached the API, in the order it arrived. */
  readonly writes: Write[];
  /** Every photograph PUT to an upload link, by its angle. */
  readonly photos: string[];
  /** The takes of the photographs of the door, as uploaded before a no-show. */
  readonly doorPhotos: string[];
  /** Every thumbnail PUT beside a photograph, by its angle. */
  readonly thumbnails: string[];
  /** What the job's card reports, which the fake moves on as writes land. */
  progress: Progress;
}

const accepted = (fake: Fake, eventId: string | null): TechReply<"/api/tech/jobs/{id}/start", "post", 202> => ({
  event_id: eventId ?? "",
  replayed: false,
  write_state: "written",
  fsm_write_state: "written",
  progress: fake.progress,
});

/** Sends the fake's answer, once the contract says mm-api could have sent it (e2e/contract.ts). */
function reply(route: Route, status: number, body?: unknown): Promise<void> {
  const request = route.request();
  assertInContract("tech", request.method(), new URL(request.url()).pathname, status, body);
  return body === undefined ? route.fulfill({ status }) : route.fulfill({ status, json: body });
}

/** A piece in our records that is another client's: the API refuses to fit it on this job. */
const ANOTHER_CLIENTS_PIECE = "MM-STD-9999-Z";

/** Whom a job went to, by first name, and when, as a `409 superseded` names the other technician. */
type WentTo = { technician: string; at: string | null } | null;
const refuse = (route: Route, status: number, code: string, fields: readonly string[] = [], moved: WentTo = null) =>
  reply(route, status, {
    error:
      moved === null
        ? { code, request_id: "test", fields: [...fields] }
        : { code, request_id: "test", fields: [...fields], moved },
  });

/** The field a fitted piece's step is refused on, as the API refuses it; null for one it takes. */
function pieceRefused(body: { piece_code?: string; no_label?: boolean; stock_code?: string } | null): string | null {
  if (body?.no_label !== true) return isPieceCode(body?.piece_code ?? "") ? null : "piece_code";
  if (body.piece_code !== undefined) return "piece_code";
  return body.stock_code === undefined ? "stock_code" : null;
}

/** A 1×1 grey PNG: the last visit's photograph, which is nobody's. */
const LAST_VISIT_PHOTO = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgAB4iG8MwAAAABJRU5ErkJggg==",
  "base64",
);

/** The client's one try-on look, which the same grey square stands for. */
const LOOK_ID = "c0000000-0000-4000-8000-000000000001";

/**
 * Answers the technician API for one page. Anything not named here is a 404, so
 * a screen calling a route nobody agreed to fails the test rather than passing
 * quietly.
 *
 * `on` is the page, except where a service worker is running: a worker's own
 * calls reach browserContext.route() and not page.route(), so the offline tests
 * pass the context instead (e2e/tech/offline.e2e.ts).
 */

export async function fakeTech(page: Page, empty = false, on: Page | BrowserContext = page): Promise<Fake> {
  const fake: Fake = {
    online: true,
    slowCardMs: 0,
    slowMeMs: 0,
    signOutHeld: null,
    signedIn: true,
    revoked: false,
    switchedOff: false,
    codeClosed: false,
    codesSent: [],
    malformed: false,
    supersede: null,
    wentTo: null,
    moved: false,
    movedTo: null,
    tooEarly: false,
    checkInEarly: false,
    refusedPhoto: null,
    checkIn: { passed: true, distance_m: 40 },
    waitMinutes: 15,
    startsAt: null,
    waitLeftMs: null,
    pin: true,
    type: "service",
    oneVisit: false,
    discountCode: null,
    service: null,
    clientChoice: null,
    payBeforeFit: false,
    fitApproval: null,
    ownPatch: null,
    mayBeService: false,
    currentPatch: null,
    badge: null,
    signOff: null,
    pieces: [],
    kitHairSystems: [],
    kit: {
      held: [],
      coming: [],
      returned: [],
      forecast: [],
      visits: 0,
      pieces: [],
      asked: null,
      deliveries: [],
      tools: [],
      check_by: null,
      items: [],
    },
    kitAfter: null,
    profile: null,
    birthYear: null,
    checklist: CHECKLIST,
    lostReasons: null,
    address: {},
    lastVisit: false,
    reminderDelivered: undefined,
    tomorrow: false,
    firstMinutes: null,
    yesterday: false,
    dayFails: false,
    writes: [],
    quality: { visits: 18, on_time: 17, fits: 9, redone: 1, rating: 4.6, rating_days: 90 },
    inbox: {
      alerts: [],
      settings: { time_to_leave: true, day_ahead: true, job_changes: true, running_over: true },
      leave_notice_min: 10,
      day_ahead_hour: 20,
      push_key: null,
    },
    checklists: null,
    pushSubscriptions: [],
    month: {
      month: "2026-10",
      lines: [
        { kind: "service", city: "Gurgaon", visits: 12, rate: 45_000, amount: 540_000 },
        { kind: "first_fit", city: "Gurgaon", visits: 2, rate: null, amount: null },
      ],
    },
    leave: { requests: [], balances: { casual: 9, sick: 7, privilege: 3.75 } },
    payslips: {
      payslips: [
        { id: "Sal Slip/HR-EMP-00002/00002", month: "2027-01", net: 3_098_800 },
        { id: "Sal Slip/HR-EMP-00002/00001", month: "2026-12", net: 2_950_000 },
      ],
    },
    options: {
      packages: [
        {
          code: "essential",
          name: "Mane Man Essential",
          description: "A natural hairline, worn every day.",
          first_fit: { amount_ex_gst: 3_200_000, amount: 3_776_000, gst_percent: 18 },
          service: { amount_ex_gst: 200_000, amount: 236_000, gst_percent: 18 },
          service_every_days: 30,
          replacement: null,
          replace_after_months: 6,
        },
      ],
      looks: [{ id: LOOK_ID, made_on: "2026-09-20", url: `/api/tech/jobs/${JOB_ID}/looks/${LOOK_ID}` }],
    },
    alerts: [],
    handoff: null,
    sentBack: [],
    rescheduleAsked: null,
    paymentLink: null,
    resendRefused: null,
    resendOutcome: "resent",
    closedByOps: false,
    positions: [],
    sos: null,
    slowSosReadMs: 0,
    sosRefused: false,
    relocked: false,
    history: { alerts: [], visits: [] },
    clientVisits: { count: 0, first: null },
    bookedVia: null,
    compare: false,
    photos: [],
    doorPhotos: [],
    thumbnails: [],
    progress: NOTHING_DONE,
  };

  /** The first job, as the day's list names it while steps of it are sent back. */
  const toFix = (today: string) =>
    fake.sentBack.length === 0
      ? []
      : [
          {
            id: JOB_ID,
            starts_at: jobCard(today).starts_at,
            type: fake.type,
            client_name: "Rohit M.",
            steps: fake.sentBack.map((one) => one.kind),
          },
        ];

  const jobCard = (today: string) =>
    card(today, fake.progress, {
      pin: fake.pin,
      type: fake.type,
      waitMinutes: fake.waitMinutes,
      startsAt: fake.startsAt,
      pieces: fake.pieces,
      lastVisit: fake.lastVisit,
      reminderDelivered: fake.reminderDelivered,
      address: fake.address,
      oneVisit: fake.oneVisit,
      profile: fake.profile,
      birthYear: fake.birthYear,
      checklist: fake.checklist,
      lostReasons: fake.lostReasons ?? undefined,
      discountCode: fake.discountCode,
      service: fake.service,
      clientChoice: fake.clientChoice,
      payBeforeFit: fake.payBeforeFit,
      fitApproval: fake.fitApproval,
      ownPatch: fake.ownPatch,
      mayBeService: fake.mayBeService,
      currentPatch: fake.currentPatch,
      serviceEvery: fake.serviceEvery,
      badge: fake.badge,
      signOff: fake.signOff,
      kitHairSystems: fake.kitHairSystems,
      alerts: fake.alerts,
      handoff: fake.handoff,
      sentBack: fake.sentBack,
      paymentLink: fake.paymentLink,
      advance: fake.advance,
      rescheduleAsked: fake.rescheduleAsked,
      clientVisits: fake.clientVisits,
      bookedVia: fake.bookedVia,
    });

  await on.route("**/api/tech/**", async (route: Route) => {
    if (!fake.online) return route.abort();
    const url = new URL(route.request().url());
    const path = url.pathname;
    const method = route.request().method();
    const headers = route.request().headers();
    const eventId = headers["x-client-event-id"] ?? null;
    const startsAt = headers["x-job-starts-at"] ?? null;
    // Asked on every request, so a run that crosses midnight in India reads the new day as the app does.
    const today = todayInIndia();

    // The sign-in: a code for any number, and any six digits right unless the code was closed.
    if (method === "POST" && path === "/api/tech/auth/otp") {
      const body = route.request().postDataJSON() as { mobile: string };
      fake.codesSent.push(body.mobile);
      return reply(route, 202, { challenge_id: CHALLENGE_ID, expires_in_s: 600, resend_in_s: 30 });
    }
    if (method === "POST" && path === "/api/tech/auth/verify") {
      if (fake.codeClosed) return refuse(route, 410, "code_expired");
      fake.signedIn = true;
      return reply(route, 200, { verified: true, first_name: ME.first_name, device_id: ME.device.device_id });
    }
    if (fake.revoked) return refuse(route, 401, "device_revoked");
    if (fake.switchedOff) return refuse(route, 401, "technician_inactive");
    if (!fake.signedIn) return refuse(route, 401, "session_required");

    // The photograph itself, and its thumbnail: PUT to the links the API handed out.
    if (method === "PUT" && path.startsWith("/api/tech/photos/")) {
      if (fake.moved) return refuse(route, 404, "not_found");
      const slot = path.slice("/api/tech/photos/".length);
      if (slot.endsWith("/small")) {
        fake.thumbnails.push(slot.slice(0, -"/small".length));
        return reply(route, 204);
      }
      if (slot === fake.refusedPhoto) return refuse(route, 422, "photo_invalid_file");
      fake.photos.push(slot);
      return reply(route, 200, { take: randomUUID() });
    }

    // The photograph of the door a no-show is sent with, and the take the no-show names it by.
    if (method === "PUT" && path.startsWith("/api/tech/door-photos/")) {
      const take = randomUUID();
      fake.doorPhotos.push(take);
      return reply(route, 200, { take });
    }

    if (method === "POST") {
      if (path === "/api/tech/auth/logout") {
        if (fake.signOutHeld !== null) await fake.signOutHeld;
        return reply(route, 204);
      }
      if (path.endsWith("/door-photo/upload-url")) {
        return reply(route, 201, {
          upload_url: "/api/tech/door-photos/door",
          expires_at: new Date(Date.now() + 900000).toISOString(),
        });
      }
      if (path === "/api/tech/leave") {
        const ask = route.request().postDataJSON() as {
          from: string;
          to: string;
          note?: string;
          leave_type?: "casual" | "sick" | "privilege" | "unpaid";
        };
        fake.writes.push({ path, eventId, startsAt, body: ask });
        const asked = {
          id: randomUUID(),
          from: ask.from,
          to: ask.to,
          note: ask.note ?? null,
          state: "asked" as const,
          requested_at: new Date().toISOString(),
          leave_type: ask.leave_type ?? null,
        };
        fake.leave = { ...fake.leave, requests: [asked, ...fake.leave.requests] };
        return reply(route, 201, fake.leave);
      }
      // Safety's writes are asked straight, never queued (docs/decisions/0248-safety.md).
      if (path === `/api/tech/jobs/${JOB_ID}/position`) {
        fake.positions.push(route.request().postDataJSON() as unknown);
        return reply(route, 204);
      }
      if (path === "/api/tech/sos") {
        if (fake.sosRefused) return route.abort("internetdisconnected");
        fake.writes.push({ path, eventId, startsAt, body: route.request().postDataJSON() as unknown });
        fake.sos = sosRaised(fake.sos, eventId ?? randomUUID());
        return reply(route, 201, sosTold(fake.sos));
      }
      if (fake.sos !== null && path === `/api/tech/sos/${fake.sos.id}/position`) {
        fake.writes.push({ path, eventId, startsAt, body: route.request().postDataJSON() as unknown });
        return reply(route, 204);
      }
      if (fake.sos !== null && path === `/api/tech/sos/${fake.sos.id}/safe`) {
        if (fake.sosRefused) return route.abort("internetdisconnected");
        const safe = sosSafe(fake.sos, route.request().postDataJSON() as Parameters<typeof sosSafe>[1]);
        if (safe === null) return refuse(route, 404, "not_found");
        fake.sos = safe;
        return reply(route, 204);
      }
      if (path === "/api/tech/push-subscriptions") {
        const { endpoint } = route.request().postDataJSON() as { endpoint: string };
        fake.pushSubscriptions.push(endpoint);
        return reply(route, 201, { endpoint, subscribed_at: new Date().toISOString() });
      }
      if (path === "/api/tech/alerts/read") {
        fake.writes.push({ path, eventId, startsAt, body: null });
        fake.inbox = { ...fake.inbox, alerts: fake.inbox.alerts.map((alert) => ({ ...alert, read: true })) };
        return reply(route, 204);
      }
      if (path === `/api/tech/jobs/${JOB_ID}/reschedule-request`) {
        const body = route.request().postDataJSON() as { reason: "client_asked" | "running_late" | "kit_problem" };
        fake.writes.push({ path, eventId, startsAt, body });
        return reply(route, 200, { asked_at: new Date().toISOString(), reason: body.reason });
      }
      // The technician's asks of ops go straight, never queued (docs/decisions/0249-schedule-kit-and-me.md), nor do the
      // kit's other writes (docs/decisions/0164-the-kit-screen.md).
      if (path.startsWith("/api/tech/kit/")) {
        fake.writes.push({ path, eventId, startsAt, body: route.request().postDataJSON() as unknown });
        // Read again, the kit is as the write left it.
        fake.kit = fake.kitAfter ?? fake.kit;
        return reply(route, 200, { ...fake.kit, today });
      }
      if (path.endsWith("/photos/upload-url")) {
        if (fake.moved) return refuse(route, 409, "superseded", ["technician"], fake.wentTo);
        const body = route.request().postDataJSON() as { phase: string; angle: string };
        return reply(route, 201, {
          upload_url: `/api/tech/photos/${body.phase}-${body.angle}`,
          small_upload_url: `/api/tech/photos/${body.phase}-${body.angle}/small`,
          expires_at: new Date(Date.now() + 900000).toISOString(),
        });
      }

      if (fake.moved) return refuse(route, 409, "superseded", ["technician"], fake.wentTo);
      if (fake.movedTo !== null && startsAt !== null && startsAt !== fake.movedTo) {
        return refuse(route, 409, "superseded", ["time"]);
      }

      const changed = fake.supersede;
      if (changed !== null) return refuse(route, 409, "superseded", changed, fake.wentTo);
      if (fake.closedByOps) return refuse(route, 409, "already_closed");
      if (path.endsWith("/no-show") && fake.tooEarly) return refuse(route, 409, "too_early_to_close");
      if (path.endsWith("/checkin") && fake.checkInEarly) return refuse(route, 409, "too_early_to_arrive");

      // A one visit's client may decide against the fit, or book it for later, when the piece step carries no label;
      // a piece with none to read names the hair system picked from the kit instead, as the API takes it
      // (src/routes/tech/jobs.piece.ts).
      const body = route.request().postDataJSON() as {
        piece_code?: string;
        no_label?: boolean;
        stock_code?: string;
        declined?: boolean;
        product?: string;
        fit_later?: boolean;
      } | null;
      const declined = body?.declined === true;
      const later = body?.fit_later === true;
      const refused = path.endsWith("/piece") && !declined && !later ? pieceRefused(body) : null;
      if (refused !== null) return refuse(route, 400, "invalid_request", [refused]);
      fake.writes.push({ path, eventId, startsAt, body });
      if (path.endsWith("/piece") && fake.oneVisit) {
        const product = body?.product ?? "";
        fake.clientChoice = declined ? { declined: true } : later ? { product, fit_later: true } : { product };
      }

      if (path.endsWith("/checkin")) {
        const now = new Date();
        const waitEnds = new Date(now.getTime() + (fake.waitLeftMs ?? fake.waitMinutes * 60000)).toISOString();
        if (fake.checkIn.passed) {
          fake.progress = {
            ...fake.progress,
            checked_in_at: now.toISOString(),
            wait_ends_at: waitEnds,
            distance_m: fake.checkIn.distance_m,
          };
        }
        return reply(route, 200, {
          passed: fake.checkIn.passed,
          distance_m: fake.checkIn.distance_m,
          radius_m: 200,
          checked_in_at: now.toISOString(),
          wait_ends_at: fake.checkIn.passed ? waitEnds : null,
          accepted: fake.checkIn.passed ? accepted(fake, eventId) : null,
        });
      }
      if (path.endsWith("/start")) {
        fake.progress = { ...fake.progress, started_at: new Date().toISOString() };
        return reply(route, 202, accepted(fake, eventId));
      }

      // The profile is no job event: its answer carries no FSM write (docs/decisions/0106-a-clients-hair-profile.md).
      if (path.endsWith("/profile")) {
        fake.progress = { ...fake.progress, steps_done: [...fake.progress.steps_done, "profile"] };
        return reply(route, 202, { event_id: eventId ?? "", replayed: false, progress: fake.progress });
      }
      // A word to the client from the job (docs/decisions/0145-technician-presets.md).
      if (path.endsWith("/updates")) return reply(route, 200, { sent: true });
      // From the close (docs/decisions/0246-closed-and-sent-back.md): the link texted again, and how to finish.
      if (path.endsWith("/payment-link/resend")) {
        if (fake.resendRefused !== null)
          return refuse(route, fake.resendRefused === "rate_limited" ? 429 : 503, fake.resendRefused);
        return reply(route, 200, { outcome: fake.resendOutcome });
      }
      if (path.endsWith("/finish-ask")) return reply(route, 204);
      // A one visit's hair system sent to the client to approve and pay for, and Razorpay asked whether it is paid
      // (docs/decisions/0358-the-fit-is-paid-before-it-starts.md): the test pays it by setting the approval itself.
      if (path.endsWith("/fit-approval")) {
        const product = body?.product ?? "";
        const asked = new Date().toISOString();
        const asks = (fake.fitApproval?.asks ?? 0) + 1;
        fake.fitApproval = {
          state: "asked",
          product,
          asks,
          asked_at: asked,
          answered_at: null,
          paid_at: null,
          refunded: false,
        };
        return reply(route, 200, fake.fitApproval);
      }
      // The client asked to sign the fit off (docs/decisions/0254-client-signs-off-the-fit.md): the test answers for them.
      if (path.endsWith("/sign-off-request")) {
        fake.signOff = {
          state: "asked",
          checks: null,
          flag_text: null,
          declined_reason: null,
          asked_at: new Date().toISOString(),
          asks: (fake.signOff?.asks ?? 0) + 1,
          signed_at: null,
          guarantee_days: null,
        };
        return reply(route, 200, fake.signOff);
      }
      // The client asked to accept the line on their own patch (docs/decisions/0406-service-your-own-patch.md).
      if (path.endsWith("/own-patch-request")) {
        fake.ownPatch = {
          accepted_at: fake.ownPatch?.accepted_at ?? null,
          asked_at: new Date().toISOString(),
          asks: (fake.ownPatch?.asks ?? 0) + 1,
          price: fake.ownPatch?.price ?? null,
        };
        return reply(route, 200, fake.ownPatch);
      }
      if (path.endsWith("/fit-approval/check")) {
        return fake.fitApproval === null ? refuse(route, 404, "not_found") : reply(route, 200, fake.fitApproval);
      }
      // Fit today (ADR 0299): a test that books it answers the call itself; here, nothing to book.
      if (path.endsWith("/fit-today")) return refuse(route, 404, "not_found");
      if (path.endsWith("/no-show")) {
        fake.progress = { ...fake.progress, outcome: "no_show" };
        return reply(route, 200, {
          closed: true,
          wait_ends_at: new Date().toISOString(),
          case_id: "b0000000-0000-4000-8000-000000000001",
          accepted: accepted(fake, eventId),
        });
      }

      const step = stepOf(path, body as { phase?: string } | null);
      if (step !== null) {
        fake.progress = { ...fake.progress, steps_done: [...fake.progress.steps_done, step] };
        // A step sent back is cleared by landing again, as the API's is.
        fake.sentBack = fake.sentBack.filter((one) => one.kind !== step);
        if (step === "outcome") {
          const outcome = (body as { outcome?: string } | null)?.outcome ?? "done";
          fake.progress = { ...fake.progress, outcome };
        }
        return reply(route, 202, accepted(fake, eventId));
      }
      return refuse(route, 404, "not_found");
    }

    if (path === "/api/tech/me") {
      if (fake.slowMeMs > 0) await new Promise((resolve) => setTimeout(resolve, fake.slowMeMs));
      return reply(route, 200, ME);
    }
    if (path === "/api/tech/kit") return reply(route, 200, { ...fake.kit, today });
    if (path === "/api/tech/sos") {
      const open = sosOf(fake.sos, url.searchParams.get("hold"));
      if (fake.slowSosReadMs > 0) await new Promise((resolve) => setTimeout(resolve, fake.slowSosReadMs));
      return reply(route, 200, { sos: open });
    }
    if (path === "/api/tech/month") return reply(route, 200, fake.month);
    if (path === "/api/tech/quality") return reply(route, 200, fake.quality);
    if (method === "GET" && path === "/api/tech/alerts") return reply(route, 200, fake.inbox);
    if (path === "/api/tech/checklists") {
      const committed = Object.fromEntries(
        VISIT_TYPES.map((type) => [type, CHECKLISTS[type].map(({ id, label }) => ({ id, label }))]),
      ) as TechReply<"/api/tech/checklists">["checklists"];
      return reply(route, 200, { checklists: fake.checklists ?? committed });
    }
    // The kinds on, changed with signal (docs/decisions/0250-guides-and-alerts.md).
    if (method === "PATCH" && path === "/api/tech/alerts/settings") {
      const change = route.request().postDataJSON() as Partial<Fake["inbox"]["settings"]>;
      fake.writes.push({ path, eventId: null, startsAt: null, body: change });
      fake.inbox = { ...fake.inbox, settings: { ...fake.inbox.settings, ...change } };
      return reply(route, 200, fake.inbox.settings);
    }
    if (method === "GET" && path === "/api/tech/leave") return reply(route, 200, fake.leave);
    if (method === "GET" && path === "/api/tech/payslips") return reply(route, 200, fake.payslips);
    if (method === "GET" && path === "/api/tech/payslips/pdf") {
      const slip = url.searchParams.get("slip") ?? "";
      if (!fake.payslips.payslips.some((each) => each.id === slip)) return refuse(route, 404, "not_found");
      assertInContract("tech", method, path, 200);
      return route.fulfill({
        status: 200,
        contentType: "application/pdf",
        headers: { "Content-Disposition": 'inline; filename="payslip.pdf"' },
        body: `%PDF-1.4 ${slip}`,
      });
    }
    if (path === "/api/tech/jobs") {
      const date = url.searchParams.get("date") ?? "";
      // Outside the contract on purpose: what a broken release might send, which the app must survive.
      if (fake.malformed) return route.fulfill({ json: { date, jobs: null } });
      if (date === today && fake.dayFails) return route.abort("failed");
      // The visits with steps sent back come with every day's list, whatever its date.
      const sent_back = toFix(today);
      // Tomorrow's list as it stands once the evening's lock has run; a later day's may still be given more.
      const settled = date <= dayAfter(today);
      if (date === dayBefore(today) && fake.yesterday) {
        return reply(route, 200, { date, jobs: jobsYesterday(today), settled, sent_back });
      }
      if (date === today) {
        const progress = { started_at: fake.progress.started_at, outcome: fake.progress.outcome };
        const listed = empty ? [] : jobsToday(date, fake.type, progress, fake.oneVisit);
        const jobs = listed.map((job, at) =>
          at === 0 && fake.firstMinutes !== null ? { ...job, minutes: fake.firstMinutes } : job,
        );
        return reply(route, 200, { date, jobs, settled, sent_back });
      }
      if (date === dayAfter(today) && fake.tomorrow) {
        return reply(route, 200, { date, jobs: jobsTomorrow(today), settled, sent_back });
      }
      return reply(route, 200, { date, jobs: [], settled, sent_back });
    }
    if (path === "/api/tech/pieces/lookup") {
      const code = url.searchParams.get("code") ?? "";
      if (!isPieceCode(code)) return refuse(route, 404, "not_found");
      // As the API answers (src/routes/tech/pieces.ts): a unit in the technician's kit is theirs to fit, named by its
      // hair system; a piece in our records is this client's or another's; any other label is not found.
      const system = fake.kitHairSystems.find((each) => each.units.some((one) => one.code === code));
      const unit = system?.units.find((one) => one.code === code);
      if (system !== undefined && unit !== undefined) {
        const piece = { ...ROHITS_PIECE, piece_code: code, base: system.name, supplier_lot: unit.lot_code };
        return reply(route, 200, {
          piece: { ...piece, fitted_at: null, replacement_due_at: null },
          belongs_to_this_job: true,
          in_kit: true,
        });
      }
      if (code !== ROHITS_PIECE.piece_code && code !== ANOTHER_CLIENTS_PIECE) return refuse(route, 404, "not_found");
      return reply(route, 200, {
        piece: { ...ROHITS_PIECE, piece_code: code },
        belongs_to_this_job: code === ROHITS_PIECE.piece_code,
        in_kit: false,
      });
    }
    if (path === `/api/tech/jobs/${JOB_ID}/options`) return reply(route, 200, fake.options);
    // Fit today's offer at a consultation's close (ADR 0299): none, unless a test answers the call itself.
    if (path === `/api/tech/jobs/${JOB_ID}/fit-today`)
      return reply(route, 200, { offer: null, refusal: "not_offered" });
    if (path === `/api/tech/jobs/${JOB_ID}/looks/${LOOK_ID}`) {
      assertInContract("tech", method, path, 200);
      return route.fulfill({ contentType: "image/png", body: LAST_VISIT_PHOTO });
    }
    if (path === `/api/tech/jobs/${JOB_ID}/client-history`) return reply(route, 200, fake.history);
    if (path.startsWith(`/api/tech/jobs/${JOB_ID}/compare/`)) {
      if (!fake.compare) return refuse(route, 404, "not_found");
      assertInContract("tech", method, path, 200);
      return route.fulfill({ contentType: "image/png", body: LAST_VISIT_PHOTO });
    }
    if (path.startsWith(`/api/tech/jobs/${JOB_ID}/history-photos/`)) {
      assertInContract("tech", method, path, 200);
      return route.fulfill({ contentType: "image/png", body: LAST_VISIT_PHOTO });
    }
    if (path === `/api/tech/jobs/${JOB_ID}`) {
      if (fake.slowCardMs > 0) await new Promise((resolve) => setTimeout(resolve, fake.slowCardMs));
      if (fake.moved) return refuse(route, 404, "not_found");
      const answered = fake.relocked ? relockedOf(jobCard(today)) : jobCard(today);
      if (fake.movedTo === null) return reply(route, 200, answered);
      // Moved, the client's window moves with the start, as the API works it out from the start.
      const window = Date.parse(answered.arrives_by) - Date.parse(answered.starts_at);
      const arrivesBy = new Date(Date.parse(fake.movedTo) + window).toISOString();
      return reply(route, 200, { ...answered, starts_at: fake.movedTo, arrives_by: arrivesBy });
    }
    // Every visit a day lists has its card, as the API's do: one refused leaves the phone.
    if (path === `/api/tech/jobs/${SECOND_JOB_ID}`) return reply(route, 200, secondCard(today));
    if (path === `/api/tech/jobs/${LOCKED_JOB_ID}`) return reply(route, 200, lockedCard(today));
    if (path === `/api/tech/jobs/${TOMORROW_JOB_ID}` && fake.tomorrow) {
      return reply(route, 200, tomorrowCard(today));
    }
    return refuse(route, 404, "not_found");
  });

  return fake;
}

/** The job event a POST stands for, so the fake's progress moves as the real one does. */
function stepOf(path: string, body: { phase?: string } | null): Step | null {
  if (path.endsWith("/photos")) return body?.phase === "after" ? "after_photos" : "before_photos";
  for (const step of ["checklist", "consumables", "piece", "outcome"] as const) {
    if (path.endsWith(`/${step}`)) return step;
  }
  return null;
}

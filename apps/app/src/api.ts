// The client app's calls to mm-api (docs/openapi-client.json), made with the
// one client the apps share (packages/web-kit/api.ts). Each call's path, query,
// body and answer are checked against ./api-schema.ts, which `npm run openapi`
// writes from the schemas that serve the routes.
//
// Every call is same-origin, so the session cookie goes with it and the Origin matches.

import { signInAgain } from "@maneman/web-kit/access";
import { nameBrowser } from "./lib/browser-name.ts";
import { dataChanged, forgetKept } from "@maneman/ui/useLoad";
import { createClient, type Answer as Answered } from "@maneman/web-kit/api";
import { puttingBack } from "@maneman/web-kit/putting-back";
import type { components, paths } from "./api-schema.ts";
import { heardFromApi } from "@maneman/web-kit/clock";
import {
  isLogOutOwed,
  phoneEntry,
  rememberOwed,
  rememberSignedIn,
  rememberSignedOut,
  signedOutHere,
} from "./lib/signed-out.ts";
import { pause, TRIES_MS } from "./lib/tries.ts";

type Schemas = components["schemas"];
export type LoginChallenge = Schemas["LoginChallenge"];
export type Me = Schemas["Me"];
/** A hair system made to the client's profile, as Home shows it on its way. */
export type CustomOrder = Schemas["MyCustomOrders"]["orders"][number];
export type HeldBooking = Schemas["MyHeldBookings"]["held"][number];
export type Profile = Schemas["Profile"];
export type Address = Schemas["Address"];
type AddressSave = Schemas["AddressSave"];
type AcceptOwnPatch = NonNullable<paths["/api/me/own-patch/accept"]["post"]["parameters"]["query"]>;
type OwnPatchWording = NonNullable<AcceptOwnPatch["wording"]>;
export type NumberChange = Schemas["NumberChange"];
export type SignedIn = Schemas["SignedIn"];
export type ConsentPurpose = Profile["consents"][number]["purpose"];
/** The screen a consent is switched on, which the consent keeps (docs/decisions/0094-where-a-consent-was-given.md). */
type ConsentScreen = NonNullable<Schemas["ConsentSwitch"]["source"]>;
export type VisitSummary = Schemas["VisitSummary"];
export type Visits = Schemas["Visits"];
export type VisitDetail = Schemas["VisitDetail"];
type PhotoLink = Schemas["PhotoLink"];
export type PhotoSet = Schemas["PhotoSet"];
export type PhotoTimeline = Schemas["PhotoTimeline"];
export type TryOn = Schemas["TryOn"];
export type Angle = PhotoLink["angle"];
export type Entry = Schemas["PaymentEntry"] | Schemas["RefundEntry"];
export type CreditLine = Schemas["CreditLine"];
export type OwedPayment = Schemas["OwedPayment"];
export type OneVisitPrice = Schemas["OneVisitPrice"];
export type EntryDetail = Schemas["PaymentDetail"] | Schemas["RefundDetail"];
export type Availability = Schemas["Availability"];
export type Hold = Schemas["Hold"];
export type Price = Schemas["Price"];
/** A first fit's or a replacement's price in its parts: the hair system and the service visit. */
export type PriceParts = Schemas["PriceParts"];
export type Booking = Schemas["Booking"];
export type MoveTerms = Schemas["MoveTerms"];
export type CancelTerms = Schemas["CancelTerms"];
export type Refer = Schemas["Refer"];
export type BookableType = Me["booking"]["types"][number];
export type OfferedService = Me["booking"]["services"][number];
export type Issue = Schemas["Issue"];
export type ClientAlert = Schemas["ClientAlert"];
export type AddOnAsked = Schemas["AddOnAsked"];
export type ProblemAbout = Schemas["ProblemReport"]["about"];
export type BookingWindow = Hold["window"];

/**
 * The service a booking is for: its kind, and its code within the kind. Without a code, the API books the kind's
 * standard service, and a move books its own visit's (docs/decisions/0085-services-ops-can-edit.md). A consultation and
 * fit in one visit is a first fit asked for as one (docs/decisions/0105-a-consultation-and-fit-in-one-visit.md).
 */
export interface Wanted {
  readonly type: BookableType;
  readonly tier?: string;
  readonly oneVisit?: true;
  /** Add-ons with the visit, by code: their minutes join the starts' room and the time held, their prices the amount. */
  readonly addOns?: readonly string[];
}

/** A service's code, where one is named, and the visit moved, where there is one, as a query or a body takes them. */
const serviceOf = (wanted: Wanted, moving: string | undefined) => ({
  type: wanted.type,
  ...(wanted.tier === undefined ? {} : { tier: wanted.tier }),
  ...(moving === undefined ? {} : { moving }),
});

/** The codes the API refuses with, as its document writes them. */
type ErrorCode = Schemas["ErrorResponse"]["error"]["code"];

/**
 * A failed call carries the API's error code, or "offline" when it never reached
 * the API. `cached` is true for a Home the service worker kept (apps/app/sw/sw.ts).
 */
export type Answer<T> = Answered<T, ErrorCode>;

/** Named as in apps/app/sw/sw.ts. */
const HOME_CACHE = "mm-app-home";
const HOME_PATH = "/api/me";

/** Reads of Home are counted, never timed, as a phone's clock can be put right between two: how many were asked for. */
let asked = 0;
/** The first of them whose answer may still be drawn: none from before it is. */
let oldest = 1;
/** What a read of Home waits for: the phone emptied of the last one, and measurement turned off. */
let first: Promise<unknown> = Promise.resolve();

/**
 * The session on this page, by number, or null with nobody in, and the phone's mark as it stood when they were found in.
 * Home is read for somebody in alone, but for the one read that finds out whether they are; and what one session asked
 * for does nothing to the next.
 */
let session: number | null = null;
let sessions = 0;
let foundBy: string | null = null;
/** Null too where another window has signed them out since, or signed somebody else in. */
export const sessionNow = () => (phoneEntry() === foundBy ? session : null);
/** Whether another window did so; not where this page has left the session itself, and says why. */
export const endedElsewhere = () => session !== null && sessionNow() === null;
/** Whether somebody has been in on this page: what they began may still be going on in it. */
export const hadSomebody = () => sessions > 0;

/** The same, and where it did, the page is made to look who is in (useOtherWindows, App.tsx). */
function foundOver(): boolean {
  if (!endedElsewhere()) return false;
  window.dispatchEvent(new Event("storage"));
  return true;
}

/**
 * Called at a press, it gives back what is asked after each wait of it: is the page still theirs who pressed? Not once
 * another window has signed them out or somebody else in, before the press or since, nor once the page has left.
 */
export function pressedBy(): () => boolean {
  const mine = sessionNow();
  const wasOver = foundOver();
  return () => !wasOver && sessionNow() === mine;
}

function readAfter(work: Promise<unknown>): void {
  first = Promise.all([first, work]).catch(() => undefined);
}

/**
 * Nothing asked for before now is Home any more, drawn or kept: at logout, once the session has ended, and as the API
 * takes what changes it. The copy is the one personal thing the app keeps on the phone, and one still on its way there
 * goes with the cache it was meant for (apps/app/sw/sw.ts). A phone that will not empty it has kept nothing to empty.
 */
export async function forgetHome(): Promise<void> {
  oldest = asked + 1;
  if (!("caches" in window)) return;
  const emptied = caches.delete(HOME_CACHE).catch(() => false);
  readAfter(emptied);
  await emptied;
}

/**
 * Nobody is in: Home is forgotten, with every list the screens kept or still wait for, and none is read until a read
 * finds that somebody is.
 */
export async function leaveHome(): Promise<void> {
  session = null;
  dataChanged();
  await forgetHome();
}

/**
 * Each goes by itself, so none waits on one that has stalled: a call with headers of its own is not shared, and without
 * this one Chromium holds a second read of an address until the first is answered, the service worker's too.
 */
const askForHome = () => client.get(HOME_PATH, { headers: { "Cache-Control": "no-cache" } });

/**
 * Forgotten, and read again for the phone to keep, whether or not a page draws Home after it. Drawn by no one, so it is
 * not counted with the reads that are: come first, it would make the page's own too old to draw.
 */
export async function keepHomeAnew(): Promise<void> {
  await forgetHome();
  await first;
  if (sessionNow() !== null) void askForHome();
}

/** A write that changes Home: once the API has taken it, no Home from before it is drawn, and the phone keeps a new one. */
async function changesHome<A extends { readonly ok: boolean }>(sent: Promise<A>): Promise<A> {
  const answer = await sent;
  if (answer.ok) void keepHomeAnew();
  return answer;
}

/** Turned off, the last Home goes at the press, and none is read again until the API has the choice. */
function measureUsage(measured: boolean) {
  const sent = changesHome(client.patch("/api/me/usage-measurement", { body: { measured } }));
  if (!measured) {
    void forgetHome();
    readAfter(sent);
  }
  return sent;
}

type HomeRead = Answer<Me> & { readonly isOld: boolean };
const NOT_ASKED = { ok: false, status: 0, code: "offline", fields: [], moved: null, requestId: null } as const;

/**
 * Home, and whether the answer is too old to draw: a newer one has come fresh, or Home was forgotten, since it was asked
 * for. With nobody in, nothing is sent.
 */
async function readHome(): Promise<HomeRead> {
  await first;
  const askedIn = sessionNow();
  if (askedIn === null) return { ...NOT_ASKED, isOld: true };
  const answer = await countedHome();
  return { ...answer, isOld: answer.isOld || sessionNow() !== askedIn };
}

/**
 * The read that finds out whether somebody is in, as the app opens; null on a phone that is signed out. `booked`, where
 * the answer did not come: whether the Home the phone kept shows a visit. The phone's mark is looked at again after the
 * last wait, so nothing is drawn by what it was before one.
 */
async function findHome(): Promise<(HomeRead & { readonly booked: boolean }) | null> {
  for (;;) {
    await first;
    const entry = phoneEntry();
    if (signedOutHere()) return null;
    const answer = await countedHome();
    const booked = !answer.ok && answer.status !== 401 && (await stillBooked());
    // Another window signed out, or somebody in, meanwhile: the answer is not theirs who are in now.
    if (phoneEntry() !== entry) continue;
    if (answer.ok) {
      sessions += 1;
      [session, foundBy] = [sessions, entry];
    }
    return { ...answer, booked };
  }
}

async function countedHome(): Promise<HomeRead> {
  asked += 1;
  const mine = asked;
  const answer = await askForHome();
  const isOld = mine < oldest;
  if (answer.ok && !answer.cached && !isOld) oldest = mine;
  return { ...answer, isOld };
}

/**
 * Whether the Home the phone kept, if any, shows a visit, so the error state can say it is still booked. It is this
 * release's own: the service worker drops the cached Home when a new release takes over (apps/app/sw/sw.ts).
 */
async function stillBooked(): Promise<boolean> {
  if (!("caches" in window)) return false;
  try {
    const kept = await caches.match(HOME_PATH, { cacheName: HOME_CACHE });
    if (kept === undefined) return false;
    const home = (await kept.json()) as Me;
    return home.next_visit !== null || home.consultation !== null;
  } catch {
    return false;
  }
}

/**
 * How long a call waits before the screen says there is no connection: a stalled signal must not leave Pay,
 * Continue or Cancel busy until the page is reloaded.
 */
const PATIENCE_MS = { read: 15_000, write: 20_000 } as const;

/** What the API makes while the app waits: the referral card, from two photographs, and the copy of their data. */
const MADE_PATIENCE_MS = 60_000;

const turns = puttingBack();
/** Runs an Undo, ahead of every other write (docs/decisions/0474-one-undo-at-a-time.md). */
export const putBack = turns.anew;

const client = createClient<paths, ErrorCode>({
  turns,
  patience: PATIENCE_MS,
  // Staging's Access sign-in ran out: the page goes back through it, past the service worker's copy.
  onAccessLapsed: signInAgain,
  // A hold is counted on the API's clock. The Home the phone kept is as old as the day it was kept, so it is not asked.
  onFreshAnswer: (response) => {
    if (response.ok) heardFromApi(response.headers.get("Date"));
  },
  // Every screen showing data reads it again once a write lands, so none shows what the write changed.
  onWrite: dataChanged,
  // What one person began never goes as the next: not before the page has heard of them, nor once it has left the one
  // who was in. Signing in and out go always.
  mayWrite: (url) => url.startsWith("/api/auth/") || !(foundOver() || (session === null && hadSomebody())),
  sessionNow,
});
// A session that ends forgets what its screens showed, so the next person on the device sees none of it.
client.onSessionEnded(forgetKept);

/**
 * A 401 from any call means the session has ended: it ran out, or the client logged out on another phone. App forgets
 * the cached Home and shows the login (apps/app/src/App.tsx).
 */
export const onSessionEnded = (listener: () => void) => client.onSessionEnded(listener);

/** How long a sign in waits for a log out on its way: the window that sent it may be asleep, and never let go. */
const LOCK_PATIENCE_MS = PATIENCE_MS.write;

/**
 * The log out and the sign in go one at a time, over every window of the app: a log out's answer clears the cookie,
 * which must not be the next person's by then. Where one is on its way, a log out is left for its next try, and a sign in
 * waits, though not for ever. A browser that has no locks, or gives none, goes without.
 */
async function oneAtATime<T>(work: () => Promise<T>, ifTaken?: T): Promise<T> {
  const begun: Promise<T>[] = [];
  const waited = new AbortController();
  const timer = setTimeout(() => {
    waited.abort();
  }, LOCK_PATIENCE_MS);
  try {
    await navigator.locks.request(
      "mm-app-session",
      ifTaken === undefined ? { signal: waited.signal } : { ifAvailable: true },
      (lock) => {
        const mine = lock === null && ifTaken !== undefined ? Promise.resolve(ifTaken) : work();
        begun.push(mine);
        return mine;
      },
    );
  } catch {
    // Not given: it goes without.
  } finally {
    clearTimeout(timer);
  }
  return begun[0] ?? work();
}

/**
 * Proves the code. Owed before it is sent, as its answer may be lost with the session begun; and once it is right,
 * somebody is in. The phone is emptied then, and not before: a Home kept from here on was asked for by them, and one that
 * another window's person had kept while the code was on its way is not. The session's number stays: by it App sees that a
 * Home of theirs, found just before, is over.
 *
 * A right code takes off the mark it was begun on, and no later one: Log out pressed since stands. That, or an answer that
 * never came once the mark is another, may have left this code's cookie over the next person's, so the log out is owed
 * anew, and ends whichever session stands. An answer that never came on the mark it was begun on writes a fresh one too: a
 * code sent beside it, or a log out heard before its cookie came, was begun on the same, and must not take it for its own.
 */
async function signIn(challengeId: string, code: string) {
  nameBrowser();
  const { proved, isOwedAnew } = await oneAtATime(async () => {
    const wasIn = phoneEntry()?.startsWith("in:") === true;
    if (!isLogOutOwed()) rememberOwed();
    const begunOn = phoneEntry();
    // That person may have come in while this waited for its turn, their Home drawn here: this window looks (App.tsx).
    window.dispatchEvent(new Event("storage"));
    const answer = await client.post("/api/auth/verify", { body: { challenge_id: challengeId, code } });
    const isRight = answer.ok && answer.body.verified;
    if (isRight) await forgetHome();
    // Read after the last wait, in one breath with the write.
    const isSameMark = phoneEntry() === begunOn;
    const isIn = isRight && (isSameMark || !signedOutHere());
    const isLate = !isIn && !isSameMark && (isRight || answer.status === 0);
    if (isIn) rememberSignedIn();
    // Refused, it opened nothing: whoever was in still is, and every window asks.
    const isRefused = answer.ok ? !isRight : answer.status === 410;
    if (wasIn && isSameMark && isRefused) {
      rememberSignedIn();
      window.dispatchEvent(new Event("storage"));
    }
    if (isSameMark && answer.status === 0) rememberOwed();
    if (isLate) {
      rememberOwed();
      window.dispatchEvent(new Event("storage"));
    }
    return { proved: answer, isOwedAnew: isLate };
  });
  // Once the lock is let go.
  if (isOwedAnew) void sendOwedLogOut();
  return proved;
}

let codes: Promise<unknown> = Promise.resolve();
/** Once every code sent from this page has had its answer, and the phone its mark. */
export const codesAnswered = () => codes;

function verify(challengeId: string, code: string) {
  const answer = signIn(challengeId, code);
  codes = Promise.allSettled([codes, answer]);
  return answer;
}

/** Sends the log out this phone owes, if any, until the API has heard it or somebody signs in. */
export async function sendOwedLogOut(): Promise<void> {
  if (!isLogOutOwed()) return;
  const owed = phoneEntry();
  const isDone = async () => {
    if (phoneEntry() !== owed) return true;
    // Ahead of an Undo on its way: waiting, it could go after the lock is let go, on the next person's cookie.
    const answer = await client.post("/api/auth/logout", { keepalive: true, ahead: true });
    if (!answer.ok && answer.status !== 401) return false;
    if (phoneEntry() === owed) rememberSignedOut();
    return true;
  };
  for (const wait of TRIES_MS) {
    if (wait > 0) await pause(wait);
    if (await oneAtATime(isDone, false)) return;
  }
}

export const api = {
  sendCode: (mobile: string, turnstileToken: string) =>
    client.post("/api/auth/otp", { body: { mobile, turnstile_token: turnstileToken } }),
  resendCode: (challengeId: string) => client.post("/api/auth/otp/resend", { body: { challenge_id: challengeId } }),
  smsCode: (challengeId: string) => client.post("/api/auth/otp/sms", { body: { challenge_id: challengeId } }),
  verify,
  me: () => readHome(),
  findHome,
  customOrders: () => client.get("/api/me/custom-orders"),
  heldBookings: () => client.get("/api/me/held-bookings"),
  profile: () => client.get("/api/profile"),
  saveAddress: (address: AddressSave) => changesHome(client.patch("/api/profile/address", { body: address })),
  /** One session token for every keystroke of a search, so Google bills the session and not the letters. */
  addressSuggestions: (query: string, session: string, pincode: string) =>
    client.post("/api/address/suggestions", {
      body: { q: query, session, ...(/^\d{6}$/.test(pincode) ? { pincode } : {}) },
      looks: true,
    }),
  switchConsent: (purpose: ConsentPurpose, granted: boolean, source: ConsentScreen) =>
    client.patch("/api/consents/{purpose}", { path: { purpose }, body: { granted, source } }),
  measureUsage,
  startNumberChange: (newMobile: string) => client.post("/api/number-change", { body: { new_mobile: newMobile } }),
  verifyNumberChange: (requestId: string, number: "old" | "new", code: string) =>
    client.post("/api/number-change/verify", { body: { request_id: requestId, number, code } }),
  withdrawNumberChange: (requestId: string) =>
    client.delete("/api/number-change", { query: { request_id: requestId } }),
  restoreNumberChange: (requestId: string) =>
    client.post("/api/number-change/restore", { body: { request_id: requestId } }),
  sessions: () => client.get("/api/sessions"),
  signOutSession: (id: string) => client.delete("/api/sessions/{id}", { path: { id } }),
  signOutOthers: () => client.delete("/api/sessions/others"),
  requestDeletion: () => client.post("/api/deletion-request"),
  answerHairQuestions: (body: Schemas["HairAnswers"]) => changesHome(client.post("/api/me/hair-questions", { body })),
  /** Everything held about the client, as a page the browser saves and they can read. */
  myData: () => client.request<Blob>("GET", "/api/me/export.html", { file: true, patience: MADE_PATIENCE_MS }),
  raiseGrievance: (text: string) => client.post("/api/grievances", { body: { text } }),
  refer: () => client.get("/api/refer"),
  revokeCard: () => client.delete("/api/refer/card"),
  visits: () => client.get("/api/visits"),
  visit: (id: string) => client.get("/api/visits/{id}", { path: { id } }),
  /** The move to another day ops asked of the client, accepted: the visit moves there (ADR 0115). */
  acceptProposedMove: (id: string) =>
    changesHome(client.post("/api/visits/{id}/proposed-move/accept", { path: { id } })),
  photos: () => client.get("/api/photos"),
  payments: () => client.get("/api/payments"),
  entry: (id: string) => client.get("/api/payments/{id}", { path: { id } }),
  /** `from`: the strip's first day, which the API keeps within the days a visit may be booked on. */
  availability: (wanted: Wanted, moving?: string, from?: string) =>
    client.get("/api/availability", {
      query: {
        ...serviceOf(wanted, moving),
        ...(from === undefined ? {} : { from }),
        ...(wanted.oneVisit === true ? { one_visit: "true" as const } : {}),
        ...(wanted.addOns === undefined || wanted.addOns.length === 0 ? {} : { add_ons: wanted.addOns.join(",") }),
      },
    }),
  /** The start the client chose, on `date` (docs/decisions/0210-booking-by-start-time.md). */
  hold: (wanted: Wanted, date: string, startsAt: string, moving?: string) =>
    client.post("/api/holds", {
      body: {
        ...serviceOf(wanted, moving),
        date,
        starts_at: startsAt,
        ...(wanted.oneVisit === true ? { one_visit: true } : {}),
        ...(wanted.addOns === undefined || wanted.addOns.length === 0 ? {} : { add_ons: [...wanted.addOns] }),
      },
    }),
  holdById: (id: string) => client.get("/api/holds/{id}", { path: { id } }),
  releaseHold: (id: string) => client.delete("/api/holds/{id}", { path: { id } }),
  /** A discount code off the hold's price, before Checkout has its order; the hold, priced again. */
  enterCode: (holdId: string, code: string) =>
    client.post("/api/holds/{id}/discount-code", { path: { id: holdId }, body: { code } }),
  removeCode: (holdId: string) => client.delete("/api/holds/{id}/discount-code", { path: { id: holdId } }),
  /**
   * Booking agrees to no photograph consent; an earlier build sent those whose lines it showed (ADR 0080). It agrees to
   * the terms, which the pay step asks the client to tick before it books.
   */
  book: (holdId: string) =>
    client.post("/api/bookings", {
      body: { hold_id: holdId, terms: true },
    }),
  moveTerms: (visitId: string) => client.get("/api/appointments/{id}/reschedule", { path: { id: visitId } }),
  startMove: (visitId: string, holdId: string) =>
    client.post("/api/appointments/{id}/reschedule", { path: { id: visitId }, body: { hold_id: holdId } }),
  cancelTerms: (visitId: string) =>
    client.post("/api/appointments/{id}/cancel", { path: { id: visitId }, body: { confirm: false } }),
  /** `date`: the visit's day as the client was shown it; one moved off it since is not cancelled. */
  cancel: (visitId: string, notice: CancelTerms["notice"], date: string) =>
    changesHome(
      client.post("/api/appointments/{id}/cancel", { path: { id: visitId }, body: { confirm: true, notice, date } }),
    ),
  /** The client's note on a visit to come, for the technician's card; the latest replaces any before it. */
  note: (visitId: string, note: string) =>
    changesHome(client.post("/api/appointments/{id}/note", { path: { id: visitId }, body: { note } })),
  /** The client's dispute of the no-show's charge on a visit, once a charge (ADR 0096). */
  dispute: (visitId: string, reason: string) =>
    client.post("/api/visits/{id}/dispute", { path: { id: visitId }, body: { reason } }),
  /** Something wrong, told to Care: answered with the report's reference (docs/decisions/0259-the-issue-log.md). */
  reportProblem: (body: { about: ProblemAbout; visit_id: string | null; text: string }, key: string) =>
    client.post("/api/me/problems", { body, headers: { "Idempotency-Key": key } }),
  /** The client's ask for a hair system made to their size, which ops order (ADR 0253, decision 6). */
  askToOrder: (type: "first_fit" | "replacement", tier: string) =>
    client.post("/api/me/made-to-order", { body: { type, tier } }),
  /** The client's stars for a visit done, once (ADR 0260). */
  rateVisit: (visitId: string, stars: number) =>
    client.post("/api/visits/{id}/rating", { path: { id: visitId }, body: { stars } }),
  /** The client's sign-off of a fit the technician asked them to check: signed, or what isn't right (ADR 0256). */
  signOff: (visitId: string, answer: Schemas["SignOffAnswer"]) =>
    changesHome(client.post("/api/visits/{id}/sign-off", { path: { id: visitId }, body: answer })),
  /**
   * The line on a patch we did not supply, accepted once (docs/decisions/0406-service-your-own-patch.md), with the price
   * shown beside it where the demo was changed into the service.
   */
  acceptOwnPatch: (wording: OwnPatchWording, price: number | null) =>
    changesHome(client.post("/api/me/own-patch/accept", { query: { wording, ...(price !== null && { price }) } })),
  /**
   * An add-on the technician added at the visit under way, agreed to at the price shown: its payment link goes on
   * WhatsApp, and none where it is free (docs/decisions/0431-add-ons.md).
   */
  agreeToAddOn: (appointment: string, code: string, price: number) =>
    changesHome(
      client.post("/api/me/add-ons/{appointment}/{code}/agree", { path: { appointment, code }, query: { price } }),
    ),
  /**
   * The hair system the technician sent, approved and paid for before the fit starts: Checkout's order, or nothing to
   * pay (docs/decisions/0358-the-fit-is-paid-before-it-starts.md).
   */
  payForFit: (visitId: string) => client.post("/api/visits/{id}/fit-approval/pay", { path: { id: visitId } }),
  /** Not the hair system the client wants: back to the technician to choose again together. */
  fitNotThisOne: (visitId: string) =>
    changesHome(client.post("/api/visits/{id}/fit-approval/not-this-one", { path: { id: visitId } })),
  /** The client's own discount code on the hair system they are approving, before they pay. */
  enterFitCode: (visitId: string, code: string) =>
    changesHome(client.post("/api/visits/{id}/fit-approval/discount-code", { path: { id: visitId }, body: { code } })),
  removeFitCode: (visitId: string) =>
    changesHome(client.delete("/api/visits/{id}/fit-approval/discount-code", { path: { id: visitId } })),
  /** The four hair systems on sale from tomorrow, priced for the client's city, to compare. */
  packages: () => client.get("/api/packages"),
  /** The alerts under the bell, the last 30 days', newest first; opening them marks them read. */
  alerts: () => client.get("/api/me/alerts"),
  readAlerts: () => changesHome(client.post("/api/me/alerts/read")),
  /** A look WhatsApp refused, shown once: the app opened Photos for it. */
  lookShown: (id: string) => client.post("/api/photos/try-on/{id}/shown", { path: { id } }),
  /** This phone's push subscription, which the API pushes to when an alert is written. */
  pushSubscribe: (endpoint: string) => client.post("/api/me/push-subscriptions", { body: { endpoint } }),
  /** The client's issue log: their reports, grievances and missed-visit disputes, newest first. */
  problems: () => client.get("/api/me/problems"),
  updateProblem: (reference: string, text: string) =>
    client.post("/api/me/problems/{reference}/updates", { path: { reference }, body: { text } }),
  reopenProblem: (reference: string, text: string) =>
    client.post("/api/me/problems/{reference}/reopen", { path: { reference }, body: { text } }),
  problemSorted: (reference: string) => client.post("/api/me/problems/{reference}/sorted", { path: { reference } }),
  /** A photograph for a report, as a JPEG. */
  problemPhoto: (reference: string, photo: Blob) =>
    client.request<{ n: number }>("POST", `/api/me/problems/${encodeURIComponent(reference)}/photos`, {
      body: photo,
      headers: { "Content-Type": "image/jpeg" },
    }),
};

/** A visit's tax invoice, as a PDF. */
export const documentUrl = (id: string) => `/api/documents/${id}`;
export const receiptUrl = (paymentId: string) => `/api/payments/${paymentId}/receipt`;

/** Asks the API to make the client's own referral card from their first fit's photographs, which takes a moment. */
export const makeCard = () => client.post("/api/refer/card", { patience: MADE_PATIENCE_MS });

/** The client's card as stored: each client's, and each version of it, has a link of its own, and the phone keeps none. */
export const cardUrl = (code: string, version: number) =>
  `/api/refer/card?code=${encodeURIComponent(code)}&v=${String(version)}`;

/** The same card as a file, for the share sheet to send. */
export const storedCard = (code: string, version: number) =>
  client.request<Blob>("GET", cardUrl(code, version), { file: true });

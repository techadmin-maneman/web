// The site's side of the mm-api contract. The types are generated from
// docs/openapi.json (npm run openapi); none is written by hand. Every call is
// same-origin: mm-api serves /api/* on the site's own host.

import type { components, paths } from "./api-schema.ts";

type Schemas = components["schemas"];
type Body<P extends keyof paths> = paths[P]["post"] extends {
  requestBody?: { content: { "application/json": infer B } };
}
  ? B
  : never;
export type Attribution = Schemas["Attribution"];
type ErrorCode = Schemas["ErrorResponse"]["error"]["code"];
type UploadUrlRequest = Schemas["UploadUrlRequest"];
type UploadUrlResponse = Schemas["UploadUrlResponse"];
export type GenerateRequest = Schemas["GenerateRequest"];
export type JobStatus = Schemas["JobStatus"];
type ClaimRequest = Schemas["ClaimRequest"];
type ClaimResponse = Schemas["ClaimResponse"];
type TryOnAvailability = Schemas["TryOnAvailability"];
type Look = Schemas["Look"];
export type Invite = Schemas["Invite"];
export type PincodeAnswer = Schemas["PincodeAnswer"];
export type BuildingSuggestions = Schemas["AddressSuggestions"];
export type OpenWindows = Schemas["OpenWindows"];
export type ReferralReward = Schemas["ReferralReward"];
export type ReferralConsultation = Schemas["ReferralConsultation"];
export type ReferralWaitlist = Schemas["ReferralWaitlist"];
export type Consultation = Schemas["Consultation"];
/** A number we know that a booking booked nothing for, and why. */
export type NotBooked = Schemas["NotBooked"];
type Waitlist = Schemas["Waitlist"];
export type TypedAddress = Schemas["TypedAddress"];
type NumberCodeRequest = Schemas["NumberCodeRequest"];
export type NumberCode = Schemas["NumberCode"];
export type NumberCodeVerify = Schemas["NumberCodeVerify"];
type NumberSignIn = Schemas["NumberSignIn"];
export type StoppedMessages = Schemas["StoppedMessages"];
type BookedHairAnswers = Schemas["BookedHairAnswers"];
type PublicConsultationRequest = Body<"/api/consultation">;
type PublicWaitlistRequest = Body<"/api/waitlist">;
type LeadRequest = Body<"/api/lead">;
type LeadLeft = Schemas["LeadLeft"];
type LeadPincodeRequest = Schemas["LeadPincodeRequest"];
type LeadServedRequest = Body<"/api/lead/served">;
type LeadServed = Schemas["LeadServed"];
type ConsultationRequest = Body<"/api/r/{code}/consultation">;
type WaitlistRequest = Body<"/api/r/{code}/waitlist">;

/**
 * How long a poll waits for its answer. A request stuck on the way is dropped,
 * and the next poll goes out, rather than holding up everything after it.
 */
const POLL_TIMEOUT_MS = 10_000;

/**
 * Why a call came to nothing: the API's own code; `network`, for no answer in time or no connection; or `other`, for
 * an answer from something in front of the API, a Cloudflare error page or a firewall, which a visitor cannot fix.
 */
export type Code = ErrorCode | "network" | "other";

/** An answer from the API: the body, or the error code and the fields it names. */
export type Answer<T> =
  | { readonly ok: true; readonly body: T }
  | { readonly ok: false; readonly code: Code; readonly fields: readonly string[] };

/**
 * How long a write, or the booking form's times, waits before it counts as no connection; pressing again sends a write
 * again, under its key, and asks for the times again.
 */
const POST_TIMEOUT_MS = 20_000;

/** How long a photograph's upload waits: up to 5 MB on a phone's signal. */
const UPLOAD_TIMEOUT_MS = 90_000;

/** A signal that gives up after `ms`, on the page's own timers, so a call left unanswered is let go. */
function within(ms: number): AbortSignal {
  const giveUp = new AbortController();
  setTimeout(() => {
    giveUp.abort();
  }, ms);
  return giveUp.signal;
}

async function call<T>(path: string, init?: RequestInit): Promise<Answer<T>> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    return { ok: false, code: "network", fields: [] };
  }
  const body: unknown = await response.json().catch(() => null);
  // Only 204 has no body. Any other answer that is not JSON came from something other than mm-api.
  if (response.ok && (body !== null || response.status === 204)) return { ok: true, body: body as T };
  const refusal = body as Partial<Schemas["ErrorResponse"]> | null;
  const code = refusal?.error?.code ?? (response.status >= 500 || response.status === 403 ? "other" : "network");
  const fields = refusal?.error?.fields ?? [];
  return { ok: false, code, fields };
}

function post<T>(path: string, body: unknown, idempotencyKey?: string): Promise<Answer<T>> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (idempotencyKey !== undefined) headers["Idempotency-Key"] = idempotencyKey;
  return call<T>(path, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: within(POST_TIMEOUT_MS),
  });
}

// The WhatsApp code that proves the number typed, before a booking on the site or
// /try's gate acts on it.

export function askForNumberCode(request: NumberCodeRequest): Promise<Answer<NumberCode>> {
  return post<NumberCode>("/api/number-code", request);
}

/**
 * Checks a code. `left` is the number whose holder the page has kept as a lead: the lead is marked as proved, and the
 * answer carries the key they are measured under where they may be.
 */
export function verifyNumberCode(
  codeId: string,
  code: string,
  left?: { readonly mobile: string; readonly measured: boolean },
): Promise<Answer<NumberCodeVerify>> {
  const whose = left === undefined ? {} : { mobile: left.mobile, ...(left.measured ? {} : { measured: false }) };
  return post<NumberCodeVerify>("/api/number-code/verify", { code_id: codeId, code, ...whose });
}

/** A sign-in to the client app for a number proved here that a booking holds, which the app finishes. */
export function signInWithProof(codeId: string, mobile: string): Promise<Answer<NumberSignIn>> {
  return post<NumberSignIn>("/api/number-code/sign-in", { code_id: codeId, mobile });
}

// The try-on, in order: whether it runs and whether this browser has had its
// look, a link to upload one photo, the upload, the gate, the render and its
// progress. The look itself goes to WhatsApp only, so no call here fetches it
// (docs/decisions/0104-the-try-ons-look-on-whatsapp-only.md).

/** Whether the try-on runs: not while WhatsApp cannot send its look. */
export function fetchAvailability(): Promise<Answer<TryOnAvailability>> {
  return call<TryOnAvailability>("/api/tryon/availability");
}

/** The look this browser has had, or null for none yet: never the image. */
export function fetchLook(): Promise<Answer<Look | null>> {
  return call<Look | null>("/api/tryon/look");
}

export function requestUploadUrl(request: UploadUrlRequest): Promise<Answer<UploadUrlResponse>> {
  return post<UploadUrlResponse>("/api/tryon/upload-url", request);
}

/** `uploadUrl` is the path the API gave; the photo is always a JPEG, from photo.ts. */
export function uploadPhoto(uploadUrl: string, photo: Blob): Promise<Answer<null>> {
  return call<null>(uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": "image/jpeg" },
    body: photo,
    signal: within(UPLOAD_TIMEOUT_MS),
  });
}

/** The photograph's small copy, which a client keeps as their before photo (ADR 0084), on the photo's own link. */
export function uploadCopy(uploadUrl: string, copy: Blob): Promise<Answer<null>> {
  const [path = "", query = ""] = uploadUrl.split("?");
  return call<null>(`${path}/copy?${query}`, {
    method: "PUT",
    headers: { "Content-Type": "image/jpeg" },
    body: copy,
    signal: within(UPLOAD_TIMEOUT_MS),
  });
}

/** The gate: where the look goes on WhatsApp, given before the look is made. */
export function claimLook(claim: ClaimRequest, idempotencyKey: string): Promise<Answer<ClaimResponse>> {
  return post<ClaimResponse>("/api/tryon/claim", claim, idempotencyKey);
}

/** The job to follow is the one this returns, which may differ from the one sent. */
export function generateLook(request: GenerateRequest): Promise<Answer<JobStatus>> {
  return post<JobStatus>("/api/tryon/generate", request);
}

export function jobStatus(jobId: string): Promise<Answer<JobStatus>> {
  return call<JobStatus>(`/api/tryon/status/${jobId}`, { signal: within(POLL_TIMEOUT_MS) });
}

// The referral landing at /r/:code. The invite usually arrives in the page the
// mm-site Worker serves; it is fetched only where the Worker did not write it
// (local dev). An unknown code still books or waits, without the invite.

export function fetchInvite(code: string): Promise<Answer<Invite>> {
  return call<Invite>(`/api/r/${code}`);
}

/** What a referral earns, where the mm-site Worker did not write it into the page (local dev). */
export function fetchReferralReward(): Promise<Answer<ReferralReward>> {
  return call<ReferralReward>("/api/referral-reward");
}

/** The buildings matching what was typed into /book's address search, in one billed session, near its pincode. */
export function suggestBuildings(q: string, session: string, pincode: string): Promise<Answer<BuildingSuggestions>> {
  const near = /^\d{6}$/.test(pincode) ? { pincode } : {};
  return post<BuildingSuggestions>("/api/buildings/suggestions", { q, session, ...near });
}

export function checkPincode(pincode: string): Promise<Answer<PincodeAnswer>> {
  return call<PincodeAnswer>(`/api/pincodes/${pincode}`);
}

/** A served neighbourhood and its pincode, which /book's pincode box matches a typed name to (ADR 0347). */
export interface ServedPlace {
  readonly name: string;
  readonly pincode: string;
}

/** Every served neighbourhood, each with its pincode; a name under two pincodes is there twice. */
export function servedPlaces(): Promise<Answer<{ readonly places: readonly ServedPlace[] }>> {
  return call<{ readonly places: readonly ServedPlace[] }>("/api/served-cities");
}

/**
 * The form's days and windows, open or full. `fresh` passes over the minute the browser may keep the last answer,
 * `hold` asks whether its payment link still waits to be paid (null asks of none), and `addOns` asks for the days of
 * a service of their own patch with those add-ons, by code.
 */
export function fetchOpenWindows(
  pincode: string,
  plan: OpenWindows["plan"],
  {
    fresh,
    hold,
    addOns,
  }: { readonly fresh: boolean; readonly hold: string | null; readonly addOns: readonly string[] },
): Promise<Answer<OpenWindows>> {
  const query = new URLSearchParams({
    pincode,
    plan,
    ...(hold === null ? {} : { hold }),
    ...(addOns.length === 0 ? {} : { add_ons: addOns.join(",") }),
  });
  return call<OpenWindows>(`/api/availability/public?${query.toString()}`, {
    signal: within(POST_TIMEOUT_MS),
    ...(fresh ? { cache: "no-cache" } : {}),
  });
}

export function bookConsultation(
  code: string,
  request: ConsultationRequest,
  idempotencyKey: string,
): Promise<Answer<ReferralConsultation | NotBooked>> {
  return post<ReferralConsultation | NotBooked>(`/api/r/${code}/consultation`, request, idempotencyKey);
}

export function joinWaitlist(
  code: string,
  request: WaitlistRequest,
  idempotencyKey: string,
): Promise<Answer<ReferralWaitlist>> {
  return post<ReferralWaitlist>(`/api/r/${code}/waitlist`, request, idempotencyKey);
}

// The same two answers from the site's own page, which carries an invite only
// when this browser remembers one (docs/decisions/0051-booking-from-the-site.md,
// 0089-an-invite-is-not-lost.md).

export function bookPublicConsultation(
  request: PublicConsultationRequest,
  idempotencyKey: string,
): Promise<Answer<Consultation | NotBooked>> {
  return post<Consultation | NotBooked>("/api/consultation", request, idempotencyKey);
}

/** /book's first step: the name and number, kept as a lead before the visit is chosen. */
export function leaveLead(request: LeadRequest, idempotencyKey: string): Promise<Answer<LeadLeft>> {
  return post<LeadLeft>("/api/lead", request, idempotencyKey);
}

/**
 * A pincode given at /book's first step, kept with the lead so we know where someone stopped (ADR 0391). The page waits
 * for no answer, and says nothing where it is lost.
 */
export function keepLeadPincode(request: LeadPincodeRequest): void {
  void post<null>("/api/lead/pincode", request);
}

/** /book's Book, for a proved number in a pincode we serve: the lead's Lead (ADR 0363). */
export function leadServed(request: LeadServedRequest, idempotencyKey: string): Promise<Answer<LeadServed>> {
  return post<LeadServed>("/api/lead/served", request, idempotencyKey);
}

export function joinPublicWaitlist(request: PublicWaitlistRequest, idempotencyKey: string): Promise<Answer<Waitlist>> {
  return post<Waitlist>("/api/waitlist", request, idempotencyKey);
}

/** Whether the key a browser kept may still measure its visitor in PostHog: ok while it may; given up after `ms`. */
export function checkUsageKey(key: string, ms: number): Promise<Answer<null>> {
  return call<null>("/api/usage/key", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key }),
    signal: within(ms),
  });
}

/** The questions before a visit, answered on the booked page with the token its booking's answer carried. */
export function answerHairQuestions(answers: BookedHairAnswers): Promise<Answer<null>> {
  return post<null>("/api/hair-questions", answers);
}

/** The /stop page: withdraws the consent its link names. */
export function stopMessages(token: string): Promise<Answer<StoppedMessages>> {
  return post<StoppedMessages>("/api/stop", { token });
}

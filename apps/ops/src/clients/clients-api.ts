// A client's page's calls to mm-api: the list of clients, their name and their other record, booking, cancelling and
// closing a visit, credits, an address given on the phone, an invite, the photographs, pieces, hair profile and custom
// orders, a visit's discount code, a refund, and erasing the client. Each is the console's client's (../api.ts), one
// function a route, so a call is found, and changed, in one place.

import { urlOf, type Sent, type Success } from "@maneman/web-kit/api";
import {
  client,
  type Answer,
  type ClientListQuery,
  type VisitToBook,
  type CancelTerms,
  type HandClose,
  type CreditAdjustment,
  type AddressGiven,
  type AvailabilityQuery,
  type HairCorrection,
  type InviteAttachment,
  type VisitType,
} from "../api.ts";
import type { components, paths } from "../api-schema.ts";

export type ClientAttribution = Success<paths["/api/clients/{id}/attribution"]["get"]>;
export type TagTakenOff = Success<paths["/api/clients/{id}/link-tag/take-off"]["post"]>["undo"];
export type TagLink = Success<paths["/api/clients/{id}/link-tag/links"]["get"]>["links"][number];
export type ClientUsage = Success<paths["/api/clients/{id}/usage"]["get"]>;
export type HeardFromAnswer = Sent<paths["/api/clients/{id}/heard-from"]["post"]>;
export type LeadLost = Sent<paths["/api/clients/{id}/lost"]["post"]>;
export type CallLead = Sent<paths["/api/leads/call"]["post"]>;
export type ClientCall = Sent<paths["/api/clients/{id}/calls"]["post"]>;
export type RecordToMerge = components["schemas"]["RecordToMerge"];

export const clientsApi = {
  rename: (id: string, name: string) => client.post("/api/clients/{id}/name", { path: { id }, body: { name } }),
  /** A client's two records, and the client once merged, whichever is kept. */
  recordsToMerge: (id: string, other: string) => client.get("/api/clients/{id}/merge/{other}", { path: { id, other } }),
  /** Merges `other` into the record kept, for good, once staff said they spoke to the client. */
  merge: (kept: string, other: string) =>
    client.post("/api/clients/{id}/merge", { path: { id: kept }, body: { other, spoke_to_client: true } }),
  /** Takes a second number off a client; the answer is those left. */
  removeSecondNumber: (id: string, mobile: string) =>
    client.post("/api/clients/{id}/second-number/release", { path: { id }, body: { mobile } }),
  timeline: (id: string) => client.get("/api/clients/{id}/timeline", { path: { id } }),
  /** What was said on a call of the assistant's with them. */
  callTranscript: (id: string, call_id: string) =>
    client.get("/api/clients/{id}/calls/{call_id}/transcript", { path: { id, call_id } }),
  attribution: (id: string) => client.get("/api/clients/{id}/attribution", { path: { id } }),
  usage: (id: string) => client.get("/api/clients/{id}/usage", { path: { id } }),
  setHeardFrom: (id: string, body: HeardFromAnswer) =>
    client.post("/api/clients/{id}/heard-from", { path: { id }, body }),
  tagLinks: (id: string) => client.get("/api/clients/{id}/link-tag/links", { path: { id } }),
  tagToLink: (id: string, linkId: string) =>
    client.post("/api/clients/{id}/link-tag", { path: { id }, body: { link_id: linkId } }),
  untag: (id: string) => client.post("/api/clients/{id}/link-tag/take-off", { path: { id } }),
  putTagBack: (id: string, undo: TagTakenOff) =>
    client.post("/api/clients/{id}/link-tag", { path: { id }, body: undo }),
  setLost: (id: string, body: LeadLost) => client.post("/api/clients/{id}/lost", { path: { id }, body }),
  /** The cities a person may be said to be in: where we come, then every other in India. */
  citiesToFind: () => client.get("/api/cities/to-find"),
  /** The city they are in, one of those or elsewhere; null to go by their visits and pincodes. */
  setCity: (id: string, city: string | null) => client.post("/api/clients/{id}/city", { path: { id }, body: { city } }),
  /** The year they were born; null to take it off. */
  setBirthYear: (id: string, birth_year: number | null) =>
    client.post("/api/clients/{id}/birth-year", { path: { id }, body: { birth_year } }),
  setServiceEvery: (id: string, days: number | null) =>
    client.post("/api/clients/{id}/service-every", { path: { id }, body: { days } }),
  takeOffWrongNumber: (id: string, notedAt: string) =>
    client.post("/api/clients/{id}/number-wrong/take-off", { path: { id }, body: { noted_at: notedAt } }),
  stopSharing: (id: string) => client.post("/api/clients/{id}/stop-sharing", { path: { id } }),
  leadFromCall: (body: CallLead) => client.post("/api/leads/call", { body }),
  customOrders: (id: string) => client.get("/api/clients/{id}/custom-orders", { path: { id } }),
  raiseCustomOrder: (id: string, body: Sent<paths["/api/clients/{id}/custom-orders"]["post"]>) =>
    client.post("/api/clients/{id}/custom-orders", { path: { id }, body }),
  refundPayment: (id: string, body: Sent<paths["/api/payments/{id}/refund"]["post"]>) =>
    client.post("/api/payments/{id}/refund", { path: { id }, body }),
  setLostReason: (id: string, body: Sent<paths["/api/visits/{id}/lost-reason"]["post"]>) =>
    client.post("/api/visits/{id}/lost-reason", { path: { id }, body }),
  stockMatch: (id: string) => client.get("/api/clients/{id}/stock-match", { path: { id } }),
  /** The client's bookings held on their link, and a visit of the kind still to come; every kind with none given. */
  heldBookings: (id: string, kind?: VisitType, oneVisit = false) =>
    client.get("/api/clients/{id}/held-bookings", {
      path: { id },
      query: kind === undefined ? {} : { kind, one_visit: oneVisit ? "true" : "false" },
    }),
  sendHeldLink: (holdId: string) => client.post("/api/holds/{id}/send-link", { path: { id: holdId } }),
  letHeldBookingGo: (holdId: string) => client.post("/api/holds/{id}/let-go", { path: { id: holdId } }),
  sendCustomOrderLink: (id: string) => client.post("/api/custom-orders/{id}/send-link", { path: { id } }),
  /** An advance link for the share in Settings of their recommended hair system's fit price, worked out there. */
  sendAdvanceLink: (id: string) => client.post("/api/clients/{id}/advance-link", { path: { id } }),
  /** Once one sent is seen on the record, the next is a new one, though the answer to the last was lost. */
  letAdvanceLinkGo: (id: string) => {
    client.letGo(urlOf("/api/clients/{id}/advance-link", { id }, undefined));
  },
  cancelCustomOrder: (id: string) => client.post("/api/custom-orders/{id}/cancel", { path: { id } }),
  refundCustomOrder: (id: string, reason: Sent<paths["/api/custom-orders/{id}/refund"]["post"]>["reason"]) =>
    client.post("/api/custom-orders/{id}/refund", { path: { id }, body: { reason } }),
  recordCustomOrderPayment: (id: string, body: Sent<paths["/api/custom-orders/{id}/payment"]["post"]>) =>
    client.post("/api/custom-orders/{id}/payment", { path: { id }, body }),
  refundCustomOrderByHand: (id: string, body: Sent<paths["/api/custom-orders/{id}/refund-by-hand"]["post"]>) =>
    client.post("/api/custom-orders/{id}/refund-by-hand", { path: { id }, body }),
  /** Every client in the caller's cities, narrowed by where they stand and city, a page at a time. */
  clientList: (query: ClientListQuery) => client.get("/api/clients", { query }),
  /** A client's 14 days of windows for a kind of visit, who is free in each, and how it would be paid. */
  visitAvailability: (query: AvailabilityQuery) => client.get("/api/visits/availability", { query }),
  /** A visit booked for a client: at once when nothing is paid at booking, else a payment link goes to them. */
  bookVisit: (visit: VisitToBook) => client.post("/api/visits", { body: visit }),
  /** What a cancel would give back, free to the client and on their own late terms. Changes nothing. */
  cancelTerms: (visitId: string) =>
    client.post("/api/visits/{id}/cancel", { path: { id: visitId }, body: { confirm: false } }),
  /** The cancel, on the notice ops were shown: free to the client unless `onClientTerms`. */
  cancelVisit: (visitId: string, notice: CancelTerms["notice"], onClientTerms: boolean, reason: string) =>
    client.post("/api/visits/{id}/cancel", {
      path: { id: visitId },
      body: { confirm: true, notice, ...(onClientTerms ? { on_client_terms: true } : {}), reason },
    }),
  /** What closing the visit by hand must say: what was fitted, where the technician's phone never sent it. */
  closeAsks: (visitId: string) => client.get("/api/visits/{id}/close-asks", { path: { id: visitId } }),
  /** A visit whose technician's phone was lost before it sent the work, closed as ops say it went. */
  closeVisit: (visitId: string, close: HandClose) =>
    client.post("/api/visits/{id}/close", { path: { id: visitId }, body: close }),
  /** Visits added or taken away by hand, with the reason; the answer is the balance after it. */
  adjustCredits: (id: string, adjustment: CreditAdjustment) =>
    client.post("/api/clients/{id}/credits", { path: { id }, body: adjustment }),
  /**
   * Buildings matching what ops have typed of the address a client is giving them, in one billed session, kept near
   * the pincode's city where the form has one.
   */
  addressSuggestions: (id: string, q: string, session: string, pincode: string) =>
    client.post("/api/clients/{id}/address/suggestions", {
      path: { id },
      body: /^\d{6}$/.test(pincode) ? { q, session, pincode } : { q, session },
      looks: true,
    }),
  /** The address a client gave on the phone, saved as theirs, marked as given to ops (ADR 0092). */
  saveGivenAddress: (id: string, address: AddressGiven) =>
    client.post("/api/clients/{id}/address", { path: { id }, body: address }),
  /** An invite attached by hand, with why; the answer is the invite as the client's page shows it (ADR 0089). */
  attachInvite: (id: string, attachment: InviteAttachment) =>
    client.post("/api/clients/{id}/referral", { path: { id }, body: attachment }),
  /** Which photographs exist, by visit. No image comes with it, and nothing is audited. */
  clientPhotos: (id: string) => client.get("/api/clients/{id}/photos", { path: { id } }),
  /** Opening them: one audit entry, written before any image is served, and who opened them before (ADR 0031). */
  openPhotos: (id: string) => client.post("/api/clients/{id}/photos/view", { path: { id }, looks: true }),
  /** One photograph's bytes, within the opening already logged. */
  clientPhoto: (id: string, photoId: string) =>
    client.request<Blob>("GET", `/api/clients/${encodeURIComponent(id)}/photos/${encodeURIComponent(photoId)}`, {
      file: true,
    }),
  tryOnImage: (id: string, tryOnId: string, image: "photo" | "look") =>
    client.request<Blob>(
      "GET",
      `/api/clients/${encodeURIComponent(id)}/try-ons/${encodeURIComponent(tryOnId)}/${image}`,
      {
        file: true,
      },
    ),
  clientConsents: (id: string) => client.get("/api/clients/{id}/consents", { path: { id } }),
  /** The client's pieces. */
  clientPieces: (id: string) => client.get("/api/clients/{id}/pieces", { path: { id } }),
  /** Marks one of the client's hair systems failed on a day, for a reason on the job sheet's list. */
  markPieceFailed: (id: string, code: string, failure: { failure_reason: string; failed_on: string }) =>
    client.post("/api/clients/{id}/pieces/{code}/failure", { path: { id, code }, body: failure }),
  /** Takes one of the client's hair systems' failure back. */
  undoPieceFailure: (id: string, code: string) =>
    client.delete("/api/clients/{id}/pieces/{code}/failure", { path: { id, code } }),
  /** Puts the client on a package; their next service visit and replacement follow it. */
  setPackage: (id: string, code: string) =>
    client.post("/api/clients/{id}/package", { path: { id }, body: { package: code } }),
  /** The client's hair profile as it stands, and every version of it. */
  clientHairProfile: (id: string) => client.get("/api/clients/{id}/hair-profile", { path: { id } }),
  /** A correction: the whole profile as it now stands, a new version under the caller's name, audited. */
  correctHairProfile: (id: string, correction: HairCorrection) =>
    client.post("/api/clients/{id}/hair-profile", { path: { id }, body: correction }),
  /** Staff's notes on the client still on, newest first. */
  staffNotes: (id: string) => client.get("/api/clients/{id}/notes", { path: { id } }),
  /** A note, new or in the place of `replaces`, refused as superseded once that note is no longer on. */
  writeStaffNote: (id: string, body: string, replaces: string | null) =>
    client.post("/api/clients/{id}/notes", { path: { id }, body: { body, replaces } }),
  takeOffStaffNote: (id: string, note: string) =>
    client.post("/api/clients/{id}/notes/{note_id}/take-off", { path: { id, note_id: note } }),
  restoreStaffNote: (id: string, note: string) =>
    client.post("/api/clients/{id}/notes/{note_id}/restore", { path: { id, note_id: note } }),
  /** The patch they wear that we did not supply, and whether they may be called about it; the answer is it as it stands. */
  setCurrentPatch: (id: string, patch: components["schemas"]["CurrentPatchSave"]) =>
    client.post("/api/clients/{id}/current-patch", { path: { id }, body: patch }),
  /** The alerts every technician reads before they start on the client. */
  clientAlerts: (id: string) => client.get("/api/clients/{id}/alerts", { path: { id } }),
  raiseClientAlert: (id: string, body: string) =>
    client.post("/api/clients/{id}/alerts", { path: { id }, body: { body } }),
  takeOffClientAlert: (id: string, alert: string) =>
    client.post("/api/clients/{id}/alerts/{alert_id}/take-off", { path: { id, alert_id: alert } }),
  restoreClientAlert: (id: string, alert: string) =>
    client.post("/api/clients/{id}/alerts/{alert_id}/restore", { path: { id, alert_id: alert } }),
  /** The board from a day on, for the visits already on each technician's day a booking is chosen on. */
  board: (from: string) => client.get("/api/dispatch", { query: { from } }),
  /** What waits on ops for one client alone, for the head of their page. */
  clientTasks: (person: string) => client.get("/api/tasks", { query: { person } }),
  logCall: (id: string, call: ClientCall) => client.post("/api/clients/{id}/calls", { path: { id }, body: call }),
  /**
   * Erases a client now, from their page; it cannot be undone. `settledByHand` erases despite a visit booked or a
   * payment held, which ops then cancel and refund themselves, or a payment link unpaid, which is cancelled.
   */
  eraseClient: (id: string, settledByHand: boolean) =>
    client.post("/api/clients/{id}/erasure", {
      path: { id },
      body: settledByHand ? { override_open_bookings: true } : {},
    }),
  /** Only on a visit not yet paid for, linked or invoiced; one code a visit. */
  enterVisitCode: (visitId: string, code: string) =>
    client.post("/api/visits/{id}/discount-code", { path: { id: visitId }, body: { code } }),
  /** Answers with the use taken off, to put back; an API a release behind the console names none. */
  removeVisitCode: (visitId: string): Promise<Answer<{ readonly use: string } | undefined>> =>
    client.post("/api/visits/{id}/discount-code/remove", { path: { id: visitId } }),
  restoreVisitCode: (visitId: string, use: string) =>
    client.post("/api/visits/{id}/discount-code/restore", { path: { id: visitId }, body: { use } }),
};

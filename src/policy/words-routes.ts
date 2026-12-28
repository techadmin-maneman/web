// What the routes of the site's words, and of the flows with their messages and calls, ask of their caller
// (./console-routes.ts; docs/decisions/0126-the-words-page.md, docs/decisions/0436-flows-as-data.md,
// docs/decisions/0442-new-wording-goes-to-whatsapp.md).

import { CHANGING_THE_LIBRARY } from "./library.ts";
import { inOwnPlaces, need, type RouteNeed } from "./route-need.ts";

/** Growth's to read, and a Care manager's, who may change nothing of them; never a Care agent's (ADR 0444). */
const READING_FLOWS: RouteNeed = { ...need(["growth", "clients_care"], "view"), levelIn: { clients_care: "manage" } };

/** Whoever manages either team's kinds of call; the route then asks for the one that has the kind (managingKindsOf). */
const CHANGING_KINDS: RouteNeed = need(["growth", "clients_care"], "manage");

/** The calls of either team's kinds, each held to the caller's own team and places by the route (callsOf). */
const READING_CALLS: RouteNeed = inOwnPlaces(["growth", "clients_care"], "view");
const REVIEWING_CALLS: RouteNeed = inOwnPlaces(["growth", "clients_care"], "act");

export const WORDS_ROUTES = {
  "GET /api/calls": READING_CALLS,
  "GET /api/calls/{id}": READING_CALLS,
  "POST /api/calls/{id}/review": REVIEWING_CALLS,
  "POST /api/calls/{id}/note": REVIEWING_CALLS,
  "POST /api/calls/{id}/keep-caller": REVIEWING_CALLS,
  "GET /api/call-weeks": READING_CALLS,
  "GET /api/call-weeks/{kind}": READING_CALLS,
  "GET /api/call-kinds": READING_FLOWS,
  "GET /api/call-kinds/{kind}": READING_FLOWS,
  "POST /api/call-kinds": CHANGING_KINDS,
  "PATCH /api/call-kinds/{kind}": CHANGING_KINDS,
  "POST /api/call-kinds/{kind}/approve": CHANGING_KINDS,
  "POST /api/call-kinds/{kind}/discard": CHANGING_KINDS,
  "POST /api/call-kinds/{kind}/go-back": CHANGING_KINDS,
  "POST /api/call-kinds/{kind}/retire": CHANGING_KINDS,
  "POST /api/call-kinds/{kind}/restore": CHANGING_KINDS,
  "POST /api/call-kinds/{kind}/try-again": CHANGING_KINDS,
  "GET /api/call-kinds/{kind}/tries": READING_FLOWS,
  "POST /api/call-kinds/{kind}/tries": CHANGING_KINDS,
  "GET /api/call-rules": READING_FLOWS,
  "PATCH /api/call-rules/{rule}": CHANGING_KINDS,
  "GET /api/library": READING_FLOWS,
  "GET /api/library/{item}": READING_FLOWS,
  "GET /api/library/{item}/versions/{version}/file": READING_FLOWS,
  "POST /api/library-files": CHANGING_THE_LIBRARY,
  "POST /api/library": CHANGING_THE_LIBRARY,
  "PATCH /api/library/{item}": CHANGING_THE_LIBRARY,
  "POST /api/library/{item}/replace": CHANGING_THE_LIBRARY,
  "POST /api/library/{item}/go-back": CHANGING_THE_LIBRARY,
  "POST /api/library/{item}/check": CHANGING_THE_LIBRARY,
  "POST /api/library/{item}/retire": CHANGING_THE_LIBRARY,
  "POST /api/library/{item}/restore": CHANGING_THE_LIBRARY,
  "GET /api/flows": READING_FLOWS,
  "GET /api/flows/{id}": READING_FLOWS,
  "POST /api/flows": need("growth", "manage"),
  "POST /api/flows/{id}/copy": need("growth", "manage"),
  "POST /api/flows/{id}/rename": need("growth", "manage"),
  "POST /api/flows/{id}/draft": need("growth", "manage"),
  "POST /api/flows/{id}/discard": need("growth", "manage"),
  "POST /api/flows/{id}/switch": need("growth", "manage"),
  "POST /api/flows/{id}/publish": need("growth", "manage"),
  "DELETE /api/flows/{id}": need("growth", "manage"),
  "GET /api/flow-messages": READING_FLOWS,
  "POST /api/flow-messages": need("growth", "manage"),
  "POST /api/flow-messages/copy": need("growth", "manage"),
  "PATCH /api/flow-messages/{message}": need("growth", "manage"),
  "GET /api/flows/{id}/calls/{step}/test/{call}": need("growth", "manage"),
  "GET /api/flows/{id}/calls/{step}/words": READING_FLOWS,
  "PATCH /api/flows/{id}/calls/{step}/words": need("growth", "manage"),
  "POST /api/flows/{id}/calls/{step}/test": need("growth", "manage"),
  "POST /api/flows/{id}/calls/{step}/words/approve": need("growth", "manage"),
  "POST /api/flows/{id}/calls/{step}/words/give-up": need("growth", "manage"),
  "POST /api/flows/{id}/calls/{step}/words/go-back": need("growth", "manage"),
  "GET /api/message-words": need("growth", "view"),
  "GET /api/message-words/{message}": need("growth", "view"),
  "PATCH /api/message-words/{message}": need("growth", "manage"),
  "POST /api/message-words/{message}/approve": need("growth", "manage"),
  "POST /api/message-words/{message}/give-up": need("growth", "manage"),
  "POST /api/message-words/{message}/go-back": need("growth", "manage"),
  "POST /api/message-words/{message}/test": need("growth", "manage"),
  "GET /api/step-testers": need("growth", "manage"),
  "GET /api/words": need("growth", "view"),
  "GET /api/words/history": need("growth", "view"),
  "POST /api/words": need("growth", "manage"),
  "POST /api/words/publish": need("growth", "manage"),
};

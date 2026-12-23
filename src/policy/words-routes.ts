// What the routes of the site's words, and of the flows' messages and calls, ask of their caller (./console-routes.ts;
// docs/decisions/0126-the-words-page.md, docs/decisions/0442-new-wording-goes-to-whatsapp.md).

import { need } from "./route-need.ts";

export const WORDS_ROUTES = {
  "GET /api/flow-messages": need("growth", "view"),
  "POST /api/flow-messages": need("growth", "manage"),
  "POST /api/flow-messages/copy": need("growth", "manage"),
  "PATCH /api/flow-messages/{message}": need("growth", "manage"),
  "GET /api/flows/{id}/calls/{step}/words": need("growth", "view"),
  "PATCH /api/flows/{id}/calls/{step}/words": need("growth", "manage"),
  "POST /api/flows/{id}/calls/{step}/words/approve": need("growth", "manage"),
  "GET /api/message-words": need("growth", "view"),
  "GET /api/message-words/{message}": need("growth", "view"),
  "PATCH /api/message-words/{message}": need("growth", "manage"),
  "POST /api/message-words/{message}/approve": need("growth", "manage"),
  "POST /api/message-words/{message}/give-up": need("growth", "manage"),
  "POST /api/message-words/{message}/go-back": need("growth", "manage"),
  "GET /api/words": need("growth", "view"),
  "GET /api/words/history": need("growth", "view"),
  "POST /api/words": need("growth", "manage"),
  "POST /api/words/publish": need("growth", "manage"),
};

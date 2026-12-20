// What each route of a person's page asks of whoever calls it: the page, its tabs and what is changed there, each kept
// to the caller's cities. Part of the console's list (./console-routes.ts).

import { inOwnPlaces, orGrowthsLead, type RouteNeed } from "./route-need.ts";

export const CLIENT_ROUTES: Readonly<Record<string, RouteNeed>> = {
  "GET /api/clients/{id}": inOwnPlaces("clients_care", "view"),
  "GET /api/clients/{id}/photos": inOwnPlaces("clients_care", "view"),
  "POST /api/clients/{id}/photos/view": inOwnPlaces("clients_care", "view"),
  "GET /api/clients/{id}/photos/{photo_id}": inOwnPlaces("clients_care", "view"),
  "GET /api/clients/{id}/try-ons/{try_on_id}/{image}": inOwnPlaces("clients_care", "view"),
  "GET /api/clients/{id}/consents": inOwnPlaces("clients_care", "view"),
  "GET /api/clients/{id}/export.html": inOwnPlaces("clients_care", "manage"),
  "GET /api/clients/{id}/pieces": inOwnPlaces("clients_care", "view"),
  "POST /api/clients/{id}/pieces/{code}/failure": inOwnPlaces("clients_care", "act"),
  "DELETE /api/clients/{id}/pieces/{code}/failure": inOwnPlaces("clients_care", "act"),
  "GET /api/clients/{id}/hair-profile": inOwnPlaces("clients_care", "view"),
  "GET /api/clients/{id}/timeline": inOwnPlaces("clients_care", "view"),
  "GET /api/clients/{id}/notes": inOwnPlaces("clients_care", "view"),
  "POST /api/clients/{id}/notes": inOwnPlaces("clients_care", "act"),
  "POST /api/clients/{id}/notes/{note_id}/take-off": inOwnPlaces("clients_care", "act"),
  "GET /api/clients/{id}/alerts": inOwnPlaces("clients_care", "view"),
  "POST /api/clients/{id}/alerts": inOwnPlaces("clients_care", "act"),
  "POST /api/clients/{id}/alerts/{alert_id}/take-off": inOwnPlaces("clients_care", "act"),
  "POST /api/clients/{id}/hair-profile": inOwnPlaces("clients_care", "act"),
  "POST /api/clients/{id}/package": inOwnPlaces("clients_care", "act"),
  "GET /api/clients/{id}/stock-match": inOwnPlaces("clients_care", "view"),
  "GET /api/clients/{id}/custom-orders": inOwnPlaces("clients_care", "view"),
  "POST /api/clients/{id}/custom-orders": inOwnPlaces("clients_care", "act"),
  "POST /api/clients/{id}/name": inOwnPlaces("clients_care", "manage"),
  "GET /api/clients/{id}/merge/{other}": inOwnPlaces("clients_care", "manage"),
  "POST /api/clients/{id}/merge": inOwnPlaces("clients_care", "manage"),
  "POST /api/clients/{id}/second-number/release": inOwnPlaces("clients_care", "manage"),
  "POST /api/clients/{id}/address/suggestions": orGrowthsLead("clients_care", "act"),
  "POST /api/clients/{id}/address": orGrowthsLead("clients_care", "act"),
  "POST /api/clients/{id}/city": orGrowthsLead("clients_care", "act"),
  "POST /api/clients/{id}/current-patch": orGrowthsLead("clients_care", "act"),
  "POST /api/clients/{id}/erasure": inOwnPlaces("clients_care", "manage"),
};

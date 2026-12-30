// What the routes of campaign links, and of tagging a client to one, ask of their caller (./console-routes.ts;
// docs/decisions/0288-attribution-and-conversions.md, docs/decisions/0421-one-campaign-link-a-person.md).

import { need, orGrowthsLead, type RouteNeed } from "./route-need.ts";

/** The people behind the figures of the links' table, by name: they may live anywhere, so it asks Clients & Care in every place. */
export const NAMING_A_LINKS_PEOPLE: RouteNeed = need("clients_care", "view");

export const LINK_ROUTES = {
  "GET /api/campaign-links": need("growth", "view"),
  // The names of these three ask NAMING_A_LINKS_PEOPLE as well, in the route.
  "GET /api/campaign-links/{id}/people": need("growth", "view"),
  "GET /api/campaign-links/people/referred": need("growth", "view"),
  "GET /api/campaign-links/people/neither": need("growth", "view"),
  "POST /api/campaign-links": need("growth", "manage"),
  "POST /api/campaign-links/{id}/retire": need("growth", "manage"),
  "DELETE /api/campaign-links/{id}": need("growth", "manage"),
  "GET /api/clients/{id}/link-tag/links": orGrowthsLead("clients_care", "act"),
  "POST /api/clients/{id}/link-tag": orGrowthsLead("clients_care", "act"),
  "POST /api/clients/{id}/link-tag/take-off": orGrowthsLead("clients_care", "act"),
  "DELETE /api/clients/{id}/link-tag": orGrowthsLead("clients_care", "act"),
} as const satisfies Readonly<Record<string, RouteNeed>>;

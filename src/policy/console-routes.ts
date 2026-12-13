// What each ops route asks of its caller: the area it is asked in (./areas.ts), and the lowest level that may call it.
// VIEW reads, ACT is everyday work, MANAGE is money given back or waived, prices, codes, settings, erasures and access.
//
// A route needs a role given nationally unless it keeps to the caller's own places itself (`ownPlaces`): until a list
// or a record is narrowed to the caller's cities, a role in one city or zone must not open it everywhere. What is the
// same in every place, as prices are, any place's View may read; changing it needs a role given nationally.

import type { Level } from "./access.ts";
import { markDoneLevel } from "./alerts.ts";
import type { TaskGroup } from "./tasks.ts";
import { alertArea, AREAS, SETTING_AREAS, TASK_AREAS, type Area } from "./areas.ts";

export interface RouteNeed {
  /** The area it is asked in, or any of several (./decide.ts). */
  readonly area: Area | readonly Area[];
  readonly level: Level;
  /**
   * The route narrows what it reads or changes to the caller's places, or reads only what is the same in every place,
   * so a role over any place lets them in.
   */
  readonly ownPlaces?: true;
  /** The route keeps to each caller's own areas as well, as Tasks shows each area its own groups (TASK_AREAS). */
  readonly ownAreas?: true;
}

/** Anyone Access lets in: the health check, who is signed in and what they may do, and the console's own errors. */
export const SIGNED_IN = "signed_in";

/** The areas Settings' rules are in: a route of rules asks any of them, and each rule its own (SETTING_AREAS). */
export const RULES: readonly Area[] = [...new Set(Object.values(SETTING_AREAS))];

type Asked = Area | readonly Area[];
const need = (area: Asked, level: Level): RouteNeed => ({ area, level });
const readFromAnyPlace = (area: Asked): RouteNeed => ({ area, level: "view", ownPlaces: true });
const inOwnPlaces = (area: Asked, level: Level): RouteNeed => ({ area, level, ownPlaces: true });
const inOwnAreas = (level: Level): RouteNeed => ({ area: AREAS, level, ownPlaces: true, ownAreas: true });

/** Every ops route, as "METHOD /path" with the OpenAPI document's placeholders. A route not here is refused. */
export const ROUTE_NEEDS: Readonly<Record<string, RouteNeed | typeof SIGNED_IN>> = {
  "GET /api/health": SIGNED_IN,
  "GET /api/whoami": SIGNED_IN,
  "POST /api/client-errors": SIGNED_IN,

  // Operations: dispatch, today's tasks, visits, technicians, leave and stock, each kept to the caller's cities.
  "GET /api/dispatch": inOwnPlaces("dispatch", "view"),
  "GET /api/reports/driving": need("reports", "view"),
  "GET /api/dispatch/version": readFromAnyPlace("dispatch"),
  "GET /api/visits/{id}/story": inOwnPlaces("dispatch", "view"),
  "GET /api/dispatch/day": inOwnPlaces("dispatch", "view"),
  "GET /api/dispatch/day/map": inOwnPlaces("dispatch", "view"),
  "GET /api/dispatch/room": inOwnPlaces("dispatch", "view"),
  "POST /api/dispatch/assign": inOwnPlaces("dispatch", "act"),
  "POST /api/dispatch/propose": inOwnPlaces("dispatch", "act"),
  "POST /api/dispatch/proposals/{id}/withdraw": inOwnPlaces("dispatch", "act"),
  "POST /api/dispatch/move": inOwnPlaces("dispatch", "act"),
  "POST /api/dispatch/moves/{id}/told": inOwnPlaces("dispatch", "act"),
  // Each area sees its own groups of tasks, and Act takes one of them or gives it to someone (TASK_AREAS).
  "GET /api/tasks": inOwnAreas("view"),
  "PUT /api/tasks/{group}/{id}/owner": inOwnAreas("act"),
  // Anyone who opens Tasks may write a task, for any department; marking one done asks Act in its own (ADR 0302).
  "POST /api/tasks": inOwnAreas("view"),
  "POST /api/tasks/staff/{id}/done": inOwnAreas("act"),
  // Snoozing a task asks Act in its group's area, as taking it does (ADR 0303).
  "POST /api/tasks/{group}/{id}/snooze": inOwnAreas("act"),
  "POST /api/tasks/{group}/{id}/close": inOwnAreas("act"),
  // So with the alerts on Tasks' "Needs a hand": each area sees and acts on its own kinds (alertNeed).
  "GET /api/alerts": inOwnAreas("view"),
  "POST /api/alerts/{id}/resolve": inOwnAreas("act"),
  "POST /api/alerts/{id}/send-again": inOwnAreas("act"),
  "GET /api/visits/availability": inOwnPlaces("dispatch", "view"),
  "POST /api/visits": inOwnPlaces("dispatch", "act"),
  "GET /api/clients/{id}/held-bookings": inOwnPlaces("dispatch", "view"),
  "POST /api/holds/{id}/send-link": inOwnPlaces("dispatch", "act"),
  "POST /api/holds/{id}/let-go": inOwnPlaces("dispatch", "act"),
  // Free to the client unless ops apply the client's own terms, as an ops move is free: everyday work, not a waiver.
  "POST /api/visits/{id}/cancel": inOwnPlaces("dispatch", "act"),
  "GET /api/visits/{id}/close-asks": inOwnPlaces("dispatch", "act"),
  "POST /api/visits/{id}/close": inOwnPlaces("dispatch", "act"),
  "POST /api/visits/{id}/let-in": inOwnPlaces("dispatch", "act"),
  "POST /api/visits/{id}/send-back": inOwnPlaces("dispatch", "act"),
  // A technician's SOS, on every screen of Operations in the technician's city, who mark it handled
  // (docs/decisions/0248-safety.md).
  "GET /api/sos": inOwnPlaces("dispatch", "view"),
  "POST /api/sos/{id}/handled": inOwnPlaces("dispatch", "act"),
  "POST /api/visits/{id}/lost-reason": inOwnPlaces("clients_care", "act"),
  "GET /api/technicians": inOwnPlaces("dispatch", "view"),
  "GET /api/technicians/work": inOwnPlaces("dispatch", "view"),
  // Who signs in to the technician app, and so sees clients' addresses: access, so MANAGE.
  "POST /api/technicians": inOwnPlaces("dispatch", "manage"),
  "PATCH /api/technicians/{id}": inOwnPlaces("dispatch", "manage"),
  "POST /api/technicians/{id}/deactivate": inOwnPlaces("dispatch", "manage"),
  "POST /api/technicians/{id}/delete": inOwnPlaces("dispatch", "manage"),
  "POST /api/technicians/{id}/reactivate": inOwnPlaces("dispatch", "manage"),
  "POST /api/technicians/{id}/hours": inOwnPlaces("dispatch", "manage"),
  "POST /api/technicians/{id}/home/suggestions": inOwnPlaces("dispatch", "manage"),
  "POST /api/technicians/{id}/home": inOwnPlaces("dispatch", "manage"),
  "POST /api/technicians/{id}/reach": inOwnPlaces("dispatch", "manage"),
  "GET /api/technicians/{id}/leave": inOwnPlaces("dispatch", "view"),
  "POST /api/technicians/{id}/leave": inOwnPlaces("dispatch", "act"),
  "POST /api/leave-requests/{id}/decision": inOwnPlaces("dispatch", "act"),
  "POST /api/technicians/{id}/leave/{leave}/cancel": inOwnPlaces("dispatch", "act"),
  "POST /api/technicians/{id}/devices/{device}/revoke": inOwnPlaces("dispatch", "act"),
  "POST /api/technicians/{id}/allow-sign-in": inOwnPlaces("dispatch", "act"),
  // A technician's kit, the tools in it, and what fills it (docs/decisions/0378-tools-and-kits.md). Tools are added at the
  // warehouse, and a template is the same everywhere, so both need a role given nationally.
  "GET /api/technicians/{id}/kit": inOwnPlaces("supply_chain", "view"),
  "POST /api/technicians/{id}/kit/deliveries": inOwnPlaces("supply_chain", "act"),
  "POST /api/technicians/{id}/kit/requests/{request}/decline": inOwnPlaces("supply_chain", "act"),
  "POST /api/technicians/{id}/kit/not-received/{transfer}": inOwnPlaces("supply_chain", "act"),
  "GET /api/kit-templates": inOwnPlaces("supply_chain", "view"),
  "POST /api/kit-templates": need("supply_chain", "manage"),
  "PATCH /api/kit-templates/{id}": need("supply_chain", "manage"),
  "DELETE /api/kit-templates/{id}": need("supply_chain", "manage"),
  "GET /api/tools": inOwnPlaces("supply_chain", "view"),
  "POST /api/tools": need("supply_chain", "act"),
  "GET /api/tools/{id}": inOwnPlaces("supply_chain", "view"),
  "PATCH /api/tools/{id}": inOwnPlaces("supply_chain", "act"),
  "POST /api/tools/{id}/move": inOwnPlaces("supply_chain", "act"),
  "POST /api/tools/{id}/lost": inOwnPlaces("supply_chain", "act"),
  "POST /api/tools/{id}/found": inOwnPlaces("supply_chain", "act"),
  "POST /api/tools/{id}/retire": inOwnPlaces("supply_chain", "act"),
  // The central store is in no city, so a delivery into it needs a role given nationally.
  "GET /api/stock": inOwnPlaces("supply_chain", "view"),
  "GET /api/stock/demand": inOwnPlaces("supply_chain", "view"),
  "GET /api/stock/units": inOwnPlaces("supply_chain", "view"),
  "POST /api/stock/units": inOwnPlaces("supply_chain", "act"),
  "GET /api/stock/units/{code}": inOwnPlaces("supply_chain", "view"),
  "POST /api/stock/lots/{id}/label": need("supply_chain", "act"),
  "POST /api/stock/deliveries": need("supply_chain", "act"),
  "POST /api/stock/transfers": inOwnPlaces("supply_chain", "act"),
  "POST /api/stock/counts": inOwnPlaces("supply_chain", "act"),
  "GET /api/stock/movements": inOwnPlaces("supply_chain", "view"),
  // Each row keeps to the caller's places as its own route does; a delivery's, the warehouse, needs a national role.
  "POST /api/stock/movements": inOwnPlaces("supply_chain", "act"),
  "GET /api/count-tasks": inOwnPlaces("supply_chain", "view"),
  "POST /api/count-tasks": inOwnPlaces("supply_chain", "act"),
  "GET /api/stock/usage": inOwnPlaces("supply_chain", "manage"),
  "GET /api/recalls": need("supply_chain", "view"),
  "GET /api/quality/failures": need("supply_chain", "view"),
  "GET /api/stock/expiry-risk": inOwnPlaces("supply_chain", "manage"),
  "GET /api/recalls/{id}": need("supply_chain", "view"),
  "POST /api/recalls": need("supply_chain", "manage"),
  "POST /api/recalls/{id}/close": need("supply_chain", "manage"),
  "GET /api/count-tasks/{id}": inOwnPlaces("supply_chain", "view"),
  "GET /api/count-tasks/{id}/differences": inOwnPlaces("supply_chain", "manage"),
  "POST /api/count-tasks/{id}/counts": inOwnPlaces("supply_chain", "act"),
  "POST /api/count-tasks/{id}/recounts": inOwnPlaces("supply_chain", "act"),
  "POST /api/count-tasks/{id}/sign-off": inOwnPlaces("supply_chain", "manage"),
  "POST /api/consumables/{code}/count-class": need("supply_chain", "manage"),
  "POST /api/stock/write-offs": inOwnPlaces("supply_chain", "act"),
  "POST /api/stock/transfers/{id}/receive": inOwnPlaces("supply_chain", "act"),
  "POST /api/stock/transfers/{id}/send-back": inOwnPlaces("supply_chain", "act"),
  "POST /api/stock/places": need("supply_chain", "manage"),
  "POST /api/stock/places/{id}": need("supply_chain", "manage"),

  // Customer Care: clients, their requests, grievances, number changes and deletions, each kept to the caller's cities.
  "GET /api/clients": inOwnPlaces("clients_care", "view"),
  "POST /api/clients/search": inOwnPlaces("clients_care", "view"),
  "POST /api/clients/find": inOwnPlaces("clients_care", "view"),
  "GET /api/clients/{id}": inOwnPlaces("clients_care", "view"),
  "GET /api/clients/{id}/photos": inOwnPlaces("clients_care", "view"),
  "POST /api/clients/{id}/photos/view": inOwnPlaces("clients_care", "view"),
  "GET /api/clients/{id}/photos/{photo_id}": inOwnPlaces("clients_care", "view"),
  "GET /api/clients/{id}/consents": inOwnPlaces("clients_care", "view"),
  "GET /api/clients/{id}/export.html": inOwnPlaces("clients_care", "manage"),
  "GET /api/clients/{id}/pieces": inOwnPlaces("clients_care", "view"),
  "POST /api/clients/{id}/pieces/{code}/failure": inOwnPlaces("clients_care", "act"),
  "DELETE /api/clients/{id}/pieces/{code}/failure": inOwnPlaces("clients_care", "act"),
  "GET /api/clients/{id}/hair-profile": inOwnPlaces("clients_care", "view"),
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
  "POST /api/custom-orders/{id}/send-link": inOwnPlaces("clients_care", "act"),
  "POST /api/custom-orders/{id}/cancel": inOwnPlaces("clients_care", "act"),
  "POST /api/custom-orders/{id}/refund": inOwnPlaces("money", "manage"),
  "POST /api/clients/{id}/name": inOwnPlaces("clients_care", "manage"),
  "GET /api/clients/{id}/merge/{other}": inOwnPlaces("clients_care", "manage"),
  "POST /api/clients/{id}/merge": inOwnPlaces("clients_care", "manage"),
  "POST /api/clients/{id}/address/suggestions": inOwnPlaces("clients_care", "act"),
  "POST /api/clients/{id}/address": inOwnPlaces("clients_care", "act"),
  "GET /api/grievances": inOwnPlaces("clients_care", "view"),
  "POST /api/grievances/{id}/resolve": inOwnPlaces("clients_care", "act"),
  "GET /api/number-changes": inOwnPlaces("clients_care", "view"),
  "POST /api/number-changes/{id}/decision": inOwnPlaces("clients_care", "act"),
  "GET /api/deletion-requests": inOwnPlaces("clients_care", "view"),
  "POST /api/deletion-requests/{id}/decision": inOwnPlaces("clients_care", "manage"),
  "POST /api/clients/{id}/erasure": inOwnPlaces("clients_care", "manage"),

  // Finance: payments, refunds, no-show charges and their disputes, credits, discount codes and prices. A day's money,
  // no-shows, disputes, credits and a code on a visit keep to the caller's cities. Codes and prices are the same in
  // every place: any place's View reads them, and changing them needs a role given nationally. Waiving a charge and
  // refunding a disputed one ask MANAGE inside their routes (WAIVING_A_NO_SHOW, REFUNDING_A_DISPUTE). The price book
  // lists every service with its prices: it is read with Money, and changed under Settings · Prices.
  "GET /api/payments": inOwnPlaces("money", "view"),
  "GET /api/payments/ledger": inOwnPlaces("money", "view"),
  "POST /api/payments/{id}/refund": inOwnPlaces("money", "manage"),
  "GET /api/no-shows": inOwnPlaces("money", "view"),
  "GET /api/no-shows/{id}/door-photo": inOwnPlaces("money", "view"),
  "POST /api/no-shows/{id}/decision": inOwnPlaces("money", "act"),
  "GET /api/no-shows/{id}/charge": inOwnPlaces("money", "act"),
  "GET /api/no-shows/decided": inOwnPlaces("money", "view"),
  "GET /api/no-shows/disputes": inOwnPlaces("money", "view"),
  "POST /api/no-shows/disputes/{id}/ruling": inOwnPlaces("money", "act"),
  "POST /api/clients/{id}/credits": inOwnPlaces("money", "manage"),
  "GET /api/discount-codes": readFromAnyPlace("money"),
  "GET /api/discount-code-uses": inOwnPlaces("money", "view"),
  "POST /api/discount-codes": need("settings_prices", "manage"),
  "POST /api/discount-codes/{id}/off": need("settings_prices", "manage"),
  "POST /api/discount-codes/{id}/delete": need("settings_prices", "manage"),
  "PATCH /api/discount-codes/{id}": need("settings_prices", "manage"),
  "GET /api/technician-pay": inOwnPlaces("money", "view"),
  "GET /api/technician-pay/statement": inOwnPlaces("money", "view"),
  "POST /api/technician-pay/grades": need("money", "manage"),
  "PATCH /api/technician-pay/grades/{id}": need("money", "manage"),
  "POST /api/technician-pay/grades/{id}/delete": need("money", "manage"),
  "POST /api/technician-pay/rates": inOwnPlaces("money", "manage"),
  "POST /api/technician-pay/technicians/{id}": inOwnPlaces("money", "manage"),
  // Every technician's pay at once, as payroll is run: national, as the grades are.
  "POST /api/technician-pay/send-to-payroll": need("money", "manage"),
  // Partners are paid nationally, from the payout tool (docs/decisions/0124-partner-statements.md).
  "GET /api/partner-statements": need("money", "view"),
  "POST /api/partner-statements/{id}/payouts": need("money", "manage"),
  "POST /api/partner-statements/{id}/payouts/{month}/delete": need("money", "manage"),
  "POST /api/visits/{id}/discount-code": inOwnPlaces("money", "act"),
  "POST /api/visits/{id}/upi-payment": inOwnPlaces("money", "act"),
  "POST /api/visits/{id}/discount-code/remove": inOwnPlaces("money", "act"),
  // National Finance only until the route keeps to the caller's cities.
  "POST /api/payment-links/{id}/resend": need("money", "act"),
  "GET /api/prices": readFromAnyPlace("money"),
  "POST /api/prices": need("money", "manage"),
  "POST /api/prices/correct": need("money", "manage"),
  "POST /api/prices/withdraw": need("money", "manage"),
  "GET /api/services": readFromAnyPlace("money"),
  // What each hair system costs us, for the margin figures (docs/decisions/0152-standard-costs.md): national.
  "GET /api/standard-costs": need("money", "view"),
  "POST /api/standard-costs": need("money", "manage"),

  // Growth: referrals, the waitlist, and adding and launching a pincode, each kept to the caller's cities. The service
  // area lists every pincode we know, in every city, with how many wait in each, so it stays national.
  "GET /api/referrals/held": inOwnPlaces("growth", "view"),
  "GET /api/referral-channels": need("settings_growth", "view"),
  // The Care inbox: one central team answers every city (docs/decisions/0129-the-care-inbox.md).
  "GET /api/conversations": inOwnPlaces("clients_care", "view"),
  "GET /api/conversations/{id}": inOwnPlaces("clients_care", "view"),
  "POST /api/conversations/{id}/replies": inOwnPlaces("clients_care", "act"),
  "POST /api/conversations/{id}/notes": inOwnPlaces("clients_care", "act"),
  "POST /api/conversations/{id}/close": inOwnPlaces("clients_care", "act"),
  "GET /api/conversations/{id}/report-photos": inOwnPlaces("clients_care", "view"),
  "GET /api/conversations/{id}/report-photos/{report_id}/{n}": inOwnPlaces("clients_care", "view"),
  "POST /api/conversations/{id}/city-matter": inOwnPlaces("clients_care", "act"),
  "POST /api/conversations/{id}/not-a-client": inOwnPlaces("clients_care", "act"),
  "GET /api/care-team": readFromAnyPlace("clients_care"),
  "POST /api/clients/{id}/care-person": need("clients_care", "manage"),
  "POST /api/care-team/days-off": need("clients_care", "manage"),
  "POST /api/care-team/leave": need("clients_care", "manage"),
  "POST /api/care-team/leave/{id}/delete": need("clients_care", "manage"),
  "POST /api/care-team/name": need("clients_care", "manage"),
  "POST /api/care-team/shift": need("clients_care", "act"),
  "POST /api/care-team/move-all": need("clients_care", "manage"),
  "GET /api/quick-replies": need("clients_care", "view"),
  "POST /api/clients/{id}/remedies": need("clients_care", "act"),
  "GET /api/remedies": need("clients_care", "view"),
  "GET /api/care-numbers": need("reports", "view"),
  // The messages waiting on us: what every page says of them, and the phone that rings (ADR 0388).
  "GET /api/message-alerts": inOwnPlaces("clients_care", "view"),
  "POST /api/message-alerts/phone": need("clients_care", "act"),
  "POST /api/remedies/{id}/approve": need("clients_care", "manage"),
  "POST /api/remedies/{id}/decline": need("clients_care", "manage"),
  "POST /api/quick-replies": need("settings_care", "manage"),
  "POST /api/quick-replies/{id}/retire": need("settings_care", "manage"),
  "PATCH /api/quick-replies/{id}": need("settings_care", "manage"),
  // The site's words and the WhatsApp messages (docs/decisions/0126-the-words-page.md).
  "GET /api/spend": need("growth", "view"),
  "GET /api/growth/acquisition": need("growth", "view"),
  "POST /api/spend": need("growth", "manage"),
  "POST /api/spend/import": need("growth", "manage"),
  // Campaign links and what clients tell ops of how they found us (docs/decisions/0288-attribution-and-conversions.md).
  "GET /api/campaign-links": need("growth", "view"),
  "POST /api/campaign-links": need("growth", "manage"),
  "POST /api/campaign-links/{id}/retire": need("growth", "manage"),
  "DELETE /api/campaign-links/{id}": need("growth", "manage"),
  "POST /api/leads/call": need("clients_care", "act"),
  "GET /api/clients/{id}/attribution": inOwnPlaces("clients_care", "view"),
  // The PostHog cohorts Growth marks for the console, each narrowed to the caller's clients, and what PostHog knows of a
  // client (docs/posthog/DESIGN.md).
  "GET /api/cohorts": inOwnPlaces(["growth", "clients_care"], "view"),
  "GET /api/cohorts/{id}": inOwnPlaces(["growth", "clients_care"], "view"),
  "GET /api/cohorts/{id}/calls": inOwnPlaces(["growth", "clients_care"], "view"),
  "POST /api/cohorts/{id}/sends": inOwnPlaces("growth", "manage"),
  // The people who have not booked yet, by how far they got (docs/decisions/0391-cohorts-before-a-booking.md).
  "GET /api/lead-groups": inOwnPlaces(["growth", "clients_care"], "view"),
  "GET /api/lead-groups/{id}": inOwnPlaces(["growth", "clients_care"], "view"),
  "GET /api/lead-groups/{id}/calls": inOwnPlaces(["growth", "clients_care"], "view"),
  "POST /api/lead-groups/{id}/sends": inOwnPlaces("growth", "manage"),
  "GET /api/clients/{id}/usage": inOwnPlaces(["clients_care", "growth"], "view"),
  "POST /api/clients/{id}/heard-from": inOwnPlaces("clients_care", "act"),
  "POST /api/clients/{id}/lost": inOwnPlaces("clients_care", "act"),
  "POST /api/clients/{id}/stop-sharing": inOwnPlaces("clients_care", "manage"),
  "POST /api/spend/{id}/remove": need("growth", "manage"),
  "GET /api/words": need("growth", "view"),
  "GET /api/words/history": need("growth", "view"),
  "POST /api/words": need("growth", "manage"),
  "POST /api/words/publish": need("growth", "manage"),
  "POST /api/referral-channels": need("settings_growth", "manage"),
  "PATCH /api/referral-channels/{id}": need("settings_growth", "manage"),
  "POST /api/referral-channels/{id}/pause": need("settings_growth", "manage"),
  "POST /api/referrals/{id}/decision": inOwnPlaces("growth", "act"),
  "GET /api/referrers": inOwnPlaces("growth", "view"),
  "POST /api/clients/{id}/referral": inOwnPlaces("growth", "act"),
  "GET /api/waitlist": inOwnPlaces("growth", "view"),
  "POST /api/pincodes": inOwnPlaces("growth", "manage"),
  "DELETE /api/pincodes/{pin}": inOwnPlaces("growth", "manage"),
  "POST /api/pincodes/from-directory": inOwnPlaces("growth", "manage"),
  "GET /api/pincode-directory/states": readFromAnyPlace("growth"),
  "GET /api/pincode-directory/districts": readFromAnyPlace("growth"),
  "GET /api/pincode-directory/pincodes": readFromAnyPlace("growth"),
  "POST /api/pincodes/{pin}/launch": inOwnPlaces("growth", "manage"),
  "GET /api/service-area": inOwnPlaces("growth", "view"),
  "POST /api/service-area": need("growth", "manage"),
  "POST /api/service-area/pause": need("growth", "manage"),
  "GET /api/service-area/stop-impact": need("growth", "view"),
  "GET /api/service-area/reach": need("growth", "view"),
  "GET /api/service-area/map": need("growth", "view"),
  "GET /api/pincode-demand/next": need("growth", "view"),
  "GET /api/pincode-launches/recent": need("growth", "view"),
  "GET /api/pincode-launches": need("growth", "view"),
  "POST /api/pincode-launches": inOwnPlaces("growth", "manage"),
  "POST /api/pincode-launches/{id}/cancel": inOwnPlaces("growth", "manage"),
  "GET /api/pincode-launches/readiness": readFromAnyPlace("growth"),

  // Admin: the settings, and staff and access.
  "GET /api/settings": readFromAnyPlace(RULES),
  // Our cities (docs/decisions/0198-cities-as-data.md): Admin's, but for their prices and GST registrations, Finance's.
  "GET /api/cities": inOwnPlaces("settings_business", "view"),
  "POST /api/cities": need("settings_business", "manage"),
  "POST /api/zones": need("settings_business", "manage"),
  "PATCH /api/zones/{name}": need("settings_business", "manage"),
  "DELETE /api/zones/{name}": need("settings_business", "manage"),
  "PATCH /api/cities/{name}": need("settings_business", "manage"),
  "DELETE /api/cities/{name}": need("settings_business", "manage"),
  "PATCH /api/cities/{name}/rules/{rule}": need("settings_business", "manage"),
  "DELETE /api/cities/{name}/rules/{rule}": need("settings_business", "manage"),
  "POST /api/cities/{name}/prices": need("money", "manage"),
  "DELETE /api/cities/{name}/prices/{item}/{tier}/{valid_from}": need("money", "manage"),
  "POST /api/gst-registrations": need("money", "manage"),
  "DELETE /api/gst-registrations/{state_code}": need("money", "manage"),
  "POST /api/settings/{name}": need(RULES, "manage"),
  "GET /api/qc-points": need("supply_chain", "view"),
  "POST /api/qc-points": need("supply_chain", "manage"),
  "PATCH /api/qc-points/{id}": need("supply_chain", "manage"),
  "DELETE /api/qc-points/{id}": need("supply_chain", "manage"),
  "GET /api/slot-times": readFromAnyPlace("settings_scheduling"),
  "POST /api/slot-times": need("settings_scheduling", "manage"),
  "DELETE /api/slot-times/{applies_from}": need("settings_scheduling", "manage"),
  "GET /api/blackouts": inOwnPlaces("settings_scheduling", "view"),
  "GET /api/blackouts/booked": need("settings_scheduling", "manage"),
  "POST /api/blackouts": need("settings_scheduling", "manage"),
  "POST /api/blackouts/remove": need("settings_scheduling", "manage"),
  "GET /api/packages": readFromAnyPlace("money"),
  "POST /api/packages": need("settings_prices", "manage"),
  "PATCH /api/packages/{code}": need("settings_prices", "manage"),
  "DELETE /api/packages/{code}": need("settings_prices", "manage"),
  "POST /api/packages/order": need("settings_prices", "manage"),
  "POST /api/packages/{code}/retire": need("settings_prices", "manage"),
  "POST /api/packages/{code}/restore": need("settings_prices", "manage"),
  "POST /api/services": need("settings_prices", "manage"),
  "POST /api/services/{kind}/{tier}/name": need("settings_prices", "manage"),
  "POST /api/services/{kind}/{tier}/description": need("settings_prices", "manage"),
  "POST /api/services/{kind}/{tier}/length": need("settings_prices", "manage"),
  "POST /api/services/{kind}/order": need("settings_prices", "manage"),
  "POST /api/services/{kind}/{tier}/retire": need("settings_prices", "manage"),
  "POST /api/services/{kind}/{tier}/restore": need("settings_prices", "manage"),
  "GET /api/purchase-orders": need("supply_chain", "view"),
  "POST /api/purchase-orders": need("supply_chain", "act"),
  "POST /api/purchase-orders/letterhead": need("supply_chain", "manage"),
  "POST /api/purchase-orders/{id}/approve": need("supply_chain", "manage"),
  "POST /api/purchase-orders/{id}/send": need("supply_chain", "act"),
  "POST /api/purchase-orders/{id}/cancel": need("supply_chain", "manage"),
  "POST /api/purchase-orders/{id}/receipts": need("supply_chain", "act"),
  "POST /api/purchase-orders/{id}/close": need("supply_chain", "manage"),
  "GET /api/supplier-claims": need("supply_chain", "view"),
  "POST /api/supplier-claims/{id}/send": need("supply_chain", "act"),
  "POST /api/supplier-claims/{id}/withdraw": need("supply_chain", "act"),
  "POST /api/supplier-claims/{id}/decide": need("supply_chain", "manage"),
  "POST /api/returned-pieces/{id}/claim": need("supply_chain", "act"),
  "POST /api/returned-pieces/{id}/write-off": need("supply_chain", "act"),
  "POST /api/stock-photos": need("supply_chain", "act"),
  "GET /api/stock-photos/{id}": need("supply_chain", "view"),
  "GET /api/supplier-scorecard": need("supply_chain", "view"),
  "GET /api/stock/forecast": need("supply_chain", "view"),
  "GET /api/stock/forecast-accuracy": need("supply_chain", "view"),
  "GET /api/supply-plan": need("supply_chain", "view"),
  "GET /api/demand-events": need("supply_chain", "view"),
  "POST /api/demand-events": need("supply_chain", "manage"),
  "POST /api/demand-events/{id}/remove": need("supply_chain", "manage"),
  "POST /api/supply-plan/draft": need("supply_chain", "manage"),
  "POST /api/supply-plan/lines/{id}/approve": need("supply_chain", "manage"),
  "POST /api/supply-plan/lines/{id}/reject": need("supply_chain", "manage"),
  "GET /api/suppliers": need("supply_chain", "view"),
  "POST /api/suppliers": need("supply_chain", "manage"),
  "POST /api/suppliers/{id}": need("supply_chain", "manage"),
  "POST /api/suppliers/{id}/retire": need("supply_chain", "manage"),
  "POST /api/suppliers/{id}/restore": need("supply_chain", "manage"),
  "POST /api/suppliers/{id}/items": need("supply_chain", "manage"),
  "POST /api/suppliers/{id}/items/{code}/remove": need("supply_chain", "manage"),
  "GET /api/consumables": need("supply_chain", "view"),
  "POST /api/consumables": need("supply_chain", "manage"),
  "POST /api/consumables/{code}": need("supply_chain", "manage"),
  "POST /api/consumables/{code}/retire": need("supply_chain", "manage"),
  "POST /api/consumables/{code}/delete": need("supply_chain", "manage"),
  "POST /api/consumables/{code}/restore": need("supply_chain", "manage"),
  "POST /api/hair-systems": need("supply_chain", "manage"),
  "POST /api/service-usage": need("supply_chain", "manage"),
  "GET /api/job-sheet": readFromAnyPlace("settings_visits"),
  "POST /api/job-sheet/checklists/{visit_type}": need("settings_visits", "manage"),
  "POST /api/job-sheet/partial-reasons": need("settings_visits", "manage"),
  "POST /api/job-sheet/lost-reasons": need("settings_visits", "manage"),
  "POST /api/job-sheet/not-fitted-reasons": need("settings_visits", "manage"),
  "POST /api/job-sheet/failure-reasons": need("settings_visits", "manage"),
  "GET /api/storage": need("settings_system", "view"),
  "GET /api/staff": inOwnPlaces("settings_team", "view"),
  // The audit log: what everyone did, everywhere, so a role given nationally (src/routes/ops/activity.ts).
  "GET /api/activity": need("settings_team", "view"),
  "GET /api/activity/staff": need("settings_team", "view"),
  // A month's targets, city by city (docs/decisions/0154-targets-and-reporting-access.md).
  "GET /api/targets": need("settings_business", "view"),
  "GET /api/targets/progress": need("money", "view"),
  "POST /api/targets": need("settings_business", "manage"),
  "POST /api/targets/remove": need("settings_business", "manage"),
  "POST /api/staff": inOwnPlaces("settings_team", "manage"),
  "POST /api/staff/delete": inOwnPlaces("settings_team", "manage"),
  "POST /api/staff/enforcement": need("settings_team", "manage"),
  "POST /api/staff/service-tokens": need("settings_team", "manage"),
  "POST /api/staff/service-tokens/remove": need("settings_team", "manage"),
  // Roles (docs/decisions/0335-roles.md): read where Team VIEW reaches; given and taken where Team MANAGE reaches the
  // role's place, and the business's own shaped by a national Admin, each asked again inside its route.
  "GET /api/roles": inOwnPlaces("settings_team", "view"),
  "POST /api/roles": need("settings_team", "manage"),
  "PATCH /api/roles/{id}": need("settings_team", "manage"),
  "DELETE /api/roles/{id}": need("settings_team", "manage"),
  "POST /api/staff/roles": inOwnPlaces("settings_team", "manage"),
  "POST /api/staff/roles/take": inOwnPlaces("settings_team", "manage"),
};

/** Waiving a no-show's charge gives money back, so it asks more than charging it does, in the case's city. */
export const WAIVING_A_NO_SHOW: RouteNeed = inOwnPlaces("money", "manage");
/** Refunding a disputed charge, where upholding it keeps the money, in the dispute's city. */
export const REFUNDING_A_DISPUTE: RouteNeed = inOwnPlaces("money", "manage");
/** A technician with no city is seen only nationally, so leaving them without one asks Dispatch MANAGE nationally. */
export const GIVING_NO_CITY: RouteNeed = need("dispatch", "manage");

/** What seeing a group of tasks, or taking a task of it, asks: the board keeps each task to the caller's cities. */
export const taskNeed = (group: TaskGroup, level: Level): RouteNeed => inOwnPlaces(TASK_AREAS[group], level);

/** What seeing a kind of alert, or acting on one, asks: its area (./areas.ts), nationally, since an alert names no city. */
export const alertNeed = (kind: string, level: Level): RouteNeed => need(alertArea(kind), level);

/** What marking a kind of alert done asks: Act in its area, or Manage where done records an erasure. */
export const markDoneNeed = (kind: string): RouteNeed => alertNeed(kind, markDoneLevel(kind));

/** What a route asks, by its key, "GET /api/tasks". */
export const routeNeed = (route: string): RouteNeed | typeof SIGNED_IN | undefined => ROUTE_NEEDS[route];

/** Every route ROUTE_NEEDS lists, as "GET /api/tasks". */
export const ROUTES: readonly string[] = Object.keys(ROUTE_NEEDS);

/** Hono answers HEAD with the GET route, so HEAD asks what GET asks. */
const listedMethod = (method: string): string => (method.toUpperCase() === "HEAD" ? "GET" : method.toUpperCase());

/** What a route asks, from its method and Hono's path, "/api/clients/:id"; undefined for a route not listed. */
export function needOf(method: string, honoPath: string): RouteNeed | typeof SIGNED_IN | undefined {
  const key = `${listedMethod(method)} ${honoPath.replace(/:(\w+)/g, "{$1}")}`;
  return Object.hasOwn(ROUTE_NEEDS, key) ? routeNeed(key) : undefined;
}

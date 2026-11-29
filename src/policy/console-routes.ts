// What each ops route asks of its caller: a department, and the lowest level that may call it. VIEW reads, ACT is
// everyday work, MANAGE is money given back or waived, prices, codes, settings, erasures and access.
//
// A route needs a national grant unless it keeps to the caller's own places itself (`ownPlaces`): until a list or a
// record is narrowed to the caller's cities, a grant of one city or zone must not open it everywhere. What is the same
// in every place, as prices are, any place's View may read; changing it needs a national grant.

import { can, DEPARTMENTS, NATIONAL, type Caller, type Department, type Level, type ZoneOfCity } from "./access.ts";
import { alertDepartment, markDoneLevel } from "./alerts.ts";
import type { TaskGroup } from "./tasks.ts";
import { TASK_DEPARTMENTS } from "./task-departments.ts";
import { alertArea, AREAS, SETTING_AREAS, TASK_AREAS, type Area } from "./areas.ts";
import { BY_RULE, OWN_AREAS, ROUTE_AREAS } from "./route-areas.ts";

export { TASK_DEPARTMENTS };

/** A route that keeps to the caller's own departments and places, as Tasks lists each department its own groups. */
export const OWN_DEPARTMENTS = "own";

export interface RouteNeed {
  /** OWN_DEPARTMENTS: a grant in any department lets them in. */
  readonly department: Department | typeof OWN_DEPARTMENTS;
  readonly level: Level;
  /**
   * The route narrows what it reads or changes to the caller's places, or reads only what is the same in every place,
   * so a grant over any place lets them in.
   */
  readonly ownPlaces?: true;
  /** Under roles, the area it is asked in, or any of several (./decide.ts); grants ask the department. */
  readonly area?: Area | readonly Area[];
}

/** Anyone Access lets in: the health check, who is signed in and what they may do, and the console's own errors. */
export const SIGNED_IN = "signed_in";

const need = (department: Department, level: Level): RouteNeed => ({ department, level });
const readFromAnyPlace = (department: Department): RouteNeed => ({ department, level: "view", ownPlaces: true });
const inOwnPlaces = (department: Department, level: Level): RouteNeed => ({ department, level, ownPlaces: true });
const inOwnDepartments = (level: Level): RouteNeed => ({ department: OWN_DEPARTMENTS, level, ownPlaces: true });

/** Every ops route, as "METHOD /path" with the OpenAPI document's placeholders. A route not here is refused. */
export const ROUTE_NEEDS: Readonly<Record<string, RouteNeed | typeof SIGNED_IN>> = {
  "GET /api/health": SIGNED_IN,
  "GET /api/whoami": SIGNED_IN,
  "POST /api/client-errors": SIGNED_IN,

  // Operations: dispatch, today's tasks, visits, technicians, leave and stock, each kept to the caller's cities.
  "GET /api/dispatch": inOwnPlaces("operations", "view"),
  "GET /api/reports/driving": need("operations", "view"),
  "GET /api/dispatch/version": readFromAnyPlace("operations"),
  "GET /api/visits/{id}/story": inOwnPlaces("operations", "view"),
  "GET /api/dispatch/day": inOwnPlaces("operations", "view"),
  "GET /api/dispatch/day/map": inOwnPlaces("operations", "view"),
  "GET /api/dispatch/room": inOwnPlaces("operations", "view"),
  "POST /api/dispatch/assign": inOwnPlaces("operations", "act"),
  "POST /api/dispatch/propose": inOwnPlaces("operations", "act"),
  "POST /api/dispatch/proposals/{id}/withdraw": inOwnPlaces("operations", "act"),
  "POST /api/dispatch/move": inOwnPlaces("operations", "act"),
  "POST /api/dispatch/moves/{id}/told": inOwnPlaces("operations", "act"),
  // Each department sees its own groups of tasks, and Act takes one of them or gives it to someone (TASK_DEPARTMENTS).
  "GET /api/tasks": inOwnDepartments("view"),
  "PUT /api/tasks/{group}/{id}/owner": inOwnDepartments("act"),
  // Anyone who opens Tasks may write a task, for any department; marking one done asks Act in its own (ADR 0302).
  "POST /api/tasks": inOwnDepartments("view"),
  "POST /api/tasks/staff/{id}/done": inOwnDepartments("act"),
  // Snoozing a task asks Act in its group's department, as taking it does (ADR 0303).
  "POST /api/tasks/{group}/{id}/snooze": inOwnDepartments("act"),
  "POST /api/tasks/{group}/{id}/close": inOwnPlaces("operations", "act"),
  // So with the alerts on Tasks' "Needs a hand": each department sees and acts on its own kinds (alertNeed).
  "GET /api/alerts": inOwnDepartments("view"),
  "POST /api/alerts/{id}/resolve": inOwnDepartments("act"),
  "POST /api/alerts/{id}/send-again": inOwnDepartments("act"),
  "GET /api/visits/availability": inOwnPlaces("operations", "view"),
  "POST /api/visits": inOwnPlaces("operations", "act"),
  "GET /api/clients/{id}/held-bookings": inOwnPlaces("operations", "view"),
  "POST /api/holds/{id}/send-link": inOwnPlaces("operations", "act"),
  "POST /api/holds/{id}/let-go": inOwnPlaces("operations", "act"),
  // Free to the client unless ops apply the client's own terms, as an ops move is free: everyday work, not a waiver.
  "POST /api/visits/{id}/cancel": inOwnPlaces("operations", "act"),
  "POST /api/visits/{id}/close": inOwnPlaces("operations", "act"),
  "POST /api/visits/{id}/let-in": inOwnPlaces("operations", "act"),
  "POST /api/visits/{id}/send-back": inOwnPlaces("operations", "act"),
  // A technician's SOS, on every screen of Operations in the technician's city, who mark it handled
  // (docs/decisions/0248-safety.md).
  "GET /api/sos": inOwnPlaces("operations", "view"),
  "POST /api/sos/{id}/handled": inOwnPlaces("operations", "act"),
  "POST /api/visits/{id}/lost-reason": inOwnPlaces("customer_care", "act"),
  "GET /api/technicians": inOwnPlaces("operations", "view"),
  "GET /api/technicians/work": inOwnPlaces("operations", "view"),
  // Who signs in to the technician app, and so sees clients' addresses: access, so MANAGE.
  "POST /api/technicians": inOwnPlaces("operations", "manage"),
  "PATCH /api/technicians/{id}": inOwnPlaces("operations", "manage"),
  "POST /api/technicians/{id}/deactivate": inOwnPlaces("operations", "manage"),
  "POST /api/technicians/{id}/delete": inOwnPlaces("operations", "manage"),
  "POST /api/technicians/{id}/reactivate": inOwnPlaces("operations", "manage"),
  "POST /api/technicians/{id}/hours": inOwnPlaces("operations", "manage"),
  "POST /api/technicians/{id}/home/suggestions": inOwnPlaces("operations", "manage"),
  "POST /api/technicians/{id}/home": inOwnPlaces("operations", "manage"),
  "POST /api/technicians/{id}/reach": inOwnPlaces("operations", "manage"),
  "GET /api/technicians/{id}/leave": inOwnPlaces("operations", "view"),
  "POST /api/technicians/{id}/leave": inOwnPlaces("operations", "act"),
  "POST /api/leave-requests/{id}/decision": inOwnPlaces("operations", "act"),
  "POST /api/technicians/{id}/leave/{leave}/cancel": inOwnPlaces("operations", "act"),
  "POST /api/technicians/{id}/devices/{device}/revoke": inOwnPlaces("operations", "act"),
  "POST /api/technicians/{id}/allow-sign-in": inOwnPlaces("operations", "act"),
  // The central store is in no city, so a delivery into it needs a national grant.
  "GET /api/stock": inOwnPlaces("operations", "view"),
  "GET /api/stock/demand": inOwnPlaces("operations", "view"),
  "GET /api/stock/units": inOwnPlaces("operations", "view"),
  "POST /api/stock/units": inOwnPlaces("operations", "act"),
  "GET /api/stock/units/{code}": inOwnPlaces("operations", "view"),
  "POST /api/stock/lots/{id}/label": need("operations", "act"),
  "POST /api/stock/deliveries": need("operations", "act"),
  "POST /api/stock/transfers": inOwnPlaces("operations", "act"),
  "POST /api/stock/counts": inOwnPlaces("operations", "act"),
  "GET /api/count-tasks": inOwnPlaces("operations", "view"),
  "POST /api/count-tasks": inOwnPlaces("operations", "act"),
  "GET /api/stock/usage": inOwnPlaces("operations", "manage"),
  "GET /api/recalls": need("operations", "view"),
  "GET /api/quality/failures": need("operations", "view"),
  "GET /api/stock/expiry-risk": inOwnPlaces("operations", "manage"),
  "GET /api/recalls/{id}": need("operations", "view"),
  "POST /api/recalls": need("operations", "manage"),
  "POST /api/recalls/{id}/close": need("operations", "manage"),
  "GET /api/count-tasks/{id}": inOwnPlaces("operations", "view"),
  "GET /api/count-tasks/{id}/differences": inOwnPlaces("operations", "manage"),
  "POST /api/count-tasks/{id}/counts": inOwnPlaces("operations", "act"),
  "POST /api/count-tasks/{id}/recounts": inOwnPlaces("operations", "act"),
  "POST /api/count-tasks/{id}/sign-off": inOwnPlaces("operations", "manage"),
  "POST /api/consumables/{code}/count-class": need("operations", "manage"),
  "POST /api/stock/write-offs": inOwnPlaces("operations", "act"),
  "POST /api/stock/transfers/{id}/receive": inOwnPlaces("operations", "act"),
  "POST /api/stock/transfers/{id}/send-back": inOwnPlaces("operations", "act"),
  "POST /api/stock/places": need("operations", "manage"),
  "POST /api/stock/places/{id}": need("operations", "manage"),

  // Customer Care: clients, their requests, grievances, number changes and deletions, each kept to the caller's cities.
  "GET /api/clients": inOwnPlaces("customer_care", "view"),
  "POST /api/clients/search": inOwnPlaces("customer_care", "view"),
  "POST /api/clients/find": inOwnPlaces("customer_care", "view"),
  "GET /api/clients/{id}": inOwnPlaces("customer_care", "view"),
  "GET /api/clients/{id}/photos": inOwnPlaces("customer_care", "view"),
  "POST /api/clients/{id}/photos/view": inOwnPlaces("customer_care", "view"),
  "GET /api/clients/{id}/photos/{photo_id}": inOwnPlaces("customer_care", "view"),
  "GET /api/clients/{id}/consents": inOwnPlaces("customer_care", "view"),
  "GET /api/clients/{id}/export.html": inOwnPlaces("customer_care", "manage"),
  "GET /api/clients/{id}/pieces": inOwnPlaces("customer_care", "view"),
  "POST /api/clients/{id}/pieces/{code}/failure": inOwnPlaces("customer_care", "act"),
  "DELETE /api/clients/{id}/pieces/{code}/failure": inOwnPlaces("customer_care", "act"),
  "GET /api/clients/{id}/hair-profile": inOwnPlaces("customer_care", "view"),
  "GET /api/clients/{id}/notes": inOwnPlaces("customer_care", "view"),
  "POST /api/clients/{id}/notes": inOwnPlaces("customer_care", "act"),
  "POST /api/clients/{id}/notes/{note_id}/take-off": inOwnPlaces("customer_care", "act"),
  "GET /api/clients/{id}/alerts": inOwnPlaces("customer_care", "view"),
  "POST /api/clients/{id}/alerts": inOwnPlaces("customer_care", "act"),
  "POST /api/clients/{id}/alerts/{alert_id}/take-off": inOwnPlaces("customer_care", "act"),
  "POST /api/clients/{id}/hair-profile": inOwnPlaces("customer_care", "act"),
  "POST /api/clients/{id}/package": inOwnPlaces("customer_care", "act"),
  "GET /api/clients/{id}/stock-match": inOwnPlaces("customer_care", "view"),
  "GET /api/clients/{id}/custom-orders": inOwnPlaces("customer_care", "view"),
  "POST /api/clients/{id}/custom-orders": inOwnPlaces("customer_care", "act"),
  "POST /api/custom-orders/{id}/send-link": inOwnPlaces("customer_care", "act"),
  "POST /api/custom-orders/{id}/cancel": inOwnPlaces("customer_care", "act"),
  "POST /api/custom-orders/{id}/refund": inOwnPlaces("customer_care", "manage"),
  "POST /api/clients/{id}/address/suggestions": inOwnPlaces("customer_care", "act"),
  "POST /api/clients/{id}/address": inOwnPlaces("customer_care", "act"),
  "GET /api/grievances": inOwnPlaces("customer_care", "view"),
  "POST /api/grievances/{id}/resolve": inOwnPlaces("customer_care", "act"),
  "GET /api/number-changes": inOwnPlaces("customer_care", "view"),
  "POST /api/number-changes/{id}/decision": inOwnPlaces("customer_care", "act"),
  "GET /api/deletion-requests": inOwnPlaces("customer_care", "view"),
  "POST /api/deletion-requests/{id}/decision": inOwnPlaces("customer_care", "manage"),
  "POST /api/clients/{id}/erasure": inOwnPlaces("customer_care", "manage"),

  // Finance: payments, refunds, no-show charges and their disputes, credits, discount codes and prices. A day's money,
  // no-shows, disputes, credits and a code on a visit keep to the caller's cities. Codes and prices are the same in
  // every place: any place's View reads them, and changing them needs a national grant. Waiving a charge and refunding
  // a disputed one ask MANAGE inside their routes (WAIVING_A_NO_SHOW, REFUNDING_A_DISPUTE). The price book lists every
  // service with its prices, so reading it is Finance's; changing a service stays Admin's.
  "GET /api/payments": inOwnPlaces("finance", "view"),
  "GET /api/payments/ledger": inOwnPlaces("finance", "view"),
  "POST /api/payments/{id}/refund": inOwnPlaces("finance", "manage"),
  "GET /api/no-shows": inOwnPlaces("finance", "view"),
  "GET /api/no-shows/{id}/door-photo": inOwnPlaces("finance", "view"),
  "POST /api/no-shows/{id}/decision": inOwnPlaces("finance", "act"),
  "GET /api/no-shows/{id}/charge": inOwnPlaces("finance", "act"),
  "GET /api/no-shows/decided": inOwnPlaces("finance", "view"),
  "GET /api/no-shows/disputes": inOwnPlaces("finance", "view"),
  "POST /api/no-shows/disputes/{id}/ruling": inOwnPlaces("finance", "act"),
  "POST /api/clients/{id}/credits": inOwnPlaces("finance", "manage"),
  "GET /api/discount-codes": readFromAnyPlace("finance"),
  "GET /api/discount-code-uses": inOwnPlaces("finance", "view"),
  "POST /api/discount-codes": need("finance", "manage"),
  "POST /api/discount-codes/{id}/off": need("finance", "manage"),
  "POST /api/discount-codes/{id}/delete": need("finance", "manage"),
  "PATCH /api/discount-codes/{id}": need("finance", "manage"),
  "GET /api/technician-pay": inOwnPlaces("finance", "view"),
  "GET /api/technician-pay/statement": inOwnPlaces("finance", "view"),
  "POST /api/technician-pay/grades": need("finance", "manage"),
  "PATCH /api/technician-pay/grades/{id}": need("finance", "manage"),
  "POST /api/technician-pay/grades/{id}/delete": need("finance", "manage"),
  "POST /api/technician-pay/rates": inOwnPlaces("finance", "manage"),
  "POST /api/technician-pay/technicians/{id}": inOwnPlaces("finance", "manage"),
  // Every technician's pay at once, as payroll is run: national, as the grades are.
  "POST /api/technician-pay/send-to-payroll": need("finance", "manage"),
  // Partners are paid nationally, from the payout tool (docs/decisions/0124-partner-statements.md).
  "GET /api/partner-statements": need("finance", "view"),
  "POST /api/partner-statements/{id}/payouts": need("finance", "manage"),
  "POST /api/partner-statements/{id}/payouts/{month}/delete": need("finance", "manage"),
  "POST /api/visits/{id}/discount-code": inOwnPlaces("finance", "act"),
  "POST /api/visits/{id}/upi-payment": inOwnPlaces("finance", "act"),
  "POST /api/visits/{id}/discount-code/remove": inOwnPlaces("finance", "act"),
  // National Finance only until the route keeps to the caller's cities.
  "POST /api/payment-links/{id}/resend": need("finance", "act"),
  "GET /api/prices": readFromAnyPlace("finance"),
  "POST /api/prices": need("finance", "manage"),
  "POST /api/prices/correct": need("finance", "manage"),
  "POST /api/prices/withdraw": need("finance", "manage"),
  "GET /api/services": readFromAnyPlace("finance"),
  // What each hair system costs us, for the margin figures (docs/decisions/0152-standard-costs.md): national.
  "GET /api/standard-costs": need("finance", "view"),
  "POST /api/standard-costs": need("finance", "manage"),

  // Growth: referrals, the waitlist, and adding and launching a pincode, each kept to the caller's cities. The service
  // area lists every pincode we know, in every city, with how many wait in each, so it stays national.
  "GET /api/referrals/held": inOwnPlaces("growth", "view"),
  "GET /api/referral-channels": need("growth", "view"),
  // The Care inbox: one central team answers every city (docs/decisions/0129-the-care-inbox.md).
  "GET /api/conversations": inOwnPlaces("customer_care", "view"),
  "GET /api/conversations/{id}": inOwnPlaces("customer_care", "view"),
  "POST /api/conversations/{id}/replies": inOwnPlaces("customer_care", "act"),
  "POST /api/conversations/{id}/notes": inOwnPlaces("customer_care", "act"),
  "POST /api/conversations/{id}/close": inOwnPlaces("customer_care", "act"),
  "GET /api/conversations/{id}/report-photos": inOwnPlaces("customer_care", "view"),
  "GET /api/conversations/{id}/report-photos/{report_id}/{n}": inOwnPlaces("customer_care", "view"),
  "POST /api/conversations/{id}/city-matter": inOwnPlaces("customer_care", "act"),
  "POST /api/conversations/{id}/link": inOwnPlaces("customer_care", "act"),
  "POST /api/conversations/{id}/save": inOwnPlaces("customer_care", "act"),
  "GET /api/care-team": readFromAnyPlace("customer_care"),
  "POST /api/clients/{id}/care-person": need("customer_care", "manage"),
  "POST /api/care-team/days-off": need("customer_care", "manage"),
  "POST /api/care-team/leave": need("customer_care", "manage"),
  "POST /api/care-team/leave/{id}/delete": need("customer_care", "manage"),
  "POST /api/care-team/name": need("customer_care", "manage"),
  "POST /api/care-team/shift": need("customer_care", "act"),
  "POST /api/care-team/move-all": need("customer_care", "manage"),
  "GET /api/quick-replies": need("customer_care", "view"),
  "POST /api/clients/{id}/remedies": need("customer_care", "act"),
  "GET /api/remedies": need("customer_care", "view"),
  "GET /api/care-numbers": need("customer_care", "view"),
  // The unanswered-lead alert: the banner on every screen, and the phone that takes the pushes (ADR 0323).
  "GET /api/leads/waiting": need("customer_care", "view"),
  "POST /api/leads/alerts-phone": need("customer_care", "act"),
  "POST /api/remedies/{id}/approve": need("customer_care", "manage"),
  "POST /api/remedies/{id}/decline": need("customer_care", "manage"),
  "POST /api/quick-replies": need("customer_care", "manage"),
  "POST /api/quick-replies/{id}/retire": need("customer_care", "manage"),
  "PATCH /api/quick-replies/{id}": need("customer_care", "manage"),
  // The site's words and the WhatsApp messages (docs/decisions/0126-the-words-page.md).
  "GET /api/spend": need("growth", "view"),
  "GET /api/growth/acquisition": need("growth", "view"),
  "POST /api/spend": need("growth", "manage"),
  "POST /api/spend/import": need("growth", "manage"),
  // Campaign links and what clients tell ops of how they found us (docs/decisions/0288-attribution-and-conversions.md).
  "GET /api/campaign-links": need("growth", "view"),
  "POST /api/campaign-links": need("growth", "manage"),
  "POST /api/campaign-links/{id}/retire": need("growth", "manage"),
  "POST /api/leads/call": need("customer_care", "act"),
  "GET /api/clients/{id}/attribution": inOwnPlaces("customer_care", "view"),
  "POST /api/clients/{id}/heard-from": inOwnPlaces("customer_care", "act"),
  "POST /api/clients/{id}/lost": inOwnPlaces("customer_care", "act"),
  "POST /api/clients/{id}/stop-sharing": inOwnPlaces("customer_care", "manage"),
  "POST /api/spend/{id}/remove": need("growth", "manage"),
  "GET /api/words": need("growth", "view"),
  "GET /api/words/history": need("growth", "view"),
  "POST /api/words": need("growth", "manage"),
  "POST /api/words/publish": need("growth", "manage"),
  "POST /api/referral-channels": need("growth", "manage"),
  "PATCH /api/referral-channels/{id}": need("growth", "manage"),
  "POST /api/referral-channels/{id}/pause": need("growth", "manage"),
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
  "GET /api/settings": readFromAnyPlace("admin"),
  // Our cities (docs/decisions/0198-cities-as-data.md): Admin's, but for their prices and GST registrations, Finance's.
  "GET /api/cities": inOwnPlaces("admin", "view"),
  "POST /api/cities": need("admin", "manage"),
  "POST /api/zones": need("admin", "manage"),
  "PATCH /api/zones/{name}": need("admin", "manage"),
  "DELETE /api/zones/{name}": need("admin", "manage"),
  "PATCH /api/cities/{name}": need("admin", "manage"),
  "DELETE /api/cities/{name}": need("admin", "manage"),
  "PATCH /api/cities/{name}/rules/{rule}": need("admin", "manage"),
  "DELETE /api/cities/{name}/rules/{rule}": need("admin", "manage"),
  "POST /api/cities/{name}/prices": need("finance", "manage"),
  "DELETE /api/cities/{name}/prices/{item}/{tier}/{valid_from}": need("finance", "manage"),
  "POST /api/gst-registrations": need("finance", "manage"),
  "DELETE /api/gst-registrations/{state_code}": need("finance", "manage"),
  "POST /api/settings/{name}": need("admin", "manage"),
  "GET /api/qc-points": need("admin", "view"),
  "POST /api/qc-points": need("admin", "manage"),
  "PATCH /api/qc-points/{id}": need("admin", "manage"),
  "DELETE /api/qc-points/{id}": need("admin", "manage"),
  "GET /api/slot-times": readFromAnyPlace("admin"),
  "POST /api/slot-times": need("admin", "manage"),
  "DELETE /api/slot-times/{applies_from}": need("admin", "manage"),
  "GET /api/blackouts": inOwnPlaces("admin", "view"),
  "GET /api/blackouts/booked": need("admin", "manage"),
  "POST /api/blackouts": need("admin", "manage"),
  "POST /api/blackouts/remove": need("admin", "manage"),
  "GET /api/packages": readFromAnyPlace("finance"),
  "POST /api/packages": need("admin", "manage"),
  "PATCH /api/packages/{code}": need("admin", "manage"),
  "DELETE /api/packages/{code}": need("admin", "manage"),
  "POST /api/packages/order": need("admin", "manage"),
  "POST /api/packages/{code}/retire": need("admin", "manage"),
  "POST /api/packages/{code}/restore": need("admin", "manage"),
  "POST /api/services": need("admin", "manage"),
  "POST /api/services/{kind}/{tier}/name": need("admin", "manage"),
  "POST /api/services/{kind}/{tier}/description": need("admin", "manage"),
  "POST /api/services/{kind}/{tier}/length": need("admin", "manage"),
  "POST /api/services/{kind}/order": need("admin", "manage"),
  "POST /api/services/{kind}/{tier}/retire": need("admin", "manage"),
  "POST /api/services/{kind}/{tier}/restore": need("admin", "manage"),
  "GET /api/purchase-orders": need("operations", "view"),
  "POST /api/purchase-orders": need("operations", "act"),
  "POST /api/purchase-orders/letterhead": need("operations", "manage"),
  "POST /api/purchase-orders/{id}/approve": need("operations", "manage"),
  "POST /api/purchase-orders/{id}/send": need("operations", "act"),
  "POST /api/purchase-orders/{id}/cancel": need("operations", "manage"),
  "POST /api/purchase-orders/{id}/receipts": need("operations", "act"),
  "POST /api/purchase-orders/{id}/close": need("operations", "manage"),
  "GET /api/supplier-claims": need("operations", "view"),
  "POST /api/supplier-claims/{id}/send": need("operations", "act"),
  "POST /api/supplier-claims/{id}/withdraw": need("operations", "act"),
  "POST /api/supplier-claims/{id}/decide": need("operations", "manage"),
  "POST /api/returned-pieces/{id}/claim": need("operations", "act"),
  "POST /api/returned-pieces/{id}/write-off": need("operations", "act"),
  "POST /api/stock-photos": need("operations", "act"),
  "GET /api/stock-photos/{id}": need("operations", "view"),
  "GET /api/supplier-scorecard": need("operations", "view"),
  "GET /api/stock/forecast": need("operations", "view"),
  "GET /api/stock/forecast-accuracy": need("operations", "view"),
  "GET /api/supply-plan": need("operations", "view"),
  "GET /api/demand-events": need("operations", "view"),
  "POST /api/demand-events": need("operations", "manage"),
  "POST /api/demand-events/{id}/remove": need("operations", "manage"),
  "POST /api/supply-plan/draft": need("operations", "manage"),
  "POST /api/supply-plan/lines/{id}/approve": need("operations", "manage"),
  "POST /api/supply-plan/lines/{id}/reject": need("operations", "manage"),
  "GET /api/suppliers": need("admin", "view"),
  "POST /api/suppliers": need("admin", "manage"),
  "POST /api/suppliers/{id}": need("admin", "manage"),
  "POST /api/suppliers/{id}/retire": need("admin", "manage"),
  "POST /api/suppliers/{id}/restore": need("admin", "manage"),
  "POST /api/suppliers/{id}/items": need("admin", "manage"),
  "POST /api/suppliers/{id}/items/{code}/remove": need("admin", "manage"),
  "GET /api/consumables": need("admin", "view"),
  "POST /api/consumables": need("admin", "manage"),
  "POST /api/consumables/{code}": need("admin", "manage"),
  "POST /api/consumables/{code}/retire": need("admin", "manage"),
  "POST /api/consumables/{code}/delete": need("admin", "manage"),
  "POST /api/consumables/{code}/restore": need("admin", "manage"),
  "POST /api/hair-systems": need("admin", "manage"),
  "POST /api/service-usage": need("admin", "manage"),
  "GET /api/job-sheet": readFromAnyPlace("admin"),
  "POST /api/job-sheet/checklists/{visit_type}": need("admin", "manage"),
  "POST /api/job-sheet/partial-reasons": need("admin", "manage"),
  "POST /api/job-sheet/lost-reasons": need("admin", "manage"),
  "POST /api/job-sheet/not-fitted-reasons": need("admin", "manage"),
  "POST /api/job-sheet/failure-reasons": need("admin", "manage"),
  "GET /api/storage": need("admin", "view"),
  "GET /api/staff": inOwnPlaces("admin", "view"),
  // The audit log: what everyone did, everywhere, so a national grant (src/routes/ops/activity.ts).
  "GET /api/activity": need("admin", "view"),
  // A month's targets, city by city (docs/decisions/0154-targets-and-reporting-access.md).
  "GET /api/targets": need("admin", "view"),
  "GET /api/targets/progress": need("admin", "view"),
  "POST /api/targets": need("admin", "manage"),
  "POST /api/targets/remove": need("admin", "manage"),
  "POST /api/staff": inOwnPlaces("admin", "manage"),
  "POST /api/staff/delete": inOwnPlaces("admin", "manage"),
  "POST /api/staff/enforcement": need("admin", "manage"),
  "POST /api/staff/service-tokens": need("admin", "manage"),
  "POST /api/staff/service-tokens/remove": need("admin", "manage"),
  // Roles (docs/decisions/0335-roles.md): read where Admin VIEW reaches; given and taken where Admin MANAGE reaches the
  // role's place, and the business's own shaped by a national Admin, each asked again inside its route.
  "GET /api/roles": inOwnPlaces("admin", "view"),
  "POST /api/roles": need("admin", "manage"),
  "PATCH /api/roles/{id}": need("admin", "manage"),
  "DELETE /api/roles/{id}": need("admin", "manage"),
  "POST /api/staff/roles": inOwnPlaces("admin", "manage"),
  "POST /api/staff/roles/take": inOwnPlaces("admin", "manage"),
  "GET /api/access/proposal": need("admin", "manage"),
  "POST /api/access/roles": need("admin", "manage"),
};

/** Waiving a no-show's charge gives money back, so it asks more than charging it does, in the case's city. */
export const WAIVING_A_NO_SHOW: RouteNeed = { ...inOwnPlaces("finance", "manage"), area: "money" };
/** Refunding a disputed charge, where upholding it keeps the money, in the dispute's city. */
export const REFUNDING_A_DISPUTE: RouteNeed = { ...inOwnPlaces("finance", "manage"), area: "money" };
/** A technician with no city is seen only nationally, so leaving them without one asks Operations MANAGE nationally. */
export const GIVING_NO_CITY: RouteNeed = { ...need("operations", "manage"), area: "dispatch" };

/** What seeing a group of tasks, or taking a task of it, asks: the board keeps each task to the caller's cities. */
export const taskNeed = (group: TaskGroup, level: Level): RouteNeed => ({
  ...inOwnPlaces(TASK_DEPARTMENTS[group], level),
  area: TASK_AREAS[group],
});

/**
 * What seeing a kind of alert, or acting on one, asks: the department its kind belongs to (src/policy/alerts.ts),
 * nationally, since an alert names no city.
 */
export const alertNeed = (kind: string, level: Level): RouteNeed => ({
  ...need(alertDepartment(kind), level),
  area: alertArea(kind),
});

/** What marking a kind of alert done asks: Act in its department, or Manage where done records an erasure. */
export const markDoneNeed = (kind: string): RouteNeed => alertNeed(kind, markDoneLevel(kind));

/** Whether the caller's grants reach what a route asks: over any place if it keeps to their own, nationally if not. */
export function callerMeetsNeed(caller: Caller, need: RouteNeed, zoneOf: ZoneOfCity): boolean {
  const where = need.ownPlaces === true ? "anywhere" : NATIONAL;
  const departments = need.department === OWN_DEPARTMENTS ? DEPARTMENTS : [need.department];
  return departments.some((department) => can({ caller, department, level: need.level, where, zoneOf }));
}

/** A route's area under roles (./route-areas.ts): its own; any, for one kept to each caller's areas; a rule's. */
function areaOfRoute(route: string): RouteNeed["area"] {
  const area = ROUTE_AREAS[route];
  if (area === OWN_AREAS) return AREAS;
  return area === BY_RULE ? [...new Set(Object.values(SETTING_AREAS))] : area;
}

/** What a route asks, by its key, "GET /api/tasks", with the area roles ask it in. */
export function routeNeed(route: string): RouteNeed | typeof SIGNED_IN | undefined {
  const need = ROUTE_NEEDS[route];
  return need === undefined || need === SIGNED_IN ? need : { ...need, area: areaOfRoute(route) };
}

/** Every route ROUTE_NEEDS lists, as "GET /api/tasks". */
export const ROUTES: readonly string[] = Object.keys(ROUTE_NEEDS);

/** The routes a caller's grants let their calls through, as "GET /api/tasks": every one while not enforced. */
export function routesOpenTo(caller: Caller, enforced: boolean, zoneOf: ZoneOfCity): string[] {
  const goesAhead = (need: RouteNeed | typeof SIGNED_IN): boolean =>
    !enforced || need === SIGNED_IN || callerMeetsNeed(caller, need, zoneOf);
  return Object.entries(ROUTE_NEEDS)
    .filter(([, need]) => goesAhead(need))
    .map(([route]) => route);
}

/** Hono answers HEAD with the GET route, so HEAD asks what GET asks. */
function listedMethod(method: string): string {
  const upper = method.toUpperCase();
  return upper === "HEAD" ? "GET" : upper;
}

/** What a route asks, from its method and Hono's path, "/api/clients/:id"; undefined for a route not listed. */
export function needOf(method: string, honoPath: string): RouteNeed | typeof SIGNED_IN | undefined {
  const key = `${listedMethod(method)} ${honoPath.replace(/:(\w+)/g, "{$1}")}`;
  return Object.hasOwn(ROUTE_NEEDS, key) ? routeNeed(key) : undefined;
}

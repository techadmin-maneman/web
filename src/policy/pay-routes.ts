// What the routes of technician pay ask of their caller (./console-routes.ts;
// docs/decisions/0122-technician-pay-per-visit.md).

import { inOwnPlaces, need, type RouteNeed } from "./route-need.ts";

export const PAY_ROUTES: Readonly<Record<string, RouteNeed>> = {
  "GET /api/technician-pay": inOwnPlaces("money", "view"),
  "GET /api/technician-pay/statement": inOwnPlaces("money", "view"),
  "POST /api/technician-pay/grades": need("money", "manage"),
  "PATCH /api/technician-pay/grades/{id}": need("money", "manage"),
  "POST /api/technician-pay/grades/{id}/delete": need("money", "manage"),
  "POST /api/technician-pay/rates": inOwnPlaces("money", "manage"),
  "POST /api/technician-pay/technicians/{id}": inOwnPlaces("money", "manage"),
  // Every technician's pay at once, as payroll is run: national, as the grades are.
  "GET /api/technician-pay/payroll": need("money", "manage"),
  "POST /api/technician-pay/send-to-payroll": need("money", "manage"),
};

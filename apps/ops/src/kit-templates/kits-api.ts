// Kits' calls to mm-api: the templates, and what a technician is sent, asks for and did not receive. Each is the
// console's client's (../api.ts), one function a route, so a call is found, and changed, in one place.

import type { Sent, Success } from "@maneman/web-kit/api";
import { client } from "../api.ts";
import type { paths } from "../api-schema.ts";

export type Kits = Success<paths["/api/kit-templates"]["get"]>;
export type KitTemplate = Kits["templates"][number];
export type KitItem = Kits["items"][number];
export type TechnicianItems = Success<paths["/api/technicians/{id}/kit"]["get"]>;
type Delivery = Sent<paths["/api/technicians/{id}/kit/deliveries"]["post"]>;
type Template = Sent<paths["/api/kit-templates"]["post"]>;

export const kitsApi = {
  templates: () => client.get("/api/kit-templates"),
  addTemplate: (body: Template) => client.post("/api/kit-templates", { body }),
  /** Its name and all of its lines. */
  changeTemplate: (id: string, body: Template) => client.patch("/api/kit-templates/{id}", { path: { id }, body }),
  deleteTemplate: (id: string) => client.delete("/api/kit-templates/{id}", { path: { id } }),
  technician: (id: string) => client.get("/api/technicians/{id}/kit", { path: { id } }),
  /** Their kit, once, or items after. Sent again under the same ID, it is sent once. */
  send: (id: string, body: Delivery) => client.post("/api/technicians/{id}/kit/deliveries", { path: { id }, body }),
  /** Lets go the key a sending under this ID went by, so the API is asked afresh whether it went. */
  letGo: (id: string, sending: string) => {
    client.letGo(`/api/technicians/${id}/kit/deliveries`, { id: sending });
  },
  decline: (id: string, request: string, reason: string) =>
    client.post("/api/technicians/{id}/kit/requests/{request}/decline", { path: { id, request }, body: { reason } }),
  settle: (id: string, transfer: string, outcome: "back" | "lost") =>
    client.post("/api/technicians/{id}/kit/not-received/{transfer}", { path: { id, transfer }, body: { outcome } }),
};

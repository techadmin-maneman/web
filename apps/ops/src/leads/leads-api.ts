// Leads' calls to mm-api: the list, one lead with what has passed between us, a contact logged, and the lead moved to
// another of the team. Marking one lost and reopening it are the client's page's (../clients/clients-api.ts).

import type { Sent, Success } from "@maneman/web-kit/api";
import { client } from "../api.ts";
import type { components, paths } from "../api-schema.ts";

export type Lead = components["schemas"]["Lead"];
export type LeadChoices = components["schemas"]["LeadChoices"];
export type LeadLogItem = components["schemas"]["LeadLogItem"];
export type LostLead = components["schemas"]["LostLead"];
export type LeadsFound = Success<paths["/api/leads/find"]["post"]>;
export type LeadRecord = Success<paths["/api/leads/{id}"]["get"]>;
export type LeadFind = Sent<paths["/api/leads/find"]["post"]>;
export type LeadContact = Sent<paths["/api/leads/{id}/contacts"]["post"]>;

export const leadsApi = {
  /** A read, sent in a body so that a name or a number stays out of the URL. */
  find: (body: LeadFind) => client.post("/api/leads/find", { body, looks: true }),
  lead: (id: string) => client.get("/api/leads/{id}", { path: { id } }),
  logContact: (id: string, body: LeadContact) => client.post("/api/leads/{id}/contacts", { path: { id }, body }),
  moveTo: (id: string, email: string) => client.post("/api/leads/{id}/owner", { path: { id }, body: { email } }),
};

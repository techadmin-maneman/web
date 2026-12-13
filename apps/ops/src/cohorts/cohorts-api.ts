// The Cohorts page's calls (docs/posthog/DESIGN.md), made with the console's client (../api.ts): the PostHog cohorts',
// and those of the people who have not booked yet (docs/decisions/0391-cohorts-before-a-booking.md).

import type { Success } from "@maneman/web-kit/api";
import { client } from "../api.ts";
import type { CohortTemplate, LeadTemplate } from "@rules/config/message-templates.ts";
import type { LeadGroupId, MessagedLeadGroupId } from "@rules/policy/lead-groups.ts";
import type { components, paths } from "../api-schema.ts";

type Cohorts = Success<paths["/api/cohorts"]["get"]>;
export type Cohort = Cohorts["cohorts"][number];
type CohortPage = Success<paths["/api/cohorts/{id}"]["get"]>;
export type CohortMember = CohortPage["members"][number];
export type CohortSendResult = components["schemas"]["CohortSendResult"];
export type CohortCall = components["schemas"]["CohortCalls"]["calls"][number];
export type LeadGroupList = components["schemas"]["LeadGroups"];
export type LeadGroup = LeadGroupList["groups"][number];
export type Lead = components["schemas"]["LeadGroupPage"]["leads"][number];

export const cohortsApi = {
  list: () => client.get("/api/cohorts"),
  members: (id: number) => client.get("/api/cohorts/{id}", { path: { id } }),
  /** Without confirm, who the template would reach; with it, the send (ADR 0367). */
  send: (id: number, template: CohortTemplate, confirm: boolean) =>
    client.post("/api/cohorts/{id}/sends", { path: { id }, body: { template, confirm } }),
  calls: (id: number) => client.get("/api/cohorts/{id}/calls", { path: { id } }),
};

export const leadGroupsApi = {
  list: () => client.get("/api/lead-groups"),
  leads: (id: LeadGroupId) => client.get("/api/lead-groups/{id}", { path: { id } }),
  /** Without confirm, who the template would reach; with it, the send. */
  send: (id: MessagedLeadGroupId, template: LeadTemplate, confirm: boolean) =>
    client.post("/api/lead-groups/{id}/sends", { path: { id }, body: { template, confirm } }),
  calls: (id: LeadGroupId) => client.get("/api/lead-groups/{id}/calls", { path: { id } }),
};

/** What either kind of cohort's send and call list answer. */
export type CohortSendAnswer = Awaited<ReturnType<typeof cohortsApi.send | typeof leadGroupsApi.send>>;
export type CohortCallsAnswer = Awaited<ReturnType<typeof cohortsApi.calls | typeof leadGroupsApi.calls>>;

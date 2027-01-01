// The Cohorts page's calls (docs/posthog/DESIGN.md), made with the console's client (../api.ts): the PostHog cohorts',
// and those of the people who reached us, by how far they got (docs/decisions/0391-cohorts-before-a-booking.md). Each
// asks for the people who joined in the days the page shows.

import type { DayRange } from "@maneman/ui/calendar-days";
import { urlOf, type Sent, type Success } from "@maneman/web-kit/api";
import { client } from "../api.ts";
import type { CohortTemplate, LeadTemplate } from "@rules/config/message-templates.ts";
import type { LeadGroupId, MessagedLeadGroupId, NOT_CONTACTED } from "@rules/policy/lead-groups.ts";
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

/** Whom a message goes to, and whether it is sent or only counted. */
export type CohortSendAsked = Pick<Sent<paths["/api/cohorts/{id}/sends"]["post"]>, "confirm" | "whom" | "among">;

/** The days asked for, an end left open left out. */
const joinedIn = ({ from, to }: DayRange) => ({
  ...(from === "" ? {} : { joined_from: from }),
  ...(to === "" ? {} : { joined_to: to }),
});

/** What tells one send from another of the same cohort. */
export type CohortSendOf = Pick<CohortSendAsked, "whom"> & { readonly template: CohortTemplate };

export const cohortsApi = {
  list: (joined: DayRange) => client.get("/api/cohorts", { query: joinedIn(joined) }),
  members: (id: number, joined: DayRange) => client.get("/api/cohorts/{id}", { path: { id }, query: joinedIn(joined) }),
  /** Without confirm, who the template would reach; with it, the send (ADR 0367). */
  send: (id: number, joined: DayRange, template: CohortTemplate, asked: CohortSendAsked) =>
    client.post("/api/cohorts/{id}/sends", { path: { id }, body: { template, ...asked, ...joinedIn(joined) } }),
  /** Once those it reaches have changed, the same send is a new one, though the answer to the last was lost. */
  letSendGo: (id: number, { template, whom }: CohortSendOf) => {
    client.letGo(urlOf("/api/cohorts/{id}/sends", { id }, undefined), { template, whom, confirm: true });
  },
  calls: (id: number, joined: DayRange) =>
    client.get("/api/cohorts/{id}/calls", { path: { id }, query: joinedIn(joined) }),
};

export const leadGroupsApi = {
  list: (joined: DayRange) => client.get("/api/lead-groups", { query: joinedIn(joined) }),
  leads: (id: LeadGroupId | typeof NOT_CONTACTED, joined: DayRange) =>
    client.get("/api/lead-groups/{id}", { path: { id }, query: joinedIn(joined) }),
  /** Without confirm, who the template would reach; with it, the send. */
  send: (
    id: MessagedLeadGroupId | typeof NOT_CONTACTED,
    joined: DayRange,
    template: LeadTemplate,
    asked: CohortSendAsked,
  ) => client.post("/api/lead-groups/{id}/sends", { path: { id }, body: { template, ...asked, ...joinedIn(joined) } }),
  letSendGo: (id: MessagedLeadGroupId | typeof NOT_CONTACTED, { template, whom }: CohortSendOf) => {
    client.letGo(urlOf("/api/lead-groups/{id}/sends", { id }, undefined), { template, whom, confirm: true });
  },
  calls: (id: LeadGroupId | typeof NOT_CONTACTED, joined: DayRange) =>
    client.get("/api/lead-groups/{id}/calls", { path: { id }, query: joinedIn(joined) }),
};

/** What either kind of cohort's send and call list answer. */
export type CohortSendAnswer = Awaited<ReturnType<typeof cohortsApi.send | typeof leadGroupsApi.send>>;
export type CohortCallsAnswer = Awaited<ReturnType<typeof cohortsApi.calls | typeof leadGroupsApi.calls>>;

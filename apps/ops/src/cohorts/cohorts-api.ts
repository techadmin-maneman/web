// The Cohorts page's calls (docs/posthog/DESIGN.md), made with the console's client (../api.ts).

import type { Success } from "@maneman/web-kit/api";
import { client } from "../api.ts";
import type { CohortTemplate } from "@rules/config/message-templates.ts";
import type { components, paths } from "../api-schema.ts";

type Cohorts = Success<paths["/api/cohorts"]["get"]>;
export type Cohort = Cohorts["cohorts"][number];
type CohortPage = Success<paths["/api/cohorts/{id}"]["get"]>;
export type CohortMember = CohortPage["members"][number];
export type CohortSendResult = components["schemas"]["CohortSendResult"];
export type CohortCall = components["schemas"]["CohortCalls"]["calls"][number];

export const cohortsApi = {
  list: () => client.get("/api/cohorts"),
  members: (id: number) => client.get("/api/cohorts/{id}", { path: { id } }),
  /** Without confirm, who the template would reach; with it, the send (ADR 0367). */
  send: (id: number, template: CohortTemplate, confirm: boolean) =>
    client.post("/api/cohorts/{id}/sends", { path: { id }, body: { template, confirm } }),
  calls: (id: number) => client.get("/api/cohorts/{id}/calls", { path: { id } }),
};

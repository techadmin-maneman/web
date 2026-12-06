// The Cohorts page's calls (docs/posthog/DESIGN.md), made with the console's client (../api.ts).

import type { Success } from "@maneman/web-kit/api";
import { client } from "../api.ts";
import type { paths } from "../api-schema.ts";

type Cohorts = Success<paths["/api/cohorts"]["get"]>;
export type Cohort = Cohorts["cohorts"][number];
type CohortPage = Success<paths["/api/cohorts/{id}"]["get"]>;
export type CohortMember = CohortPage["members"][number];

export const cohortsApi = {
  list: () => client.get("/api/cohorts"),
  members: (id: number) => client.get("/api/cohorts/{id}", { path: { id } }),
};

// The flows' calls to mm-api, each the console's client's (../api.ts).

import type { Success } from "@maneman/web-kit/api";
import type { paths } from "../api-schema.ts";
import { client } from "../api.ts";

export type FlowSummary = Success<paths["/api/flows"]["get"]>["flows"][number];
export type Flow = Success<paths["/api/flows/{id}"]["get"]>["flow"];

export const flowsApi = {
  flows: () => client.get("/api/flows"),
  flow: (id: string) => client.get("/api/flows/{id}", { path: { id } }),
};

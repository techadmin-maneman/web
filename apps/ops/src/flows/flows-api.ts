// The flows' calls to mm-api, each the console's client's (../api.ts).

import type { Sent, Success } from "@maneman/web-kit/api";
import type { FlowDefinition } from "@rules/policy/flows.ts";
import type { paths } from "../api-schema.ts";
import { client } from "../api.ts";

export type FlowSummary = Success<paths["/api/flows"]["get"]>["flows"][number];

export const flowsApi = {
  flows: () => client.get("/api/flows"),
  flow: (id: string) => client.get("/api/flows/{id}", { path: { id } }),
  add: (flow: Sent<paths["/api/flows"]["post"]>) => client.post("/api/flows", { body: flow }),
  copy: (id: string, as: Sent<paths["/api/flows/{id}/copy"]["post"]>) =>
    client.post("/api/flows/{id}/copy", { path: { id }, body: as }),
  // Each names the flow it was made from, so that one made from an older one is refused.
  keep: (id: string, based_on: string, definition: FlowDefinition) =>
    client.post("/api/flows/{id}/draft", { path: { id }, body: { based_on, definition } }),
  discard: (id: string, based_on: string) =>
    client.post("/api/flows/{id}/discard", { path: { id }, body: { based_on } }),
  publish: (id: string, as: Sent<paths["/api/flows/{id}/publish"]["post"]>) =>
    client.post("/api/flows/{id}/publish", { path: { id }, body: as }),
  turn: (id: string, to: Sent<paths["/api/flows/{id}/switch"]["post"]>) =>
    client.post("/api/flows/{id}/switch", { path: { id }, body: to }),
  rename: (id: string, to: Sent<paths["/api/flows/{id}/rename"]["post"]>) =>
    client.post("/api/flows/{id}/rename", { path: { id }, body: to }),
  remove: (id: string) => client.delete("/api/flows/{id}", { path: { id } }),
};

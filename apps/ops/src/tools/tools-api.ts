// Tools' calls to mm-api: every tool, one's history, and each added, changed, moved, lost, found or retired. Each is the
// console's client's (../api.ts), one function a route, so a call is found, and changed, in one place.

import type { Sent, Success } from "@maneman/web-kit/api";
import { client } from "../api.ts";
import type { paths } from "../api-schema.ts";

export type Tools = Success<paths["/api/tools"]["get"]>;
export type Tool = Tools["tools"][number];
export type ToolRecord = Success<paths["/api/tools/{id}"]["get"]>;

export const toolsApi = {
  tools: () => client.get("/api/tools"),
  tool: (id: string) => client.get("/api/tools/{id}", { path: { id } }),
  addTools: (body: Sent<paths["/api/tools"]["post"]>) => client.post("/api/tools", { body }),
  changeTool: (id: string, body: Sent<paths["/api/tools/{id}"]["patch"]>) =>
    client.patch("/api/tools/{id}", { path: { id }, body }),
  /** To a technician it is sent, and theirs once they receive it; anywhere else it moves at once. */
  moveTool: (id: string, body: Sent<paths["/api/tools/{id}/move"]["post"]>) =>
    client.post("/api/tools/{id}/move", { path: { id }, body }),
  loseTool: (id: string, note: string) => client.post("/api/tools/{id}/lost", { path: { id }, body: { note } }),
  findTool: (id: string) => client.post("/api/tools/{id}/found", { path: { id } }),
  retireTool: (id: string, note: string) => client.post("/api/tools/{id}/retire", { path: { id }, body: { note } }),
};

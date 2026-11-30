// Roles' calls to mm-api: the book of roles, one of the business's own added, changed or deleted, and a role given to
// a member of staff or taken back. Each is the console's client's (../api.ts), one function a route.

import { client, type RoleGive, type RoleSave } from "../api.ts";

export const rolesApi = {
  /** The roles, built-in and the business's own, and those held at the caller's own places. */
  roles: () => client.get("/api/roles"),
  addRole: (role: RoleSave) => client.post("/api/roles", { body: role }),
  changeRole: (id: string, role: RoleSave) => client.patch("/api/roles/{id}", { path: { id }, body: role }),
  /** Confirmed once the holders were named: one somebody holds is then taken back from them, and otherwise refused. */
  deleteRole: (id: string, confirmed: boolean) =>
    client.delete("/api/roles/{id}", { path: { id }, query: { confirm: confirmed ? "true" : "false" } }),
  giveRole: (given: RoleGive) => client.post("/api/staff/roles", { body: given }),
  takeRole: (id: number) => client.post("/api/staff/roles/take", { body: { id } }),
};

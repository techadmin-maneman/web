// Staff's calls to mm-api: the Staff list, a person saved or deleted, whether the list is enforced, and the service
// tokens. Each is the console's client's (../api.ts), one function a route, so a call is found, and changed, in one
// place.

import { client, type StaffSave, type StaffTokenAdd } from "../api.ts";

export const staffApi = {
  /** The Staff list, narrowed to the places the caller may see. */
  staff: () => client.get("/api/staff"),
  /** A person added with their first role, or switched on or off. */
  saveStaff: (person: StaffSave) => client.post("/api/staff", { body: person }),
  /** The mobile their tests go to, or none. */
  saveMobile: (email: string, mobile: string | null) => client.post("/api/staff/mobile", { body: { email, mobile } }),
  deleteStaff: (email: string) => client.post("/api/staff/delete", { body: { email } }),
  setEnforcement: (on: boolean) => client.post("/api/staff/enforcement", { body: { on } }),
  addServiceToken: (token: StaffTokenAdd) => client.post("/api/staff/service-tokens", { body: token }),
  removeServiceToken: (clientId: string) =>
    client.post("/api/staff/service-tokens/remove", { body: { client_id: clientId } }),
};

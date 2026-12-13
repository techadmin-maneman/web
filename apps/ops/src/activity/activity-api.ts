// Activity's calls to mm-api: the audit log, narrowed and a page at a time, and the members of staff in it. Each is the
// console's client's (../api.ts), one function a route, so a call is found, and changed, in one place.

import { client, type ActivityAsked } from "../api.ts";

export const activityApi = {
  /** A page of the audit log, newest first, as `asked` narrows it. */
  activity: (asked: ActivityAsked) => client.get("/api/activity", { query: asked }),
  /** The members of staff in the log, by e-mail. */
  staff: () => client.get("/api/activity/staff"),
};

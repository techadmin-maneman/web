// The way back (docs/prompts/tech-redesign.md, "Information architecture"). The arrow and the phone's own Back land on one
// page: the one the technician came from. A visit's steps are a page each, so the pages inside a visit go back to their
// parent, and the job's card out of the visit: a plain step back would open a step, whose own arrow opens the plan again.
// A card opened from Schedule still remembers the day it was opened on, for a visit walked through since.

import { back, leaveFor } from "@maneman/ui/router";
import { routeOf } from "../route.ts";

let last = "/";
const from = new Map<string, string>();

/** Notes the page shown; the same page again changes nothing. */
export function notePage(path: string): void {
  if (path === last) return;
  const route = routeOf(path);
  if (route.page === "job" && !last.startsWith(`/jobs/${route.id}`)) {
    from.set(route.id, last.startsWith("/week") ? last : "/");
  }
  last = path;
}

/** Leaves a page for the one it was opened from; one inside a visit, for its parent there. */
export function leaveTo(parent: string): void {
  if (parent.startsWith("/jobs/")) leaveFor(parent);
  else back(parent);
}

/** Leaves a job's card for the page it was opened from, and never for a page of its own visit. */
export function leaveJob(id: string): void {
  back(from.get(id) ?? "/", `/jobs/${id}/`);
}

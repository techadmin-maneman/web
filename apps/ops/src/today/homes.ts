// The one home Today opens for a person (ADR 0227, ADR 0238), from their roles as whoami gives them: a person whose
// every role is given in one city has the City head's; else the first of Dispatch, Clients & Care and Money their roles
// reach at Act or more opens Dispatch, Care or Finance. Anyone else, as Growth or Viewer, has Dispatch; so does everyone
// while the Staff list is not enforced.

import type { Tasks, Whoami } from "../api.ts";

export type Home = "dispatch" | "care" | "city" | "finance";

type Staff = Whoami["staff"];
type Group = Tasks["groups"][number]["group"];

/** One city a person's roles are all given in; null where any reaches further, or there are none. */
function oneCity(staff: Staff): string | null {
  const places = new Set(staff.roles.map((role) => (role.geography === "city" ? role.place : null)));
  const [only = null] = places;
  return places.size === 1 ? only : null;
}

/** The areas whose work opens a home, in the order they are asked, each with its home. */
const WORK_HOMES = [
  ["dispatch", "dispatch"],
  ["clients_care", "care"],
  ["money", "finance"],
] as const;

/** The person's home. */
export function homeOf(staff: Staff): Home {
  if (!staff.enforced || staff.roles.length === 0) return "dispatch";
  if (oneCity(staff) !== null) return "city";
  const works = (area: (typeof WORK_HOMES)[number][0]) =>
    staff.roles.some((role) => role.levels[area] === "act" || role.levels[area] === "manage");
  return WORK_HOMES.find(([area]) => works(area))?.[1] ?? "dispatch";
}

/** How many the board holds of a group of tasks. */
export const countOf = (board: Tasks, group: Group): number =>
  board.groups.find((each) => each.group === group)?.count ?? 0;

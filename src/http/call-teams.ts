// Whose calls a caller may read or review (docs/decisions/0465-calls-reviewed.md): those of each team's kinds, in the
// places their role in that team reaches. Growth in one city and Care everywhere is two reaches, never one.

import type { Context } from "hono";
import type { TeamSeen } from "../domain/calls/calls-counted.ts";
import { reachBinding } from "../domain/clients/places.ts";
import { narrowedTo, type PlacesReached } from "../policy/access.ts";
import { callsOf, TEAMS, type Team } from "../policy/call-kinds.ts";
import type { AppEnv } from "./context.ts";
import { reachOf } from "./staff-access.ts";

interface Reach {
  readonly team: Team;
  readonly places: PlacesReached;
}
const isSome = ({ places }: Reach): boolean => places.kind === "everywhere" || places.cities.size > 0;
const reachesAt = async (c: Context<AppEnv>, level: "view" | "act"): Promise<Reach[]> => {
  const all = TEAMS.map(async (team) => ({ team, places: await reachOf(c, callsOf(team, level)) }));
  return (await Promise.all(all)).filter(isSome);
};
const asSeen = ({ team, places }: Reach, city?: string): TeamSeen => ({
  team,
  cities: reachBinding(narrowedTo(places, city)),
});

/** The teams whose calls the caller may review, each with its cities. */
export const teamsReviewed = async (c: Context<AppEnv>): Promise<readonly TeamSeen[]> =>
  (await reachesAt(c, "act")).map((reach) => asSeen(reach));

/**
 * The teams whose calls the caller may read, in one city alone where it is asked. Whoever reviews for a team reads that
 * team's and no other's, though Growth sees Care's clients; whoever reviews for none reads what they may look at.
 */
export async function teamsRead(c: Context<AppEnv>, city?: string): Promise<readonly TeamSeen[]> {
  const [looks, reviews] = await Promise.all([reachesAt(c, "view"), reachesAt(c, "act")]);
  const own = new Set(reviews.map(({ team }) => team));
  return looks.filter(({ team }) => own.size === 0 || own.has(team)).map((reach) => asSeen(reach, city));
}

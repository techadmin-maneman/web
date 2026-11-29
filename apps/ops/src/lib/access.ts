// Who is signed in, and what they may do. The API keeps the rules and says which calls go ahead for them; the console
// leaves out the sections and the buttons that would be refused. Asked once per load of the console.

import { useLoad } from "@maneman/ui/useLoad";
import { useMemo } from "react";
import { NATIONAL, type Caller, type CallerAccess, type Grant, type Place } from "@rules/policy/access.ts";
import type { RouteNeed } from "@rules/policy/console-routes.ts";
import { meetsNeed, runsAccess } from "@rules/policy/decide.ts";
import { api, type Answer, type StaffGrant, type Whoami } from "../api.ts";
import type { paths } from "../api-schema.ts";
import { areaReached, ROLES_DECIDE, type MayCall } from "../route.ts";
import { AREAS } from "@rules/policy/areas.ts";
import { rolesAllow } from "@rules/policy/roles.ts";

/** The choices inside a call that ask more than the call does, as the API asks them. */
export {
  alertNeed,
  GIVING_NO_CITY,
  markDoneNeed,
  REFUNDING_A_DISPUTE,
  taskNeed,
  WAIVING_A_NO_SHOW,
} from "@rules/policy/console-routes.ts";

let asked: Promise<Answer<Whoami>> | null = null;
let answered: Whoami | null = null;

/** The one answer for this load of the console; a failed one is asked again on the next page. */
export function whoami(): Promise<Answer<Whoami>> {
  asked ??= api.whoami().then((answer) => {
    if (answer.ok) answered = answer.body;
    else asked = null;
    return answer;
  });
  return asked;
}

/** The answer in hand, so a new page does not show what it should not while it is asked again. */
function useStaff(): Whoami["staff"] | undefined {
  const [loaded] = useLoad(whoami);
  return loaded.state === "loaded" ? loaded.value.staff : answered?.staff;
}

/**
 * Whether whoami has answered for this load, or failed. Until then access is everything, so a read only some may make,
 * one that starts by itself, waits for it rather than be refused; where it failed, the read goes ahead as before.
 */
export function useAccessSettled(): boolean {
  const [loaded] = useLoad(whoami);
  return loaded.state !== "loading" || answered !== null;
}

export function useMayCall(): MayCall {
  const staff = useStaff();
  return useMemo(() => {
    if (staff === undefined) return null;
    const calls = new Set(staff.may_call);
    const access = callerOf(staff);
    if (staff.enforced && access.roles !== undefined) {
      calls.add(ROLES_DECIDE);
      const roles = access.roles;
      for (const area of AREAS) {
        if (rolesAllow(roles, { area, level: "view", where: "anywhere", zoneOf: NO_ZONES }))
          calls.add(areaReached(area));
      }
    }
    return calls;
  }, [staff]);
}

type Method = "get" | "put" | "post" | "patch" | "delete";

/** A call to the API as its document names it: "POST /api/grievances/{id}/resolve". */
export type OpsCall = {
  [Path in keyof paths]: {
    [Verb in Method]: paths[Path][Verb] extends undefined ? never : `${Uppercase<Verb>} ${Path}`;
  }[Method];
}[keyof paths];

export interface Access {
  /** Whether the call goes ahead for them. */
  readonly mayCall: (call: OpsCall) => boolean;
  /** Whether their grants reach what a choice inside a call asks, as waiving a no-show's charge does. */
  readonly reaches: (need: RouteNeed) => boolean;
}

/** Until the API has said, and while the Staff list is not enforced: the API still refuses what it must. */
const EVERYTHING: Access = { mayCall: () => true, reaches: () => true };

/** Every need is asked nationally or anywhere, where no city's zone is looked up. */
const NO_ZONES: ReadonlyMap<string, string> = new Map();

function placeOf(grant: Pick<StaffGrant, "geography" | "place">): Place {
  if (grant.geography === "national" || grant.place === null) return NATIONAL;
  return { geography: grant.geography, name: grant.place };
}

const grantOf = (grant: StaffGrant): Grant => ({
  department: grant.department,
  level: grant.level,
  place: placeOf(grant),
});

/** The caller as the API judges them: by their grants, or, once roles decide, by the roles whoami names. */
function callerOf(staff: Whoami["staff"]): CallerAccess {
  const caller: Caller = { kind: "person", active: staff.listed, grants: staff.grants.map(grantOf) };
  const roles = staff.roles.map((role) => ({ levels: role.levels, place: placeOf(role) }));
  return { enforced: staff.enforced, caller, zoneOf: NO_ZONES, ...(staff.model === "roles" ? { roles } : {}) };
}

/** What whoami's answer lets them do: everything while the Staff list is not enforced, as the API lets it. */
export function accessOf(staff: Whoami["staff"]): Access {
  if (!staff.enforced) return EVERYTHING;
  const open = new Set<string>(staff.may_call);
  const access = callerOf(staff);
  return {
    mayCall: (call) => open.has(call),
    reaches: (need) => meetsNeed(access, need),
  };
}

/** What the person signed in may do: the calls the API lets through for them, and what their grants reach. */
export function useAccess(): Access {
  const staff = useStaff();
  return useMemo(() => (staff === undefined ? EVERYTHING : accessOf(staff)), [staff]);
}

/**
 * Whether they run access, as the API asks it even while the Staff list is not enforced: a person with Admin · Manage
 * nationally, or, once roles decide, Settings · Team manage nationally. Only they shape roles and make the switch. No
 * until whoami has answered.
 */
export function useRunsAccess(): boolean {
  const staff = useStaff();
  return useMemo(() => staff !== undefined && runsAccess(callerOf(staff)), [staff]);
}

/** Whether roles decide, as whoami says; grants until it has answered. */
export function useRolesDecide(): boolean {
  return useStaff()?.model === "roles";
}

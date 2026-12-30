// Who is signed in, and what they may do. The API keeps the rules and says which calls go ahead for them; the console
// leaves out the sections and the buttons that would be refused. Asked once per load of the console.

import { dataChanged, useLoad, type Loaded } from "@maneman/ui/useLoad";
import { createContext, useContext, useMemo } from "react";
import { NATIONAL, type CallerAccess, type Place } from "@rules/policy/access.ts";
import type { RouteNeed } from "@rules/policy/console-routes.ts";
import { meetsNeed, runsAccess } from "@rules/policy/decide.ts";
import { api, type Answer, type Whoami } from "../api.ts";
import type { paths } from "../api-schema.ts";
import { areaReached, ROLES_DECIDE, type MayCall } from "../route.ts";
import { AREAS } from "@rules/policy/areas.ts";
import { rolesAllow } from "@rules/policy/roles.ts";

/** The choices inside a call that ask more than the call does, as the API asks them. */
export {
  alertNeed,
  CLOSING_A_REFUND_FOR_LESS,
  GIVING_NO_CITY,
  markDoneNeed,
  NAMING_A_LINKS_PEOPLE,
  REFUNDING_A_DISPUTE,
  taskNeed,
  WAIVING_A_NO_SHOW,
} from "@rules/policy/console-routes.ts";

let asked: Promise<Answer<Whoami>> | null = null;
let answered: Whoami | null = null;
/** Whether the last one asked for did not come. */
let missed = false;

/**
 * The one answer for this load of the console; a failed one is asked again on the next page, or on Try again, and once
 * it comes everything on the page drawn without it is drawn with it.
 */
export function whoami(): Promise<Answer<Whoami>> {
  asked ??= api.whoami().then((answer) => {
    if (answer.ok) {
      answered = answer.body;
      if (missed) dataChanged();
    } else asked = null;
    missed = !answer.ok;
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

const READING = { state: "loading" } as const;

/** A page's read, still on its way until whoami has answered too: what it drew before then might be taken away again. */
export function useOnceSettled<T>(loaded: Loaded<T>): Loaded<T> {
  return useAccessSettled() || loaded.state === "failed" ? loaded : READING;
}

export function useMayCall(): MayCall {
  const staff = useStaff();
  return useMemo(() => {
    if (staff === undefined) return null;
    const calls = new Set(staff.may_call);
    if (staff.enforced) {
      calls.add(ROLES_DECIDE);
      const roles = callerOf(staff).roles;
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

/** A read the person may not make is not made: it answers as the API would refuse it. */
export function notPermitted<T>(): Promise<Answer<T>> {
  return Promise.resolve({ ok: false, status: 403, code: "not_permitted", fields: [], moved: null, requestId: null });
}

export interface Access {
  /** Whether the call goes ahead for them. */
  readonly mayCall: (call: OpsCall) => boolean;
  /** Whether their roles reach what a choice inside a call asks, as waiving a no-show's charge does. */
  readonly reaches: (need: RouteNeed) => boolean;
}

/** Until the API has said, and while the Staff list is not enforced: the API still refuses what it must. */
const EVERYTHING: Access = { mayCall: () => true, reaches: () => true };

/** Every need is asked nationally or anywhere, where no city's zone is looked up. */
const NO_ZONES: ReadonlyMap<string, string> = new Map();

type Where = Whoami["staff"]["roles"][number];

function placeOf(where: Where): Place {
  if (where.geography === "national" || where.place === null) return NATIONAL;
  return { geography: where.geography, name: where.place };
}

/** The caller as the API judges them: by the roles whoami names. */
function callerOf(staff: Whoami["staff"]): CallerAccess {
  const roles = staff.roles.map((role) => ({ levels: role.levels, place: placeOf(role) }));
  return { enforced: staff.enforced, caller: { kind: "person", active: staff.listed }, zoneOf: NO_ZONES, roles };
}

/**
 * What whoami's answer lets them do: everything while the Staff list is not enforced, as the API lets it; and, for a
 * client still a lead, what it lets Growth do for one (docs/decisions/0413-leads-for-growth.md).
 */
export function accessOf(staff: Whoami["staff"], ofALead = false): Access {
  if (!staff.enforced) return EVERYTHING;
  const open = new Set<string>([...staff.may_call, ...(ofALead ? (staff.may_call_for_leads ?? []) : [])]);
  const access = callerOf(staff);
  return {
    mayCall: (call) => open.has(call),
    reaches: (need) => meetsNeed(access, need),
  };
}

/** Whether what is drawn beneath is about one client who is still a lead: their page, their chat, a task of theirs. */
export const OfALead = createContext(false);

/** What the person signed in may do: the calls the API lets through for them, and what their roles reach. */
export function useAccess(): Access {
  const staff = useStaff();
  const ofALead = useContext(OfALead);
  return useMemo(() => (staff === undefined ? EVERYTHING : accessOf(staff, ofALead)), [staff, ofALead]);
}

/**
 * Whether they run access, as the API asks it even while the Staff list is not enforced: a person with Settings · Team
 * MANAGE given nationally. Only they shape roles. No until whoami has answered.
 */
export function useRunsAccess(): boolean {
  const staff = useStaff();
  return useMemo(() => staff !== undefined && runsAccess(callerOf(staff)), [staff]);
}

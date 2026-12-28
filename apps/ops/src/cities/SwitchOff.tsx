// Switching a city off, not served or not offered, stops every pincode served there and cancels its launches still to
// come (docs/decisions/0327-a-city-switched-off.md), so its record asks first: what it stops, what stays booked, what
// it cancels, and that switching it on again serves none of them. A city already off with pincodes still served is
// asked about those alone. Where the console may not count them, it asks without the counts.

import { CheckPanel, CheckWarning } from "@maneman/ui/CheckPanel";
import { HANDED_ON } from "@maneman/ui/EditableRow";
import { Toast } from "@maneman/ui/Toast";
import { useUndoOut } from "@maneman/ui/hold-open";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useState } from "react";
import { areasApi } from "../areas/index.ts";
import { areas } from "../content/areas.ts";
import { cities as words } from "../content/cities.ts";
import { useAccess } from "../lib/access.ts";
import type { City } from "./types.ts";

const copy = words.form;

/** A change to a city's two switches, as its record sends one. */
interface Switches {
  readonly served?: boolean;
  readonly active?: boolean;
}

/** A count the console may not have: null where it may not read it, or the read failed. */
type Count = number | null;

/** What a switch-off would do, as far as the console can count it. */
interface Counted {
  readonly pincodes: Count;
  readonly launches: Count;
  /** What stays booked, after the question; empty where it is not counted. */
  readonly leaves: string;
}

/** A switch-off asked about: the change, the row that asked, and what it would do. */
interface Asking<Change> extends Counted {
  readonly change: Change;
  readonly row: string;
  /** The city was on, so this switches it off and cancels its launches. */
  readonly turningOff: boolean;
}

export const isOn = (city: Switches & { readonly served: boolean; readonly active: boolean }) =>
  city.served && city.active;

/** The pincodes served in a city now, its launches still scheduled, and what stopping them leaves booked. */
function useCounting() {
  const access = useAccess();
  return async (city: string, turningOff: boolean): Promise<Counted> => {
    let pincodes: Count = null;
    let served: string[] = [];
    if (access.mayCall("GET /api/service-area")) {
      const area = await areasApi.serviceArea();
      if (area.ok) {
        served = area.body.pincodes.filter((each) => each.city === city && each.served).map((each) => each.pincode);
        pincodes = served.length;
      }
    }
    let launches: Count = turningOff ? null : 0;
    if (turningOff && access.mayCall("GET /api/pincode-launches")) {
      const scheduled = await areasApi.launches();
      if (scheduled.ok) {
        launches = scheduled.body.launches.filter((each) => each.city === city && each.state === "scheduled").length;
      }
    }
    let leaves = "";
    if (served.length > 0 && access.mayCall("GET /api/service-area/stop-impact")) {
      const impact = await areasApi.stopImpact(served);
      if (impact.ok) leaves = areas.served.chosen.stopLeaves(impact.body.visits, impact.body.clients);
    }
    return { pincodes, launches, leaves };
  };
}

/** Gives the keyboard back to the Change of the row that asked. */
const backTo = (row: string) => {
  document.getElementById(row)?.querySelector<HTMLButtonElement>("button")?.focus();
};

/**
 * `save` sends a change at once, unless it leaves the city off with something to stop: then `panel` asks first, the
 * row closing with nothing said, and its send sends the change. `row` is the id of the row that saved, which the
 * question gives the keyboard back to. `send` answers a refusal's words, or null.
 */
export function useSwitchOff<Change extends Switches>(city: City, send: (change: Change) => Promise<string | null>) {
  const count = useCounting();
  const [asking, setAsking] = useState<Asking<Change> | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const isUndoing = useUndoOut();

  const save = async (change: Change, row: string): Promise<string | null | typeof HANDED_ON> => {
    const after = { served: change.served ?? city.served, active: change.active ?? city.active };
    if (isOn(after)) return send(change);
    const turningOff = isOn(city);
    const counted = await count(city.name, turningOff);
    if (counted.pincodes === 0 && counted.launches === 0) return send(change);
    setRefused(null);
    setDone(null);
    setAsking({ ...counted, change, turningOff, row });
    return HANDED_ON;
  };

  const close = (ask: Asking<Change>) => {
    setAsking(null);
    setRefused(null);
    backTo(ask.row);
  };

  if (asking === null) return { save, panel: done === null ? null : <Toast>{done}</Toast> };
  const question = asking.turningOff
    ? copy.switchOff(city.name, asking.pincodes)
    : copy.stillServed(city.name, asking.pincodes);
  const panel = (
    <>
      <CheckPanel
        question={`${question}${asking.leaves}`}
        busy={busy}
        refused={refused}
        ready={!isUndoing}
        onSend={() =>
          void once(async () => {
            const answer = await send(asking.change);
            setRefused(answer);
            if (answer !== null) return;
            setDone(asking.turningOff ? copy.switchedOff(city.name) : copy.pincodesStopped(city.name));
            close(asking);
          })
        }
        onBack={() => {
          close(asking);
        }}
      >
        {asking.turningOff && asking.launches !== 0 && <CheckWarning>{copy.launches(asking.launches)}</CheckWarning>}
        <CheckWarning>{copy.staysOff}</CheckWarning>
      </CheckPanel>
    </>
  );
  return { save, panel };
}

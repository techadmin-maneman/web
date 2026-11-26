// Switching a city with pincodes served off, not served or not offered, stops them all
// (docs/decisions/0327-a-city-switched-off.md), so its record asks first: how many it stops, what stays booked, and
// that switching it on again serves none of them.

import { CheckPanel } from "@maneman/ui/CheckPanel";
import { HANDED_ON } from "@maneman/ui/EditableRow";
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

/** A switch-off asked about: the change, how many pincodes it stops, and what it leaves booked. */
interface Asking<Change> {
  readonly change: Change;
  readonly pincodes: number;
  readonly leaves: string;
}

/** The pincodes served in a city now, read where this member of staff may; none where they may not. */
async function servedIn(city: string, mayRead: boolean): Promise<string[]> {
  if (!mayRead) return [];
  const answer = await areasApi.serviceArea();
  if (!answer.ok) return [];
  return answer.body.pincodes.filter((each) => each.city === city && each.served).map((each) => each.pincode);
}

/**
 * `save` sends a change at once, unless it switches off a city with pincodes served: then `panel` asks first, the row
 * closing with nothing said, and its send sends the change. `send` answers a refusal's words, or null.
 */
export function useSwitchOff<Change extends Switches>(city: City, send: (change: Change) => Promise<string | null>) {
  const access = useAccess();
  const [asking, setAsking] = useState<Asking<Change> | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();

  const save = async (change: Change): Promise<string | null | typeof HANDED_ON> => {
    if ((change.served ?? city.served) && (change.active ?? city.active)) return send(change);
    const served = await servedIn(city.name, access.mayCall("GET /api/service-area"));
    if (served.length === 0) return send(change);
    const impact = access.mayCall("GET /api/service-area/stop-impact") ? await areasApi.stopImpact(served) : null;
    const leaves = impact?.ok === true ? areas.served.chosen.stopLeaves(impact.body.visits, impact.body.clients) : "";
    setRefused(null);
    setAsking({ change, pincodes: served.length, leaves: leaves.trim() });
    return HANDED_ON;
  };

  const panel =
    asking === null ? null : (
      <CheckPanel
        question={copy.switchOff(city.name, asking.pincodes)}
        warnings={[asking.leaves, copy.staysOff, refused ?? ""].filter((line) => line !== "")}
        busy={busy}
        onSend={() =>
          void once(async () => {
            const answer = await send(asking.change);
            setRefused(answer);
            if (answer === null) setAsking(null);
          })
        }
        onBack={() => {
          setAsking(null);
          setRefused(null);
        }}
      />
    );

  return { save, panel };
}

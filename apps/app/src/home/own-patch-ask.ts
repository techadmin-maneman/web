// The line a client accepts once before we service a patch we did not supply
// (docs/decisions/0406-service-your-own-patch.md): whether Home still asks it, and the tap that accepts it. One ask,
// wherever Home draws it: beneath the visit it is for until the technician starts, then leading the live card, as they
// cannot go on before it (./OwnPatchCard.tsx).

import { focusIfLost } from "@maneman/ui/arrival";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useEffect, useState } from "react";
import { api } from "../api.ts";
import { home } from "../content.ts";
import { useSession } from "../session.ts";

export interface OwnPatchAsk {
  /** The price and length to agree to with the line, where their demo was changed into the service; else null. */
  readonly changed: { readonly price: number; readonly minutes: number } | null;
  readonly busy: boolean;
  /** The last tap did not go through. With no signal the screen says so above it, so it is not said again. */
  readonly failed: boolean;
  readonly offline: boolean;
  readonly accept: () => void;
}

/** The ask while it stands; null once accepted, though Home cannot be read again, and where there is none. */
export function useOwnPatchAsk(): OwnPatchAsk | null {
  const { me, refresh, offline } = useSession();
  const [busy, once] = useOneAtATime();
  // What was accepted: the price, or the line alone. A demo changed later asks again, at its own price.
  const [accepted, setAccepted] = useState<number | "line" | null>(null);
  const [failed, setFailed] = useState(false);
  // The button that held the focus goes with it.
  useEffect(() => {
    if (accepted !== null) focusIfLost(document.querySelector("h1"), { preventScroll: true });
  }, [accepted]);
  // Not there in a Home the phone kept from an earlier release.
  const changed = me.own_patch?.changed ?? null;
  const asked = changed?.price ?? "line";
  if (accepted === asked || me.own_patch?.accepted !== false) return null;
  const accept = () =>
    void once(async () => {
      const answer = await api.acceptOwnPatch(home.ownPatch.wording, changed?.price ?? null);
      setFailed(!answer.ok);
      if (!answer.ok) return;
      setAccepted(asked);
      refresh();
    });
  return { changed, busy, failed: failed && !offline, offline, accept };
}

// The add-ons the technician added at the visit under way, as Home asks the client to agree to each
// (docs/decisions/0430-add-ons.md), and the tap that agrees: copied from the line on their own patch (./own-patch-ask.ts).
// Only the add-on waits for the yes, never the visit.

import { focusIfLost } from "@maneman/ui/arrival";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useEffect, useState } from "react";
import { api, type AddOnAsked } from "../api.ts";
import { useSession } from "../session.ts";

export interface AddOnAsks {
  readonly asked: readonly AddOnAsked[];
  readonly busy: boolean;
  /** The add-on whose last tap did not go through. With no signal the screen says so above it, so it is not said again. */
  readonly failed: string | null;
  readonly offline: boolean;
  readonly agree: (asked: AddOnAsked) => void;
}

const keyOf = (asked: AddOnAsked) => `${asked.appointment_id}:${asked.code}`;
/** The add-on at the price it was asked at. */
const pricedKeyOf = (asked: AddOnAsked) => `${keyOf(asked)}:${String(asked.price)}`;

export function useAddOnAsks(): AddOnAsks {
  const { me, refresh, offline } = useSession();
  const [busy, once] = useOneAtATime();
  const [failed, setFailed] = useState<string | null>(null);
  // What was agreed to here, each at its price: it goes at once, though Home cannot be read again, and says nothing of
  // paying until it is. One asked again at another price asks again.
  const [agreed, setAgreed] = useState<readonly string[]>([]);
  // The button that held the focus goes with it.
  useEffect(() => {
    if (agreed.length > 0) focusIfLost(document.querySelector("h1"), { preventScroll: true });
  }, [agreed]);
  const agree = (asked: AddOnAsked) =>
    void once(async () => {
      const answer = await api.agreeToAddOn(asked.appointment_id, asked.code, asked.price);
      setFailed(answer.ok ? null : keyOf(asked));
      if (!answer.ok) return;
      setAgreed((before) => [...before, pricedKeyOf(asked)]);
      refresh();
    });
  // Not there in a Home the phone kept from an earlier release.
  const all = Array.isArray(me.add_ons_asked) ? me.add_ons_asked : [];
  const asked = all.filter((one) => one.agreed || !agreed.includes(pricedKeyOf(one)));
  return { asked, busy, failed: offline ? null : failed, offline, agree };
}

export const failedHere = (asks: AddOnAsks, asked: AddOnAsked): boolean => asks.failed === keyOf(asked);

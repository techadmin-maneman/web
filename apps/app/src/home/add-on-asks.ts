// The add-ons the technician added at the visit under way, as Home asks the client to agree to each
// (docs/decisions/0431-add-ons.md), and the tap that agrees: copied from the line on their own patch (./own-patch-ask.ts).
// Only the add-on waits for the yes, never the visit.

import { focusIfLost } from "@maneman/ui/arrival";
import { useEffect, useRef, useState } from "react";
import { api, type AddOnAsked } from "../api.ts";
import { useSession } from "../session.ts";

export interface AddOnAsks {
  readonly asked: readonly AddOnAsked[];
  /** The add-ons whose "I agree" is on its way: each card its own, so one tap holds up no other. */
  readonly sending: readonly string[];
  /**
   * The add-ons whose last tap did not go through, each at the price it was tapped at. With no signal the screen says so
   * above them, so it is not said again.
   */
  readonly failed: readonly string[];
  readonly offline: boolean;
  readonly agree: (asked: AddOnAsked) => void;
}

const keyOf = (asked: AddOnAsked) => `${asked.appointment_id}:${asked.code}`;
/** The add-on at the price it was asked at. */
const pricedKeyOf = (asked: AddOnAsked) => `${keyOf(asked)}:${String(asked.price)}`;

export function useAddOnAsks(): AddOnAsks {
  const { me, refresh, reread, offline } = useSession();
  // The ref holds a second tap on one card off before its busy reaches the button (docs/decisions/0058-one-tap-per-intent.md).
  const running = useRef(new Set<string>());
  const [sending, setSending] = useState<readonly string[]>([]);
  const [failed, setFailed] = useState<readonly string[]>([]);
  // What was agreed to here, each at its price: it goes at once, though Home cannot be read again, and says nothing of
  // paying until it is. One asked again at another price asks again.
  const [agreed, setAgreed] = useState<readonly string[]>([]);
  // The button that held the focus goes with it.
  useEffect(() => {
    if (agreed.length > 0) focusIfLost(document.querySelector("h1"), { preventScroll: true });
  }, [agreed]);
  const agree = (asked: AddOnAsked) => {
    const key = keyOf(asked);
    if (running.current.has(key)) return;
    running.current.add(key);
    setSending((before) => [...before, key]);
    void (async () => {
      try {
        const answer = await api.agreeToAddOn(asked.appointment_id, asked.code, asked.price);
        // Refused where it reached us: no longer waiting at that price. Home is read again before the card says why,
        // so where the price changed it says so straight away.
        if (!answer.ok && answer.code !== "offline") await reread();
        const tapped = pricedKeyOf(asked);
        setFailed((before) => [
          ...before.filter((each) => !each.startsWith(`${key}:`)),
          ...(answer.ok ? [] : [tapped]),
        ]);
        if (answer.ok) {
          setAgreed((before) => [...before, pricedKeyOf(asked)]);
          refresh();
        }
      } finally {
        running.current.delete(key);
        setSending((before) => before.filter((each) => each !== key));
      }
    })();
  };
  // Not there in a Home the phone kept from an earlier release.
  const all = Array.isArray(me.add_ons_asked) ? me.add_ons_asked : [];
  const asked = all.filter((one) => one.agreed || !agreed.includes(pricedKeyOf(one)));
  return { asked, sending, failed: offline ? [] : failed, offline, agree };
}

export const failedHere = (asks: AddOnAsks, asked: AddOnAsked): boolean =>
  asks.failed.some((each) => each.startsWith(`${keyOf(asked)}:`));

/** A tap refused because the price moved: Home, read again, asks at another price than the one tapped. */
export const repricedHere = (asks: AddOnAsks, asked: AddOnAsked): boolean =>
  failedHere(asks, asked) && !asks.failed.includes(pricedKeyOf(asked));

export const sendingHere = (asks: AddOnAsks, asked: AddOnAsked): boolean => asks.sending.includes(keyOf(asked));

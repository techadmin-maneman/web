// The moments the phone sends what it holds without being asked: signal coming back, the app coming to the front, and
// its own store read again after it had stopped. A store that only keeps nothing starts none, and one that stopped a
// round waits its turn (../store/next-round.ts): what was sent would go again, since the phone cannot let go of it.

import { useEffect, useRef } from "react";
import { deliverCounts } from "../store/deliver-counts.ts";
import { onReadAgain } from "../store/failing.ts";
import { onChange, replayInTurn } from "../store/outbox.ts";

export function useReplayTriggers({
  online,
  noNetwork,
  check,
}: {
  readonly online: boolean;
  /** The phone's own word (../session.ts, useNoNetwork). */
  readonly noNetwork: boolean;
  readonly check: () => Promise<void>;
}): void {
  // Back on signal: ask the API again, which also replays everything the outbox
  // is holding. Only the return matters, so the check does not run in a circle
  // when the API is reachable and unhappy.
  const lostSignal = useRef(false);
  useEffect(() => {
    if (!online) {
      lostSignal.current = true;
      return;
    }
    if (!lostSignal.current) return;
    lostSignal.current = false;
    void check();
  }, [online, check]);

  // A network found with nothing said of it, as on an iPhone: asking is what finds out whether anything answers on it.
  const hadNone = useRef(noNetwork);
  useEffect(() => {
    const isFound = hadNone.current && !noNetwork;
    hadNone.current = noNetwork;
    if (isFound && !online) void check();
  }, [noNetwork, online, check]);

  /*
   * Every time the app comes to the front, the outbox is sent. iOS does not
   * fire `online` reliably, and a phone that found signal in a pocket has no
   * other moment to notice: the less time a job spends only on the phone, the
   * less of it an eviction can take (apps/tech/src/store/persist.ts).
   */
  useEffect(() => {
    const back = () => {
      if (document.visibilityState === "visible") replayInTurn();
    };
    document.addEventListener("visibilitychange", back);
    return () => {
      document.removeEventListener("visibilitychange", back);
    };
  }, []);

  useEffect(
    () =>
      onReadAgain(() => {
        replayInTurn();
      }),
    [],
  );
}

/** Newer counts follow the step before them as it leaves the outbox: looked at as the app opens signed in, and since. */
export function useCountsDelivered(): void {
  useEffect(() => {
    const look = () => {
      deliverCounts().catch(() => undefined);
    };
    look();
    return onChange(look);
  }, []);
}

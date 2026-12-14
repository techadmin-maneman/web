// On to Razorpay's page for a booking paid for before it is made (docs/decisions/0406-service-your-own-patch.md).

import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { onRazorpay } from "@maneman/web-kit/razorpay";
import type { Consultation } from "../../lib/api.ts";
import { keepLink } from "./history.ts";

/** How long the button waits for Razorpay's page to open before it says it did not, and can be pressed again. */
const OPENS_WITHIN_MS = 10_000;

/**
 * `go` opens the link a booking waits on. `going` is true until Razorpay's page takes this one's place, or the visitor is back on it as
 * they left it; `unopened` once it has not opened, until the next press (`forget`) or another step or choice (`where`).
 * `made` counts the links opened: the next press is a new request, as the last one's link may have closed.
 */
export function usePayLink(where: string) {
  const [going, setGoing] = useState(false);
  const [unopened, setUnopened] = useState(false);
  const [made, setMade] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  // The wait with them: a page kept as it was left carries on with its timers.
  const forget = useCallback(() => {
    clearTimeout(timer.current);
    setGoing(false);
    setUnopened(false);
  }, []);

  useEffect(() => forget, [where, forget]);

  useEffect(() => {
    const back = (event: PageTransitionEvent) => {
      if (event.persisted) forget();
    };
    addEventListener("pageshow", back);
    return () => {
      removeEventListener("pageshow", back);
    };
  }, [forget]);

  const notOpened = () => {
    setGoing(false);
    setUnopened(true);
  };
  return {
    going,
    unopened,
    made,
    forget,
    go: ({ pay_url: url, hold_id: hold }: Pick<Consultation, "pay_url" | "hold_id">) => {
      setMade((count) => count + 1);
      clearTimeout(timer.current);
      if (url === null || !onRazorpay(url)) {
        notOpened();
        return;
      }
      setUnopened(false);
      setGoing(true);
      if (hold !== null) keepLink(hold);
      timer.current = setTimeout(notOpened, OPENS_WITHIN_MS);
      location.assign(url);
    },
  };
}

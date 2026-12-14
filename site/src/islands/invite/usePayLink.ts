// On to Razorpay's page for a booking paid for before it is made (docs/decisions/0406-service-your-own-patch.md).

import { useEffect, useRef, useState } from "preact/hooks";
import { onRazorpay } from "@maneman/web-kit/razorpay";

/** How long the button waits for Razorpay's page to open before it says it did not, and can be pressed again. */
const OPENS_WITHIN_MS = 10_000;

/**
 * `go` opens the link. `going` is true until Razorpay's page takes this one's place, or the visitor is back on it as
 * they left it; `unopened` once it has not opened. `made` counts the links opened: the next press is a new request, as
 * the last one's link may have closed.
 */
export function usePayLink() {
  const [going, setGoing] = useState(false);
  const [unopened, setUnopened] = useState(false);
  const [made, setMade] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    const back = (event: PageTransitionEvent) => {
      if (event.persisted) setGoing(false);
    };
    addEventListener("pageshow", back);
    return () => {
      removeEventListener("pageshow", back);
      clearTimeout(timer.current);
    };
  }, []);

  const notOpened = () => {
    setGoing(false);
    setUnopened(true);
  };
  return {
    going,
    unopened,
    made,
    go: (url: string) => {
      setMade((count) => count + 1);
      clearTimeout(timer.current);
      if (!onRazorpay(url)) {
        notOpened();
        return;
      }
      setUnopened(false);
      setGoing(true);
      timer.current = setTimeout(notOpened, OPENS_WITHIN_MS);
      location.assign(url);
    },
  };
}

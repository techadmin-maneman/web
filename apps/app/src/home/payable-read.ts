// A read of what Home may ask the client to pay for: what it gave, or, once it has failed, what ./ReadFailed.tsx needs
// to say so and read again.

import { useLayoutEffect, useRef, useState } from "react";
import { focusIfLost } from "@maneman/ui/arrival";
import { useLoad, type Answered } from "@maneman/ui/useLoad";

export function usePayableRead<T>(read: () => Promise<Answered<T>>) {
  const [loaded, retry] = useLoad(read);
  const [retried, setRetried] = useState(false);
  /** The first link to pay, where the read gives one. */
  const pay = useRef<HTMLAnchorElement>(null);
  const heldFocus = useRef(false);
  const done = loaded.state === "loaded";
  // Try again goes once it has read: the focus it held goes to the link to pay, or to the page where nothing is to
  // pay, unless the person has moved on since.
  useLayoutEffect(() => {
    const handOn = done && heldFocus.current && document.activeElement === document.body;
    if (done) heldFocus.current = false;
    if (!handOn) return;
    if (pay.current === null) focusIfLost(document.querySelector("h1"), { preventScroll: true });
    else pay.current.focus({ preventScroll: true });
  }, [done]);
  const onRetry = () => {
    setRetried(true);
    retry();
  };
  const busy = loaded.state === "loading";
  // The first read says nothing until it is answered; one asked for again says so.
  const failed = done || (busy && !retried) ? null : { busy, onRetry, heldFocus };
  return { loaded, failed, pay };
}

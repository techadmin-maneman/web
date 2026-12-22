// A visit ops booked for the client that waits on the payment link they sent (src/routes/client/held-bookings.ts):
// on Home, with the link to pay, so it can be paid whether or not the text reached them. Read by itself, so Home never
// waits on it. Where it cannot be read and a first fit is held, one line and Try again stand in its place, as no prompt
// offers that fit; any other hold's failure shows nothing.

import { useLayoutEffect, useRef, useState, type Ref, type RefObject } from "react";
import { focusIfLost } from "@maneman/ui/arrival";
import { TextButton, TextLink } from "@maneman/ui/TextLink";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { useLoad } from "@maneman/ui/useLoad";
import { indiaClock, indiaDate, shortDate } from "@maneman/web-kit/dates";
import { rupees } from "@maneman/web-kit/money";
import { api, type HeldBooking, type Me } from "../api.ts";
import { errors, home, VISIT_TYPES } from "../content.ts";
import { useBackOnline } from "../frame/PageFailed.tsx";
import styles from "./home.module.css";

const copy = home.heldBooking;

/** "Sun 22 Nov at 10 am", or the day alone for one held before holds kept their start. */
function whenOf(held: HeldBooking): string {
  const day = shortDate(held.date);
  return held.starts_at === null ? day : `${day} at ${indiaClock(held.starts_at)}`;
}

/** The moment paying it last books it: "7 am that day" on the visit's own day, else "Sat 21 Nov at 7 pm". */
function untilOf(held: HeldBooking): string {
  const day = indiaDate(held.open_until);
  const clock = indiaClock(held.open_until);
  return day === held.date ? copy.thatDay(clock) : `${shortDate(day)} at ${clock}`;
}

/** Whether the prompt offers a first fit while one is held, which its own line asks them to pay for instead. */
export const offersHeldFit = ({ prompt, first_fit_held: held }: Me): boolean =>
  held && prompt?.kind === "next_visit" && prompt.type === "first_fit";

export function HeldBookingCard({ fitHeld, offline }: { fitHeld: boolean; offline: boolean }) {
  const [loaded, retry] = useLoad(api.heldBookings);
  const [retried, setRetried] = useState(false);
  const pay = useRef<HTMLAnchorElement>(null);
  const heldFocus = useRef(false);
  const read = loaded.state === "loaded";
  // Try again goes once it has read: the focus it held goes to the link to pay, or to the page where nothing is held,
  // unless the person has moved on since.
  useLayoutEffect(() => {
    const handOn = read && heldFocus.current && document.activeElement === document.body;
    if (read) heldFocus.current = false;
    if (!handOn) return;
    if (pay.current === null) focusIfLost(document.querySelector("h1"), { preventScroll: true });
    else pay.current.focus({ preventScroll: true });
  }, [read]);
  if (loaded.state === "loaded") return <HeldLines held={loaded.value.held} firstPay={pay} />;
  // The first read says nothing until it is answered; one asked for again says so.
  if (!fitHeld || (loaded.state === "loading" && !retried)) return null;
  const again = () => {
    setRetried(true);
    retry();
  };
  return <HeldFailed busy={loaded.state === "loading"} offline={offline} onRetry={again} heldFocus={heldFocus} />;
}

/**
 * The held first fit that did not load, in the place and the look of the line it stands in for. Try again never takes
 * `disabled` while it reads, so the keyboard stays on it.
 */
function HeldFailed({
  busy,
  offline,
  onRetry,
  heldFocus,
}: {
  busy: boolean;
  offline: boolean;
  onRetry: () => void;
  /** Set as this goes: whether Try again held the focus. */
  heldFocus: RefObject<boolean>;
}) {
  useBackOnline(offline, onRetry);
  const button = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const again = button.current;
    return () => {
      heldFocus.current = again !== null && again === document.activeElement;
    };
  }, [heldFocus]);
  return (
    <div className={styles.prompt} role="alert">
      <p className={styles.promptLine}>{copy.failed}</p>
      <TextButton
        ref={button}
        tone="brass"
        className={styles.promptLink}
        busy={busy}
        aria-disabled={busy}
        onClick={onRetry}
      >
        {busy ? copy.retrying : errors.retry}
      </TextButton>
    </div>
  );
}

/** Each held booking's line and the link to pay it, which Visits shows too while a first fit is held. */
export function HeldLines({
  held: bookings,
  firstPay,
}: {
  held: readonly HeldBooking[];
  /** The first line's link. */
  firstPay?: Ref<HTMLAnchorElement>;
}) {
  return (
    <>
      {bookings.map((held, at) => (
        <div className={styles.prompt} key={held.pay_url}>
          <p className={styles.promptLine}>
            {copy.line(VISIT_TYPES[held.type].toLowerCase(), whenOf(held), untilOf(held))}
          </p>
          <TextLink
            ref={at === 0 ? firstPay : undefined}
            tone="brass"
            className={styles.promptLink}
            href={held.pay_url}
            newTab
          >
            <span>{(held.advance === null ? copy.pay : copy.payBalance)(rupees(held.amount))}</span>
            <VisuallyHidden>{`, ${copy.newTab}`}</VisuallyHidden>
          </TextLink>
        </div>
      ))}
    </>
  );
}

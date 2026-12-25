// A visit ops booked for the client that waits on the payment link they sent (src/routes/client/held-bookings.ts):
// on Home, with the link to pay, so it can be paid whether or not the text reached them. Read by itself, so Home never
// waits on it. Where it cannot be read and a visit is held, one line and Try again stand in its place.

import type { Ref } from "react";
import { TextLink } from "@maneman/ui/TextLink";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { clockOf, indiaDate } from "@maneman/web-kit/dates";
import { rupees } from "@maneman/web-kit/money";
import { plainDay } from "@maneman/web-kit/plain-date";
import { api, type HeldBooking, type Me } from "../api.ts";
import { home, VISIT_TYPES } from "../content.ts";
import { ReadFailed } from "./ReadFailed.tsx";
import { typeLook } from "@maneman/ui/type";
import styles from "./home.module.css";
import { usePayableRead } from "./payable-read.ts";

const copy = home.heldBooking;

/** "Sun 22 Nov at 10:00 am", or the day alone for one held before holds kept their start. */
function whenOf(held: HeldBooking): string {
  const day = plainDay(held.date);
  return held.starts_at === null ? day : `${day}, ${clockOf(held.starts_at)}`;
}

/** The moment paying it last books it: "7:00 am that day" on the visit's own day, else "Sat 21 Nov at 7:00 pm". */
function untilOf(held: HeldBooking): string {
  const day = indiaDate(held.open_until);
  const clock = clockOf(held.open_until);
  return day === held.date ? copy.thatDay(clock) : `${plainDay(day)}, ${clock}`;
}

/** Whether the prompt offers a first fit while one is held, which its own line asks them to pay for instead. */
export const offersHeldFit = ({ prompt, first_fit_held: held }: Me): boolean =>
  held && prompt?.kind === "next_visit" && prompt.type === "first_fit";

/** `fitHeld`: a first fit is held; `held`: any visit is, a first fit among them. */
export function HeldBookingCard({ fitHeld, held, offline }: { fitHeld: boolean; held: boolean; offline: boolean }) {
  const { loaded, failed, pay } = usePayableRead(api.heldBookings);
  if (loaded.state === "loaded") return <HeldLines held={loaded.value.held} firstPay={pay} />;
  if (failed === null || !(fitHeld || held)) return null;
  return <ReadFailed line={fitHeld ? copy.failed : copy.failedVisit} offline={offline} {...failed} />;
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
          <p className={typeLook("body")}>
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

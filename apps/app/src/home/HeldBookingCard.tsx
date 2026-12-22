// A visit ops booked for the client that waits on the payment link they sent (src/routes/client/held-bookings.ts):
// on Home, with the link to pay, so it can be paid whether or not the text reached them. Read by itself, so Home never
// waits on it; nothing shows where it cannot be read.

import { TextLink } from "@maneman/ui/TextLink";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { useLoad } from "@maneman/ui/useLoad";
import { indiaClock, indiaDate, shortDate } from "@maneman/web-kit/dates";
import { rupees } from "@maneman/web-kit/money";
import { api, type HeldBooking, type Me } from "../api.ts";
import { home, VISIT_TYPES } from "../content.ts";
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

export function HeldBookingCard() {
  const [loaded] = useLoad(api.heldBookings);
  return loaded.state === "loaded" ? <HeldLines held={loaded.value.held} /> : null;
}

/** Each held booking's line and the link to pay it, which Visits shows too while a first fit is held. */
export function HeldLines({ held: bookings }: { held: readonly HeldBooking[] }) {
  return (
    <>
      {bookings.map((held) => (
        <div className={styles.prompt} key={held.pay_url}>
          <p className={styles.promptLine}>
            {copy.line(VISIT_TYPES[held.type].toLowerCase(), whenOf(held), untilOf(held))}
          </p>
          <TextLink tone="brass" className={styles.promptLink} href={held.pay_url} newTab>
            <span>{(held.advance === null ? copy.pay : copy.payBalance)(rupees(held.amount))}</span>
            <VisuallyHidden>{`, ${copy.newTab}`}</VisuallyHidden>
          </TextLink>
        </div>
      ))}
    </>
  );
}

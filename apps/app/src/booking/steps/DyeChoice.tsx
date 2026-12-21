// Dye in the booking sheet (docs/decisions/0428-dye.md): ticked onto the visit chosen above it, with how much longer
// it makes the visit and what it costs, drawn only where the visit chosen is offered with dye; and at the review, its
// price on its own line. A consultation and fit in one visit shows no price, as none is told before the consultation.

import { CARD_NOTE } from "@maneman/ui/ChoiceCard";
import { capsLook } from "@maneman/ui/Caps";
import { classes } from "@maneman/ui/classes";
import { Checkbox } from "@maneman/ui/Field";
import { rupees } from "@maneman/web-kit/money";
import type { Hold, OfferedService } from "../../api.ts";
import { booking } from "../../content.ts";
import bookingSheet from "../booking.module.css";
import styles from "./service-step.module.css";
import { Fact } from "./Fact.tsx";

const copy = booking.service;

/** Whether dye is ticked onto the visit, and what ticking or unticking it does. */
export interface DyeTicked {
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
}

export function DyeChoice({
  chosen,
  checked,
  onChange,
}: DyeTicked & {
  /** The visit chosen; nothing is drawn for none, nor for one not offered with dye. */
  readonly chosen: (OfferedService & { readonly oneVisit?: true }) | null;
}) {
  const dye = chosen?.dye ?? null;
  if (dye === null) return null;
  return (
    <div className={bookingSheet.kind}>
      <h3 className={capsLook(bookingSheet.label)}>{copy.addToVisit}</h3>
      <div className={classes(styles.dye, checked && styles.dyeOn)}>
        <Checkbox
          className={styles.dyeLine}
          checked={checked}
          onChange={(event) => {
            onChange(event.target.checked);
          }}
          label={
            <span className={styles.dyeWords}>
              <span>
                <span className={bookingSheet.windowName}>{copy.dye}</span>
                <span className={classes(bookingSheet.serviceTime, CARD_NOTE)}>{copy.dyeMinutes(dye.minutes)}</span>
              </span>
              {chosen?.oneVisit !== true && <span className={bookingSheet.windowName}>{rupees(dye.price.amount)}</span>}
            </span>
          }
        />
      </div>
    </div>
  );
}

/**
 * A visit held with dye, priced in its two parts before any code comes off the whole: the visit's, and dye's; free
 * where a free service visit covers both.
 */
export function DyeParts({ hold, dye }: { hold: Hold; dye: NonNullable<Hold["dye"]> }) {
  const covered = hold.credit !== null;
  const whole = hold.discount?.list_price?.amount ?? hold.price.amount;
  const priced = (amount: number) => (covered ? booking.pay.free : rupees(amount));
  return (
    <>
      <Fact name={hold.service.name}>{priced(whole - dye.price.amount)}</Fact>
      <Fact name={booking.pay.dye}>{priced(dye.price.amount)}</Fact>
    </>
  );
}

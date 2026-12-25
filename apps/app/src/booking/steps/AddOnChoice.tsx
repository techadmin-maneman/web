// Add-ons in the booking sheet (docs/decisions/0431-add-ons.md): each ticked onto the visit chosen above them, with how
// much longer it makes the visit and what it costs, drawn only where the visit chosen is offered with some; and at the
// review, each one's price on its own line. A consultation and fit in one visit shows no price, as none is told before
// the consultation.

import { CARD_NOTE } from "@maneman/ui/ChoiceCard";
import { classes } from "@maneman/ui/classes";
import { Checkbox } from "@maneman/ui/Field";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { rupees } from "@maneman/web-kit/money";
import type { Hold, OfferedService } from "../../api.ts";
import { booking } from "../../content.ts";
import { strong, typeLook } from "@maneman/ui/type";
import bookingSheet from "../booking.module.css";
import styles from "./service-step.module.css";
import { Fact } from "./Fact.tsx";

const copy = booking.service;

/** The add-ons ticked onto the visit, by code, and what ticking or unticking one does. */
export interface AddOnsTicked {
  readonly ticked: readonly string[];
  readonly onChange: (ticked: readonly string[]) => void;
}

export function AddOnChoice({
  chosen,
  ticked,
  onChange,
}: AddOnsTicked & {
  /** The visit chosen; nothing is drawn for none, nor for one offered with no add-on. */
  readonly chosen: (OfferedService & { readonly oneVisit?: true }) | null;
}) {
  const offered = chosen?.add_ons ?? [];
  if (offered.length === 0) return null;
  return (
    <div className={bookingSheet.kind}>
      <h3 className={typeLook("secondary", classes(strong, bookingSheet.label))}>{copy.addToVisit}</h3>
      {offered.map((addOn) => {
        const checked = ticked.includes(addOn.code);
        return (
          <div key={addOn.code} className={classes(styles.addOn, checked && styles.addOnOn)}>
            <Checkbox
              className={styles.addOnLine}
              checked={checked}
              onChange={(event) => {
                onChange(event.target.checked ? [...ticked, addOn.code] : ticked.filter((code) => code !== addOn.code));
              }}
              label={
                <span className={styles.addOnWords}>
                  <span>
                    <span className={typeLook("body", bookingSheet.windowName)}>{addOn.name}</span>
                    <span className={classes(typeLook("secondary", bookingSheet.serviceTime), CARD_NOTE)}>
                      {copy.addOnMinutes(addOn.minutes)}
                    </span>
                  </span>
                  {chosen?.oneVisit !== true && (
                    <span className={classes(typeLook("body", bookingSheet.windowName), styles.addOnPrice)}>
                      {keptWhole(rupees(addOn.price.amount))}
                    </span>
                  )}
                </span>
              }
            />
          </div>
        );
      })}
    </div>
  );
}

/**
 * A visit held with add-ons, priced in its parts before any code comes off the whole: the visit's, then each
 * add-on's; free where a free service visit covers them all.
 */
export function AddOnParts({ hold }: { hold: Hold }) {
  const covered = hold.credit !== null;
  const whole = hold.discount?.list_price?.amount ?? hold.price.amount;
  const added = hold.add_ons.reduce((sum, addOn) => sum + addOn.price.amount, 0);
  const priced = (amount: number) => (covered ? booking.pay.free : rupees(amount));
  return (
    <>
      <Fact name={hold.service.name}>{priced(whole - added)}</Fact>
      {hold.add_ons.map((addOn) => (
        <Fact key={addOn.code} name={addOn.name}>
          {priced(addOn.price.amount)}
        </Fact>
      ))}
    </>
  );
}

// The address before the day and time, for a client who has given none (ADR 0079) or changes theirs from the review,
// and the answer for an address in a pincode we do not come to.

import { AddressForm } from "../../profile/index.ts";
import { ButtonLink } from "@maneman/ui/Button";
import type { Address } from "../../api.ts";
import { booking, BOOKING_URL, profile } from "../../content.ts";
import { Refusal } from "@maneman/ui/Refusal";
import styles from "../booking.module.css";
import { Frame, type StepAt } from "./shared.tsx";

/**
 * The address, before any time, for a client who has given none, or the one saved, changed from the review: Profile's
 * own form, under its heading. `refused`: the API refused a hold for want of one, so the sheet came back here. `step`:
 * where it stands among the steps; none for a change from the review.
 */
export function AddressStep(props: {
  refused: boolean;
  /** The address saved, being changed; null where there is none yet. */
  address: Address | null;
  step: StepAt | undefined;
  onSaved: () => void;
  onClose: () => void;
}) {
  const copy = booking.address;
  return (
    <AddressForm address={props.address} saveLabel={copy.save} onSaved={props.onSaved}>
      {({ fields, save }) => (
        <Frame
          title={profile.where}
          step={props.step}
          onClose={props.onClose}
          footer={<div className={styles.foot}>{save}</div>}
        >
          {props.address === null && props.refused && <Refusal said={copy.refused} className={styles.refused} />}
          {fields}
        </Frame>
      )}
    </AddressForm>
  );
}

/**
 * The address saved is in a pincode we do not come to, so no day is offered. The client changes it
 * in Profile's own form, or joins the waitlist on the site.
 */
export function NotServedStep(props: { address: Address; onSaved: () => void; onClose: () => void }) {
  const { address, onSaved } = props;
  const copy = booking.notServed;
  return (
    <AddressForm address={address} saveLabel={booking.address.save} onSaved={onSaved}>
      {({ fields, save }) => (
        <Frame
          title={profile.where}
          onClose={props.onClose}
          footer={
            <div className={styles.foot}>
              {save}
              <ButtonLink variant="secondary" size="action" href={BOOKING_URL[import.meta.env.MM_ENV]}>
                {copy.waitlist}
              </ButtonLink>
            </div>
          }
        >
          <Refusal said={copy.line(address.pincode)} className={styles.refused} />
          {fields}
        </Frame>
      )}
    </AddressForm>
  );
}

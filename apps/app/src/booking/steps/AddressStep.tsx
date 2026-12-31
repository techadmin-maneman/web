// The address before the day and time, for a client who has given none (ADR 0079), and the answer for an address in a
// pincode we do not come to. One saved is changed from the review in a sheet over it (../useAddressChange.tsx).

import { Button, ButtonLink } from "@maneman/ui/Button";
import { Refusal } from "@maneman/ui/Refusal";
import type { ReactNode } from "react";
import type { Address } from "../../api.ts";
import { booking, BOOKING_URL, profile } from "../../content.ts";
import { useAddressForm } from "../../profile/index.ts";
import styles from "../booking.module.css";
import { Frame, type StepAt } from "./shared.tsx";

/** Profile's own form as a step: why it is asked for over its fields, and its one button at the step's foot. */
function AsStep(props: {
  address: Address | null;
  step?: StepAt | undefined;
  why: string | null;
  /** Another way on, beneath the button. */
  children?: ReactNode;
  onSaved: () => void;
  onClose: () => void;
}) {
  const { id, fields, problem, busy } = useAddressForm({ address: props.address, onSaved: props.onSaved });
  return (
    <Frame
      title={profile.where}
      step={props.step}
      onClose={props.onClose}
      footer={
        <div className={styles.foot}>
          {problem}
          <Button variant="primary" size="action" type="submit" form={id} busy={busy}>
            {booking.address.save}
          </Button>
          {props.children}
        </div>
      }
    >
      {props.why !== null && <Refusal said={props.why} className={styles.refused} />}
      <div className={styles.asked}>{fields}</div>
    </Frame>
  );
}

/** `refused`: the API refused a hold for want of an address, so the sheet came back here. */
export function AddressStep(props: { refused: boolean; step: StepAt; onSaved: () => void; onClose: () => void }) {
  return <AsStep {...props} address={null} why={props.refused ? booking.address.refused : null} />;
}

/** The address saved is in a pincode we do not come to: the client changes it, or joins the waitlist on the site. */
export function NotServedStep(props: { address: Address; onSaved: () => void; onClose: () => void }) {
  return (
    <AsStep {...props} why={booking.notServed.line(props.address.pincode)}>
      <ButtonLink variant="secondary" size="action" href={BOOKING_URL[import.meta.env.MM_ENV]}>
        {booking.notServed.waitlist}
      </ButtonLink>
    </AsStep>
  );
}

// "Your address": the address and its access notes, and the form to
// change them (AddressForm.tsx), which the booking sheet asks with too. With none yet, the page is the form, as drawn. An
// address the client gave ops on the phone says so, so the client can check what
// was typed for them (docs/decisions/0092-task-owners.md).

import { Button } from "@maneman/ui/Button";
import { hiddenLook } from "@maneman/ui/VisuallyHidden";
import { longDate } from "@maneman/web-kit/dates";
import { useEffect, useRef, useState, type RefObject } from "react";
import { addressLine, given } from "@maneman/web-kit/address";
import type { Address } from "../api.ts";
import { profile } from "../content.ts";
import { focusIfLost } from "@maneman/ui/arrival";
import { AddressForm } from "./AddressForm.tsx";
import { classes } from "@maneman/ui/classes";
import { strong, typeLook } from "@maneman/ui/type";
import styles from "./profile.module.css";

const LABEL_LOOK = typeLook("secondary", classes(strong, styles.label));
const MUTED_LOOK = typeLook("secondary", styles.muted);

/** Whether the form is open, and its close: on the section's own heading, so the client lands where they were. */
function useForm(startsOpen: boolean, heading: RefObject<HTMLHeadingElement | null>) {
  const [editing, setEditing] = useState(startsOpen);
  const closed = useRef(false);
  // Once the form has gone: until then the button pressed keeps the keyboard.
  useEffect(() => {
    if (editing || !closed.current) return;
    closed.current = false;
    heading.current?.scrollIntoView({ block: "start" });
    focusIfLost(heading.current);
  }, [editing, heading]);
  const close = () => {
    closed.current = true;
    setEditing(false);
  };
  return [editing, setEditing, close] as const;
}

export function AddressSection({
  address,
  givenToOps,
  pinned,
  onSaved,
}: {
  address: Address | null;
  /** When the client gave the address to ops on the phone; null for one they saved themselves. */
  givenToOps: string | null;
  /** Whether the address has a place on the map; one without is asked for its building. */
  pinned: boolean;
  onSaved: () => void;
}) {
  const copy = profile;
  const heading = useRef<HTMLHeadingElement>(null);
  const [editing, setEditing, closeForm] = useForm(address === null, heading);

  return (
    <section aria-labelledby="where">
      <h2 className={address === null ? hiddenLook : LABEL_LOOK} id="where" ref={heading}>
        {copy.where}
      </h2>
      {editing ? (
        <AddressForm
          address={address}
          saveLabel={copy.form.save}
          onSaved={() => {
            closeForm();
            onSaved();
          }}
          {...(address === null ? {} : { onCancel: closeForm })}
        />
      ) : (
        <div className={styles.block}>
          {address === null ? (
            <p className={MUTED_LOOK}>{copy.noAddress}</p>
          ) : (
            <>
              <p className={typeLook("body")}>{addressLine(address)}</p>
              {given(address.landmark) && (
                <dl className={styles.landmark}>
                  <dt className={typeLook("secondary", styles.formLabel)}>{copy.landmark}</dt>
                  <dd>{address.landmark}</dd>
                </dl>
              )}
              {address.access_notes !== null && <p className={MUTED_LOOK}>{address.access_notes}</p>}
              {givenToOps !== null && <p className={MUTED_LOOK}>{copy.givenToOps(longDate(givenToOps))}</p>}
              {!pinned && (
                <p className={MUTED_LOOK}>
                  {copy.unpinned}{" "}
                  <Button
                    variant="secondary"
                    size="small"
                    inRow
                    className={styles.link}
                    onClick={() => {
                      setEditing(true);
                    }}
                  >
                    {copy.findBuilding}
                  </Button>
                </p>
              )}
            </>
          )}
          <Button
            variant="secondary"
            size="small"
            inRow
            className={styles.link}
            onClick={() => {
              setEditing(true);
            }}
          >
            <span>{address === null ? copy.addAddress : copy.editAddress}</span>
          </Button>
        </div>
      )}
    </section>
  );
}

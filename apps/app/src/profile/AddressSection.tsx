// "Your address": the address and its access notes, and the form to
// change them (AddressForm.tsx), which the booking sheet asks with too. With none yet, the page is the form, as drawn. An
// address the client gave ops on the phone says so, so the client can check what
// was typed for them (docs/decisions/0092-task-owners.md).

import { TextButton } from "@maneman/ui/TextLink";
import { capsLook } from "@maneman/ui/Caps";
import { hiddenLook } from "@maneman/ui/VisuallyHidden";
import { longDate } from "@maneman/web-kit/dates";
import { useRef, useState } from "react";
import { addressLine, given } from "@maneman/web-kit/address";
import type { Address } from "../api.ts";
import { profile } from "../content.ts";
import { focusIfLost } from "@maneman/ui/arrival";
import { AddressForm } from "./AddressForm.tsx";
import styles from "./profile.module.css";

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
  const [editing, setEditing] = useState(address === null);

  /** The form closes on the section's own heading, so the client lands where they were, not mid-page. */
  function closeForm() {
    setEditing(false);
    requestAnimationFrame(() => {
      heading.current?.scrollIntoView({ block: "start" });
      focusIfLost(heading.current);
    });
  }

  return (
    <section aria-labelledby="where">
      <h2 className={address === null ? hiddenLook : capsLook(styles.label)} id="where" ref={heading}>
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
            <p className={styles.muted}>{copy.noAddress}</p>
          ) : (
            <>
              <p className={styles.address}>{addressLine(address)}</p>
              {given(address.landmark) && (
                <dl className={styles.landmark}>
                  <dt className={styles.formLabel}>{copy.landmark}</dt>
                  <dd>{address.landmark}</dd>
                </dl>
              )}
              {address.access_notes !== null && <p className={styles.muted}>{address.access_notes}</p>}
              {givenToOps !== null && <p className={styles.muted}>{copy.givenToOps(longDate(givenToOps))}</p>}
              {!pinned && (
                <p className={styles.muted}>
                  {copy.unpinned}{" "}
                  <TextButton
                    className={styles.link}
                    onClick={() => {
                      setEditing(true);
                    }}
                  >
                    {copy.findBuilding}
                  </TextButton>
                </p>
              )}
            </>
          )}
          <TextButton
            tight
            className={styles.link}
            onClick={() => {
              setEditing(true);
            }}
          >
            <span>{address === null ? copy.addAddress : copy.editAddress}</span>
          </TextButton>
        </div>
      )}
    </section>
  );
}

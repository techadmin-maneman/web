// "Your address": the address and its access notes, and the sheet that changes them (./AddressSheet.tsx), open already
// for a client who has given none. An address the client gave ops on the phone says so, so the client can check what
// was typed for them (docs/decisions/0092-task-owners.md).

import { focusIfLost } from "@maneman/ui/arrival";
import { Button } from "@maneman/ui/Button";
import { Card } from "@maneman/ui/Card";
import { say } from "@maneman/ui/say";
import { typeLook } from "@maneman/ui/type";
import { SAID } from "@maneman/ui/words";
import { addressLine, given, missingParts } from "@maneman/web-kit/address";
import { longDate } from "@maneman/web-kit/dates";
import { useEffect, useRef, useState } from "react";
import type { Address } from "../api.ts";
import { profile as copy } from "../content.ts";
import { AddressSheet } from "./AddressSheet.tsx";
import { putAddressBack } from "./save-address.ts";
import styles from "./profile.module.css";

const MUTED_LOOK = typeLook("secondary", styles.quiet);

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
  /** Told the address as it now stands, saved or put back. */
  onSaved: (address: Address) => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [isOpen, setIsOpen] = useState(address === null);
  const openedBy = useRef<"page" | "button" | null>(isOpen ? "page" : null);
  // The sheet gives the keyboard back to the button that opened it. Where that has gone, or the sheet opened with the
  // page and gives it to whatever had it then, the heading takes it.
  useEffect(() => {
    if (isOpen) return;
    if (openedBy.current === "page") heading.current?.focus();
    else if (openedBy.current === "button") focusIfLost(heading.current);
    openedBy.current = null;
  }, [isOpen]);
  const open = () => {
    openedBy.current = "button";
    setIsOpen(true);
  };

  return (
    <Card as="section" labelledBy="where">
      <div className={styles.stack}>
        <h2 className={typeLook("card", styles.name)} id="where" ref={heading} tabIndex={-1}>
          {copy.where}
        </h2>
        {address === null ? (
          <p className={MUTED_LOOK}>{copy.noAddress}</p>
        ) : (
          <>
            <p className={typeLook("body", styles.said)}>{addressLine(address)}</p>
            {given(address.landmark) && (
              <dl className={styles.said}>
                <dt className={MUTED_LOOK}>{copy.landmark}</dt>
                <dd className={typeLook("body", styles.said)}>{address.landmark}</dd>
              </dl>
            )}
            {address.access_notes !== null && <p className={MUTED_LOOK}>{address.access_notes}</p>}
            {givenToOps !== null && <p className={MUTED_LOOK}>{copy.givenToOps(longDate(givenToOps))}</p>}
            {!pinned && (
              <>
                <p className={MUTED_LOOK}>{copy.unpinned}</p>
                <Button variant="secondary" size="control" onClick={open}>
                  {copy.findBuilding}
                </Button>
              </>
            )}
          </>
        )}
        <Button variant="secondary" size="control" onClick={open}>
          {address === null ? copy.addAddress : copy.editAddress}
        </Button>
      </div>
      {isOpen && (
        <AddressSheet
          address={address}
          saveLabel={copy.form.save}
          onSaved={(saved) => {
            setIsOpen(false);
            onSaved(saved);
            // One saved before a part was asked for would be refused.
            const mayUndo = address !== null && missingParts(address).length === 0;
            say({ words: SAID.saved, undo: mayUndo ? putAddressBack(address, saved, onSaved) : undefined });
          }}
          onClose={() => {
            setIsOpen(false);
          }}
        />
      )}
    </Card>
  );
}

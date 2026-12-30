// Where Book a visit (./BookVisit.tsx) stands while the client's address stops the visit, in place of its days: the
// address asked for with the form their own page has (./GivenAddress.tsx), or a pincode we do not come to, with a way to
// replace the address (docs/decisions/0079-an-address-before-a-slot.md). Someone who may not save one is told alone.

import { VERBS } from "@maneman/brand/action-icons";
import { focusIfLost } from "@maneman/ui/arrival";
import { DrawerStep } from "@maneman/ui/DrawerStep";
import { EmptyState } from "@maneman/ui/EmptyState";
import { IconButton } from "@maneman/ui/IconButton";
import { typeLook } from "@maneman/ui/type";
import { useEffect, useState } from "react";
import type { ClientRecord, VisitAvailability } from "../api.ts";
import { clients } from "../content.ts";
import { givenAddress } from "../content/given-address.ts";
import { useAccess } from "../lib/access.ts";
import { copy } from "./book-slot.ts";
import styles from "./book-visit.module.css";
import { GivenAddressForm } from "./GivenAddress.tsx";
import shared from "./visit-dialog.module.css";

export type SavedAddress = NonNullable<ClientRecord["address"]>;

export interface Stopped {
  readonly clientId: string;
  /** Null too to someone who may not open the client's record: `pincode` says whether there is one. */
  readonly address: VisitAvailability["address"];
  readonly pincode: VisitAvailability["address_pincode"];
  /** Whether the days are being read again, for an address just saved or another kind: what stopped it may not now. */
  readonly finding: boolean;
  readonly onSaved: (address: SavedAddress) => void;
}

const Finding = () => <p className={typeLook("body", shared.note)}>{copy.loading}</p>;

const useMaySave = () => useAccess().mayCall("POST /api/clients/{id}/address");

/** No address, or a part of it missing: the form, on what is saved. `titleId` is the drawer's title. */
export function AddressFirst(props: Stopped & { readonly titleId: string; readonly onCancel: () => void }) {
  const { address, finding, titleId } = props;
  const maySave = useMaySave();
  // What had the keyboard goes with the form, or went as it came: the drawer's title takes it, rather than nothing.
  useEffect(() => {
    focusIfLost(document.getElementById(titleId));
  }, [finding, titleId]);
  if (finding) return <Finding />;
  if (!maySave) {
    return (
      <EmptyState look="line" line={props.pincode === null ? clients.visits.noAddress : givenAddress.incomplete} />
    );
  }
  return (
    <GivenAddressForm
      titled
      clientId={props.clientId}
      address={address}
      onSaved={props.onSaved}
      onCancel={props.onCancel}
    />
  );
}

/** A pincode we do not come to, for this kind of visit, and the address replaced a step further in. */
export function NotServed({ clientId, address, pincode, finding, onSaved }: Stopped) {
  const [replacing, setReplacing] = useState(false);
  const maySave = useMaySave();
  const back = () => {
    setReplacing(false);
  };
  return (
    <div className={styles.notServed}>
      <div role="status">
        {finding ? <Finding /> : <EmptyState look="line" line={givenAddress.notServed(pincode ?? "")} />}
      </div>
      {maySave && !finding && (
        <IconButton
          size="small"
          d={VERBS.change}
          label={givenAddress.change}
          onClick={() => {
            setReplacing(true);
          }}
        />
      )}
      {replacing && (
        <DrawerStep title={givenAddress.title} onBack={back}>
          <GivenAddressForm
            clientId={clientId}
            address={address}
            onSaved={(saved) => {
              back();
              onSaved(saved);
            }}
            onCancel={back}
          />
        </DrawerStep>
      )}
    </div>
  );
}

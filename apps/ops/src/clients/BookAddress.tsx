// Where Book a visit (./BookVisit.tsx) stands while the client's address stops the visit, in place of its days: the
// address asked for with the form their own page has (./GivenAddress.tsx), or a pincode we do not come to, with a way to
// replace the address (docs/decisions/0079-an-address-before-a-slot.md). Someone who may not save one is told alone.

import { VERBS } from "@maneman/brand/action-icons";
import { focusIfLost } from "@maneman/ui/arrival";
import { DrawerStep } from "@maneman/ui/DrawerStep";
import { EmptyState } from "@maneman/ui/EmptyState";
import { IconButton } from "@maneman/ui/IconButton";
import { Refusal } from "@maneman/ui/Refusal";
import { typeLook } from "@maneman/ui/type";
import { hiddenLook } from "@maneman/ui/VisuallyHidden";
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
  /** Whether an address was saved over the form the drawer opened with, in place of which this now stands. */
  readonly given: boolean;
  readonly onSaved: (address: SavedAddress) => void;
}

interface AddressAsked extends Stopped {
  /** The drawer's title. */
  readonly titleId: string;
  /** Whether Book was pressed and refused for the address, which had been whole. */
  readonly refused: boolean;
  readonly onCancel: () => void;
}

/** Whether this member of staff may save one: never over an address that is there and withheld from them. */
function useMaySave({ address, pincode }: Stopped): boolean {
  const { mayCall } = useAccess();
  return mayCall("POST /api/clients/{id}/address") && (address !== null || pincode === null);
}

/** No address, or a part of it missing: the form, on what is saved, and over it why Book was refused, where it was. */
export function AddressFirst(props: AddressAsked) {
  const { address, finding, titleId } = props;
  const maySave = useMaySave(props);
  // What had the keyboard goes with the form, or went as it came: the drawer's title takes it, rather than nothing.
  useEffect(() => {
    focusIfLost(document.getElementById(titleId));
  }, [finding, titleId]);
  if (finding) return <p className={typeLook("body", shared.note)}>{copy.loading}</p>;
  const line = props.pincode === null ? clients.visits.noAddress : givenAddress.incomplete;
  const why = props.refused && <Refusal className={styles.why} said={line} />;
  if (!maySave) return props.refused ? why : <EmptyState look="line" line={line} />;
  return (
    <>
      {why}
      <GivenAddressForm
        titled
        clientId={props.clientId}
        address={address}
        onSaved={props.onSaved}
        onCancel={props.onCancel}
      />
    </>
  );
}

interface NotServedProps extends Stopped {
  /** Whether the address stops this kind of visit; where it does not, only what is read out stands here. */
  readonly stopped: boolean;
  /** Whether the read running has taken long enough to be seen. */
  readonly slow: boolean;
}

/**
 * A pincode we do not come to, for this kind of visit, and the address replaced a step further in. The status line
 * stays through every kind, so what it turns to is read out: the pincode, or the days being found.
 */
export function NotServed(props: NotServedProps) {
  const { clientId, address, pincode, finding, onSaved, stopped, slow } = props;
  const [replacing, setReplacing] = useState(false);
  // Replaced, the pincode is no longer theirs: it goes at once, where another kind leaves it until the read is slow.
  const [replaced, setReplaced] = useState(false);
  if (replaced && !finding) setReplaced(false);
  const maySave = useMaySave(props);
  // Only what a status line turns to is read out, so one that comes with its words in it comes as an alert.
  const [role] = useState(props.given && stopped ? "alert" : "status");
  const back = () => {
    setReplacing(false);
  };
  const looking = finding && (slow || replaced);
  const line = looking ? copy.loading : givenAddress.notServed(pincode ?? "");
  return (
    <div className={stopped ? styles.notServed : hiddenLook}>
      <div role={role}>{stopped ? <EmptyState look="line" line={line} /> : slow && copy.loading}</div>
      {stopped && maySave && !looking && (
        <div inert={finding}>
          <IconButton
            size="small"
            d={VERBS.change}
            label={givenAddress.change}
            onClick={() => {
              setReplacing(true);
            }}
          />
        </div>
      )}
      {stopped && replacing && (
        <DrawerStep title={givenAddress.title} onBack={back}>
          <GivenAddressForm
            clientId={clientId}
            address={address}
            onSaved={(saved) => {
              back();
              setReplaced(true);
              onSaved(saved);
            }}
            onCancel={back}
          />
        </DrawerStep>
      )}
    </div>
  );
}

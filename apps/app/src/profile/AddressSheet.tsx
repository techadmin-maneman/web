// "Your address", changed over the page it was asked from: Profile, or a booking's review. It opens on its first box, the
// building search.

import { useRef } from "react";
import type { Address } from "../api.ts";
import { profile } from "../content.ts";
import { EditSheet } from "../frame/EditSheet.tsx";
import { useAddressForm } from "./AddressForm.tsx";

export function AddressSheet(props: {
  /** Null for a client who has given none. */
  readonly address: Address | null;
  readonly saveLabel: string;
  readonly onSaved: (saved: Address) => void;
  /** Left without a save that is known of. `mayBeSaved`: one was sent, and its answer never came. */
  readonly onClose: (mayBeSaved: boolean) => void;
}) {
  const mayBeSaved = useRef(false);
  const { id, fields, problem, busy } = useAddressForm({
    address: props.address,
    onSaved: props.onSaved,
    onUnanswered: () => {
      mayBeSaved.current = true;
    },
  });
  return (
    <EditSheet
      title={profile.where}
      saveLabel={props.saveLabel}
      form={id}
      problem={problem}
      busy={busy}
      onClose={() => {
        props.onClose(mayBeSaved.current);
      }}
    >
      {fields}
    </EditSheet>
  );
}

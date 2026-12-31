// Changing the address from the review, in a sheet over it. A time is held for the address it was held at, so it is never
// paid for once another may be stored: the review goes in the same act as the sheet, the time is let go, and the times are
// read again, as a new address is saved, and however the sheet is left once a save of its own was never answered. Left
// with nothing sent, or a save refused, the review is as it was, the same time held.

import { useState, type Dispatch } from "react";
import { api, type Address, type Hold } from "../api.ts";
import { booking } from "../content.ts";
import { AddressSheet } from "../profile/index.ts";
import type { BookingEvent } from "./flow.ts";

export function useAddressChange(
  address: Address | null,
  sheet: {
    /** Whether a press on Pay went unanswered, and may still book the hold. */
    readonly pays: { readonly mayLand: (hold: Hold) => boolean };
    /** Leaves such a hold, and goes on once the API says that it is gone. */
    readonly leaveReview: (hold: Hold, by: "changeAddress", then: () => void) => void;
    readonly dispatch: Dispatch<BookingEvent>;
    /** The times read again. */
    readonly readTimes: () => Promise<void>;
  },
) {
  /** The address being changed, and the hold it would let go; null where it has gone already. */
  const [changing, setChanging] = useState<{ readonly address: Address | null; readonly hold: Hold | null } | null>(
    null,
  );

  const readAgain = async (hold: Hold | null) => {
    // At once: the API may take a minute to let the time go, and nothing may be paid on it meanwhile.
    sheet.dispatch({ kind: "asking" });
    // Gone first, so its own time is free as the times are read.
    if (hold !== null) await api.releaseHold(hold.id);
    await sheet.readTimes();
  };
  const change = (hold: Hold) => {
    if (!sheet.pays.mayLand(hold)) {
      setChanging({ address, hold });
      return;
    }
    sheet.leaveReview(hold, "changeAddress", () => {
      setChanging({ address, hold: null });
      void sheet.readTimes();
    });
  };
  const over = changing !== null && (
    <AddressSheet
      address={changing.address}
      saveLabel={booking.address.save}
      onSaved={() => {
        setChanging(null);
        void readAgain(changing.hold);
      }}
      onClose={(mayBeSaved) => {
        setChanging(null);
        if (mayBeSaved) void readAgain(changing.hold);
      }}
    />
  );
  return { change, over };
}

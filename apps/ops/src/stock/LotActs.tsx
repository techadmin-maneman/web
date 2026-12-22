// What is done about a lot from its row, on Stock's Expiring and on Quality's Value at risk: moved elsewhere, or written
// off. Each button opens the Record a movement drawer on that lot, where it is.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { RowButton } from "@maneman/ui/Button";
import { RowActions } from "@maneman/ui/Table";
import type { Stock } from "../api.ts";
import { stock as copy } from "../content/stock.ts";
import { stockViews } from "../content/stock-views.ts";
import { useAccess } from "../lib/access.ts";
import { RECORDING } from "./RecordMovement.tsx";
import { mayRecordAt, mayTransfer } from "./StockForm.tsx";

export type LotAct = "transfer" | "write_off";

const ACTS = ["transfer", "write_off"] as const satisfies readonly LotAct[];
const ICONS = { transfer: ACTION_ICONS.arrowRightLeft, write_off: ACTION_ICONS.packageX } as const;
const NAMES = { transfer: stockViews.expiring.transfer, write_off: stockViews.expiring.writeOff } as const;

/** What the person may do about a lot at a place: by their role alone while the stock (null) is not to hand. */
export function useLotActs(stock: Stock | null): (place: string) => readonly LotAct[] {
  const { mayCall } = useAccess();
  const acts = ACTS.filter(
    (act) => mayCall(RECORDING[act]) && (act === "write_off" || stock === null || mayTransfer(stock)),
  );
  return (place) => (stock === null || mayRecordAt(stock, place) ? acts : []);
}

export function LotActButtons(props: {
  readonly acts: readonly LotAct[];
  readonly lotCode: string;
  /** The place's name, as the row has it. */
  readonly place: string;
  readonly onAct: (act: LotAct) => void;
}) {
  return (
    <RowActions>
      {props.acts.map((act) => (
        <RowButton
          key={act}
          icon={ICONS[act]}
          aria-label={NAMES[act](props.lotCode, props.place)}
          onClick={() => {
            props.onAct(act);
          }}
        >
          {copy.record.kinds[act]}
        </RowButton>
      ))}
    </RowActions>
  );
}

// A client's payment's state on their Payments tab: its state as a badge, in the tones Money's Payments gives them,
// then what was kept of it; and a payment link's state the same way.

import { Badge } from "@maneman/ui/Badge";
import { CellDetail } from "@maneman/ui/Table";
import { indiaDate } from "@maneman/web-kit/dates";
import { rupees } from "@maneman/web-kit/money";
import { plainDate } from "@maneman/web-kit/plain-date";
import type { ClientPayment, ClientPaymentLink } from "../api.ts";
import { clients } from "../content.ts";
import styles from "./clients.module.css";
import { WholeWords } from "@maneman/ui/WholeWords";
import { STATE_TONES } from "../lib/state-tones.ts";

const copy = clients.payments;
const linkCopy = clients.links;

/**
 * What a late change or a charged no-show kept of a payment; null where nothing was kept, a dispute gave it back, or
 * ops refunded it all since.
 */
function keptOf(entry: ClientPayment): string | null {
  if (entry.kind === "refund" || entry.status === "refunded") return null;
  if (entry.charge !== null) return copy.kept(rupees(entry.charge.amount), copy.keptFor[entry.charge.change]);
  const charged = entry.no_show?.charge ?? null;
  if (charged === null || charged.kept === 0 || entry.no_show?.dispute === "refunded") return null;
  return copy.kept(rupees(charged.kept), copy.keptFor.no_show);
}

/** Its state as a badge, then what was kept of it. */
export function StateCell({ entry }: { entry: ClientPayment }) {
  const [words, tone] =
    entry.kind === "refund"
      ? [copy.refundStates[entry.status], STATE_TONES.refund[entry.status]]
      : [copy.paymentStates[entry.status], STATE_TONES.payment[entry.status]];
  const kept = keptOf(entry);
  return (
    <>
      <Badge tone={tone}>{words}</Badge>
      {kept !== null && (
        <CellDetail>
          <span className={styles.keptLine}>
            <WholeWords text={kept} />
          </span>
        </CellDetail>
      )}
    </>
  );
}

/** A payment link's state as a badge, paid with its day. */
export function LinkStateCell({ link }: { link: ClientPaymentLink }) {
  if (link.paid_at !== null)
    return <Badge tone={STATE_TONES.link.paid}>{linkCopy.paidOn(plainDate(indiaDate(link.paid_at)))}</Badge>;
  return <Badge tone={STATE_TONES.link[link.state]}>{linkCopy.states[link.state]}</Badge>;
}

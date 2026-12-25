// A client's bookings that refunded their payment by themselves, beneath their visits (./Visits.tsx).

import { typeLook } from "@maneman/ui/type";
import { plainDate } from "@maneman/web-kit/plain-date";
import { longDate } from "@maneman/web-kit/dates";
import { rupees } from "@maneman/web-kit/money";
import type { AutoRefund } from "../api.ts";
import { clients } from "../content.ts";
import styles from "./clients.module.css";

const copy = clients.visits;

/** Bookings that refunded their payment by themselves, and why, so ops can answer a client who asks. */
export function AutoRefunds({ refunds }: { refunds: readonly AutoRefund[] }) {
  if (refunds.length === 0) return null;
  const words = copy.autoRefunds;
  return (
    <section aria-labelledby="auto-refunds">
      <h3 className={typeLook("card", styles.sectionTitle)} id="auto-refunds">
        {words.title}
      </h3>
      <ul className={styles.refundList}>
        {refunds.map((refund) => (
          <li key={refund.hold_id} className={styles.refundItem}>
            <p className={styles.refundWhat}>
              {words.what(
                copy.types[refund.type],
                plainDate(refund.date),
                refund.amount === null ? null : rupees(refund.amount),
              )}
            </p>
            <p className={typeLook("body", styles.refundLine)}>
              {words.why(longDate(refund.refunded_at), words.reasons[refund.reason])}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

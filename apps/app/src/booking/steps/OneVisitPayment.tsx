// What a consultation and fit in one visit costs, as the review says it (./PayStep.tsx): no price before the visit,
// paid only once the client goes ahead, and how (docs/decisions/0361-prices-after-the-consultation.md).

import { booking, home } from "../../content.ts";
import { useSession } from "../../session.ts";
import styles from "../booking.module.css";

export function OneVisitPayment() {
  const { me } = useSession();
  return (
    <div className={styles.fact}>
      <dt>{booking.pay.payment}</dt>
      <dd>
        <span>{home.oneVisit.unpriced}</span>
        <span className={styles.factNote}>
          {me.booking.pay_before_fit ? home.oneVisit.paidInApp : home.oneVisit.paidBy}
        </span>
      </dd>
    </div>
  );
}

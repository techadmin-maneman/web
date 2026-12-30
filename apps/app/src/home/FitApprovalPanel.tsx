// The hair system the technician chose with the client, on Home's card while it waits for them
// (docs/decisions/0358-the-fit-is-paid-before-it-starts.md): what its price is made of, with their own discount code,
// then Approve and pay, which opens Checkout, or Not this one, which sends it back to the technician to choose again
// together (./fit-answers.ts). Only ever in the client's own app. Once Checkout says paid, the fit starts as soon as
// Razorpay's word lands, so Home is read every 3 seconds for a minute until it has. Each ask starts afresh: Home keys
// the panel by the ask.

import { Button } from "@maneman/ui/Button";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { Refusal } from "@maneman/ui/Refusal";
import { typeLook } from "@maneman/ui/type";
import { apiNow } from "@maneman/web-kit/clock";
import { listDate, yearInIndia } from "@maneman/web-kit/dates";
import { rupees } from "@maneman/web-kit/money";
import { useEffect } from "react";
import type { VisitSummary } from "../api.ts";
import { CodeSheet, PriceTable, type PriceRow } from "../booking/index.ts";
import { booking, live } from "../content.ts";
import { usage } from "../lib/usage.ts";
import { useFitAnswers, type Answered, type Approval } from "./fit-answers.ts";
import styles from "./live-card.module.css";

const copy = live.fitApproval;
const names = booking.priceTable;

/** Sent back to the technician, to choose again together. */
function Sent({ technician }: { technician: string }) {
  return (
    <div className={styles.panel} data-ground="card">
      <p className={typeLook("secondary", styles.panelLine)} role="status">
        {copy.sent(technician)}
      </p>
    </div>
  );
}

/** What came of the client's answer, said until Home is read again: that the fit starts, or that it went back. */
function Answer({ answered, technician }: { answered: Answered; technician: string }) {
  if (answered === "sent") return <Sent technician={technician} />;
  return (
    <p className={typeLook("secondary", styles.line)} role="status">
      {answered === "paid" ? copy.paid(technician) : copy.approved(technician)}
    </p>
  );
}

/**
 * The price before any code, part by part: none where it cannot be split, nor in a Home the phone kept from an earlier
 * release, which does not hold them.
 */
function partsOf({ list_parts: parts, add_ons: addOns }: Approval): readonly PriceRow[] {
  if (!parts) return [];
  return [
    { key: "hair-patch", name: names.hairPatch, amount: parts.hair_system.amount },
    { key: "service-visit", name: names.serviceVisit, amount: parts.service_visit.amount },
    ...addOns.map((addOn) => ({ key: addOn.code, name: addOn.name, amount: addOn.list_price.amount })),
  ];
}

/** The advance they paid, as what it takes off, by its day where that is known. */
function advanceOf({ advance, advance_paid_on: day }: Approval): readonly PriceRow[] {
  if (advance === null) return [];
  const paidOn = day ? listDate(day, yearInIndia(apiNow())) : null;
  return [{ key: "advance", name: names.advance(paidOn), amount: -advance }];
}

/** Asked: the price, Approve and pay, and Not this one; then what came of the answer. */
function Asked({ visit, approval, technician }: { visit: VisitSummary; approval: Approval; technician: string }) {
  const answers = useFitAnswers(visit.id, approval);
  const { shown, answered, doing, refused } = answers;
  // Home keys the panel by the ask, so each ask's quote is opened once.
  useEffect(() => {
    usage({ name: "fit_quote_opened" });
  }, []);
  if (answered !== null) return <Answer answered={answered} technician={technician} />;
  const { price, code } = shown;
  // What Approve and pay charges: the price less the paid advance, as the order is made.
  const due = price === null ? 0 : Math.max(0, price.amount - (shown.advance ?? 0));
  const isTyping = doing === "typing" || doing === "applying";
  return (
    <div className={styles.panel} data-ground="card">
      {price !== null && (price.amount > 0 || code !== null) && (
        <PriceTable
          rows={partsOf(shown)}
          code={{
            applied: code === null ? null : { code, amount: price.amount - (shown.list_price ?? price).amount },
            typing: isTyping,
            removing: doing === "removing",
            held: doing === "paying",
            onAdd: answers.addCode,
            onRemove: () => void answers.remove(),
          }}
          total={price.amount}
          after={advanceOf(shown)}
          toPay={shown.advance === null ? undefined : due}
        />
      )}
      {refused !== null && !isTyping && <Refusal said={refused} />}
      {price === null ? (
        <p className={typeLook("secondary", styles.panelLine)}>{copy.unpriced}</p>
      ) : (
        <Button
          variant="primary"
          size="action"
          settling={doing === "removing"}
          busy={doing === "paying"}
          onClick={() => void answers.approve()}
        >
          {due === 0 ? copy.approve : copy.pay(rupees(due))}
        </Button>
      )}
      <Button
        variant="secondary"
        size="control"
        settling={doing === "paying" || doing === "removing"}
        onClick={answers.ask}
      >
        {copy.notThisOne}
      </Button>
      {price !== null && price.amount > 0 && <p className={typeLook("caption", styles.refund)}>{copy.refund}</p>}
      {isTyping && (
        <CodeSheet
          applying={doing === "applying"}
          refused={refused}
          onChange={answers.retype}
          onApply={(typed) => void answers.apply(typed)}
          onClose={answers.leave}
        />
      )}
      {doing === "asking" && (
        <ConfirmSheet
          act="fit.not-this-one"
          yes={copy.notThisOne}
          body={copy.sent(technician)}
          onYes={answers.notThisOne}
          onNo={answers.leave}
        />
      )}
    </div>
  );
}

export function FitApprovalPanel({ visit, technician }: { visit: VisitSummary; technician: string }) {
  const approval = visit.fit_approval;
  if (approval?.state === "asked") return <Asked visit={visit} approval={approval} technician={technician} />;
  return approval?.state === "not_this_one" ? <Sent technician={technician} /> : null;
}

/** "Mane Man Natural, chosen with Imran": the card's line beneath its title while the hair system waits. */
export const chosenLine = (visit: VisitSummary, technician: string): string | null => {
  const approval = visit.fit_approval;
  return approval === null ? null : copy.line(approval.product_name ?? approval.product, technician);
};

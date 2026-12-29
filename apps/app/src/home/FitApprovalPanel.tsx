// The hair system the technician chose with the client, on Home's card while it waits for them
// (docs/decisions/0358-the-fit-is-paid-before-it-starts.md): their own discount code, then Approve and pay, which opens
// Checkout, or Not this one, which sends it back to the technician to choose again together. Only ever in the client's
// own app. Once Checkout says paid, the fit starts as soon as Razorpay's word lands, so Home is read every 3 seconds for
// a minute until it has. Each ask starts afresh: Home keys the panel by the ask.

import { Button } from "@maneman/ui/Button";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { during } from "@maneman/web-kit/mid-act";
import { rupees } from "@maneman/web-kit/money";
import { useEffect, useRef, useState } from "react";
import { api, type PriceParts, type VisitSummary } from "../api.ts";
import { CodeBox, type CodeCalls, loadCheckout, pay, type Paid } from "../booking/index.ts";
import { booking, live } from "../content.ts";
import { usage } from "../lib/usage.ts";
import { useSession } from "../session.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./live-card.module.css";

type Approval = NonNullable<VisitSummary["fit_approval"]>;

const copy = live.fitApproval;
const READ_EVERY_MS = 3_000;
const READS = 20;

/** Home read every 3 seconds, for a minute, while a payment Checkout took waits for Razorpay's word. */
function useReadWhilePaying(paying: boolean): void {
  const { refresh } = useSession();
  const readAgain = useRef(refresh);
  readAgain.current = refresh;
  useEffect(() => {
    if (!paying) return;
    let reads = 0;
    const timer = window.setInterval(() => {
      reads += 1;
      readAgain.current();
      if (reads === READS) window.clearInterval(timer);
    }, READ_EVERY_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [paying]);
}

/**
 * The approval as the panel shows it: as a code call just left it, until Home is read again and the approval read, a
 * newer object, takes over.
 */
function useShown(approval: Approval): [Approval, (changed: Approval) => void] {
  const [changed, setChanged] = useState<{ readonly over: Approval; readonly to: Approval } | null>(null);
  const shown = changed !== null && changed.over === approval ? changed.to : approval;
  const show = (to: Approval) => {
    setChanged({ over: approval, to });
  };
  return [shown, show];
}

/** Checkout on the hair system's order: paid, failed, or closed by the client. */
async function throughCheckout(checkout: Parameters<typeof pay>[0]): Promise<Paid> {
  const ready = await loadCheckout().then(
    () => true,
    () => false,
  );
  if (!ready) return "failed";
  return pay(checkout, null).catch(() => "failed" as const);
}

/** The client's own code on the hair system: Home is read again after each, the panel showing the answer meanwhile. */
function codeCalls(visitId: string, shown: Approval, show: (changed: Approval) => void, refresh: () => void) {
  const calls: CodeCalls = {
    enter: async (code) => {
      const answer = await api.enterFitCode(visitId, code);
      if (answer.ok) show(answer.body);
      refresh();
      return answer;
    },
    remove: async () => {
      const answer = await api.removeFitCode(visitId);
      // The parts were the code's; Home, read again, brings the list price's.
      if (answer.ok) show({ ...shown, code: null, price: shown.list_price ?? shown.price, parts: null });
      refresh();
      return answer;
    },
  };
  return calls;
}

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

type Answered = "paid" | "free" | "sent";

/** What came of the client's answer, said until Home is read again: that the fit starts, or that it went back. */
function Answer({ answered, technician }: { answered: Answered; technician: string }) {
  if (answered === "sent") return <Sent technician={technician} />;
  return (
    <p className={typeLook("secondary", styles.line)} role="status">
      {answered === "paid" ? copy.paid(technician) : copy.approved(technician)}
    </p>
  );
}

/** Approve and pay, through Checkout where there is anything to pay, and Not this one, once its question is answered. */
function useAnswers(visitId: string) {
  const { refresh } = useSession();
  const [busy, once] = useOneAtATime();
  const [failed, setFailed] = useState(false);
  const [isAsking, setIsAsking] = useState(false);
  const [answered, setAnswered] = useState<Answered | null>(null);
  useReadWhilePaying(answered === "paid");
  const askAndPay = async () => {
    setFailed(false);
    const answer = await api.payForFit(visitId);
    if (!answer.ok) {
      setFailed(true);
      refresh();
      return;
    }
    if (answer.body.kind !== "pay") {
      usage({ name: "fit_approved" });
      setAnswered(answer.body.kind);
      refresh();
      return;
    }
    const outcome = await throughCheckout(answer.body.checkout);
    if (outcome === "paid") {
      usage({ name: "fit_approved" });
      setAnswered("paid");
    }
    setFailed(outcome === "failed");
  };
  const approve = () => once(() => during("paying", askAndPay));
  /** Refused, the visit may have moved on: Home says how it stands. */
  const notThisOne = async () => {
    const answer = await api.fitNotThisOne(visitId);
    if (answer.ok) setAnswered("sent");
    refresh();
    return answer.ok ? null : copy.failed;
  };
  const ask = (asks: boolean) => {
    setFailed(false);
    setIsAsking(asks);
  };
  return { busy, failed, answered, approve, isAsking, ask, notThisOne };
}

/**
 * What the price is made of, above Approve and pay: the hair system, the code off it, and the service visit; and each
 * add-on booked with the visit, on its own line.
 */
function Parts({ parts, addOns }: { parts: PriceParts; addOns: Approval["add_ons"] }) {
  return (
    <div>
      <p className={typeLook("caption", styles.panelNote)}>
        {booking.service.hairSystemPart(rupees(parts.hair_system.amount))}
      </p>
      <p className={typeLook("caption", styles.panelNote)}>
        {booking.service.serviceVisitPart(rupees(parts.service_visit.amount))}
      </p>
      {addOns.map((addOn) => (
        <p key={addOn.code} className={typeLook("caption", styles.panelNote)}>
          {booking.service.addOnPart(addOn.name, rupees(addOn.price.amount))}
        </p>
      ))}
    </div>
  );
}

/** Asked: the code, Approve and pay, and Not this one; then what came of the answer. */
function Asked({ visit, approval, technician }: { visit: VisitSummary; approval: Approval; technician: string }) {
  const { refresh } = useSession();
  const { busy, failed, answered, approve, isAsking, ask, notThisOne } = useAnswers(visit.id);
  const [codeSending, setCodeSending] = useState(false);
  const [shown, show] = useShown(approval);
  // Home keys the panel by the ask, so each ask's quote is opened once.
  useEffect(() => {
    usage({ name: "fit_quote_opened" });
  }, []);
  if (answered !== null) return <Answer answered={answered} technician={technician} />;
  const price = shown.price;
  // What Approve and pay charges: the price less the paid advance, as the order is made.
  const due = price === null ? 0 : Math.max(0, price.amount - (shown.advance ?? 0));
  return (
    <div className={styles.panel} data-ground="card">
      {price !== null && (
        <CodeBox
          coded={{ price, code: shown.code, listPrice: shown.list_price }}
          calls={codeCalls(visit.id, shown, show, refresh)}
          busy={busy}
          onSending={setCodeSending}
        />
      )}
      {price !== null && price.amount > 0 && shown.parts !== null && (
        <Parts parts={shown.parts} addOns={shown.add_ons} />
      )}
      {price !== null && shown.advance !== null && (
        <p className={typeLook("caption", styles.panelNote)}>{copy.advancePaid(rupees(shown.advance))}</p>
      )}
      {price === null ? (
        <p className={typeLook("secondary", styles.panelLine)}>{copy.unpriced}</p>
      ) : (
        <Button
          variant="primary"
          size="action"
          settling={codeSending && !busy}
          busy={busy}
          onClick={() => void approve()}
        >
          {due === 0 ? copy.approve : copy.pay(rupees(due))}
        </Button>
      )}
      {price !== null && price.amount > 0 && <p className={typeLook("caption", styles.panelNote)}>{copy.refund}</p>}
      <Button
        variant="secondary"
        size="control"
        settling={busy || codeSending}
        onClick={() => {
          ask(true);
        }}
      >
        {copy.notThisOne}
      </Button>
      {isAsking && (
        <ConfirmSheet
          act="fit.not-this-one"
          yes={copy.notThisOne}
          body={copy.sent(technician)}
          onYes={notThisOne}
          onNo={() => {
            ask(false);
          }}
        />
      )}
      {failed && (
        <p className={typeLook("secondary", styles.problem)} role="alert">
          {copy.failed}
        </p>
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

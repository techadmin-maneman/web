// A one visit's hair system, sent to the client to approve and pay for in their own app before the fit starts
// (docs/decisions/0358-the-fit-is-paid-before-it-starts.md). The step's action sends the ask, through the outbox, as the
// sign-off's does; while the client is to pay, the card is read again, and the technician may ask Razorpay at once.
// Never an amount.

import { ProblemCard } from "@maneman/ui/ProblemCard";
import { Button } from "@maneman/ui/Button";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useEffect, useState, type ReactNode } from "react";
import { api, type Job } from "../api.ts";
import { fitApproval as copy, oneVisit } from "../content.ts";
import { useSyncWords } from "../frame/SyncLabel.tsx";
import { useSession } from "../session.ts";
import { dropOtherAsk } from "../store/fit-asks.ts";
import { queue, replay, type Queued } from "../store/outbox.ts";
import { AskWaiting } from "./AskWaiting.tsx";
import { fitStandingOf, holdsAsk, type FitStanding } from "./fit-approval-standing.ts";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import styles from "./fit-approval.module.css";

/** How often the card is read again while the client is to pay. */
const LISTEN_MS = 5_000;

/** Sends what the phone queued now, where there is signal; the outbox tries again itself where there is none. */
async function queueAndSend(...args: Parameters<typeof queue>): Promise<void> {
  await queue(...args);
  void replay();
}

/** Focus on the radio rows named, the one checked or else the first, once the panel that was pressed has gone. */
function focusRows(name: string): void {
  requestAnimationFrame(() => {
    const rows = `input[name="${name}"]`;
    (
      document.querySelector<HTMLInputElement>(`${rows}:checked`) ?? document.querySelector<HTMLInputElement>(rows)
    )?.focus();
  });
}

/**
 * Whether the card on screen was read before the ask the phone held for this hair system went: it is still asked, till
 * the next card read counts it, so the step never offers to send it twice. A refused ask is read again as well.
 */
function useAskGoing(job: Job, product: string | null, queued: readonly Queued[]): boolean {
  const holding = product !== null && holdsAsk(job, product, queued);
  const [was, setWas] = useState<{ product: string | null; holding: boolean; card: Job | null }>({
    product,
    holding,
    card: null,
  });
  if (was.product !== product || was.holding !== holding) {
    setWas({ product, holding, card: was.product === product && was.holding && !holding ? job : null });
  }
  return was.product === product && !holding && was.card === job;
}

/** What it waits on: the client's payment, or ops giving back another hair system's. */
const UNFINISHED: Partial<Record<FitStanding, string>> = { asked: copy.unfinished, other_paid: copy.refundFirst };

/**
 * The step's part in the ask for the hair system to be paid for first, null for none: where it stands, the action's
 * words and what it waits on, and the send. While the client is to pay, or ops to give another payment back, the card
 * is read again, the last one standing.
 */
export function useFitAsk(
  job: Job,
  product: string | null,
  listen: { readonly queued: readonly Queued[]; readonly readAgain: () => void },
) {
  const read = product === null ? null : fitStandingOf(job, product, listen.queued);
  const going = useAskGoing(job, product, listen.queued);
  const standing = going && (read === "unasked" || read === "not_this_one") ? "asked" : read;
  const [busy, once] = useOneAtATime();
  const { readAgain } = listen;
  useEffect(() => {
    if (standing !== "asked" && standing !== "other_paid") return;
    const timer = setInterval(readAgain, LISTEN_MS);
    return () => {
      clearInterval(timer);
    };
  }, [standing, readAgain]);
  const sends = standing === "unasked" || standing === "not_this_one";
  const sync = useSyncWords(job.id);
  const held = standing === "asked" && product !== null && holdsAsk(job, product, listen.queued);
  const unsent = held ? sync : null;
  const waitsOn = standing === null ? undefined : UNFINISHED[standing];
  return {
    standing,
    /** What there is to upload before the client is asked, while the ask is on the phone; null otherwise. */
    unsent,
    sends,
    busy,
    // Another hair system paid for waits, dimmed, until ops give that payment back; the card then lets it go.
    action: sends || standing === "other_paid" ? copy.send : undefined,
    unfinished: unsent ?? waitsOn,
    send: () =>
      once(async () => {
        if (product === null) return;
        // The ask held for another hair system goes, so the one chosen last is asked.
        await dropOtherAsk(job.id, { product });
        await queueAndSend("fit_approval", job.id, { product }, job.starts_at);
      }),
  };
}

/** Asks Razorpay whether the client has paid, and says what came of it where they have not: not before they are asked. */
function CheckPayment({ job, asked, readAgain }: { job: Job; asked: boolean; readAgain: () => void }) {
  const { offline } = useSession();
  const [busy, once] = useOneAtATime();
  const [said, setSaid] = useState<string | null>(null);
  const words = busy ? copy.checking : copy.check;
  const check = () =>
    once(async () => {
      setSaid(null);
      const answer = await api.checkFitPayment(job.id);
      if (answer.ok) {
        setSaid(answer.body.state === "paid" || answer.body.state === "free" ? null : copy.notPaid);
        readAgain();
      } else if (answer.code === "rate_limited") setSaid(copy.failed.rate_limited);
      else setSaid(answer.code === "offline" ? copy.failed.offline : copy.failed.unknown);
    });
  return (
    <>
      <Button
        variant="secondary"
        size="small"
        inRow
        busy={busy}
        disabled={offline || !asked}
        onClick={() => void check()}
      >
        {offline ? copy.needsSignal : words}
      </Button>
      {said !== null && (
        <p className={typeLook("body", styles.line)} role="status">
          {said}
        </p>
      )}
    </>
  );
}

/** A way on beneath the panel, a gloved tap high, as the step's other small buttons. */
function Way({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <Button variant="secondary" size="small" inRow onClick={onClick}>
      {children}
    </Button>
  );
}

/** Where it stands, said as it changes: one region whose words change, so "Paid. Start the fit." is heard. */
function StandingWords(props: { jobId: string; standing: FitStanding; unsent: string | null }) {
  const { jobId, standing, unsent } = props;
  return (
    <div className={styles.status} role="status">
      {standing === "asked" && (
        <AskWaiting jobId={jobId} title={copy.waiting} line={copy.waitingLine} unsent={unsent} />
      )}
      {(standing === "paid" || standing === "free") && (
        <p className={typeLook("body", classes(strong, styles.done))}>{standing === "paid" ? copy.paid : copy.free}</p>
      )}
    </div>
  );
}

export function FitApproval(props: {
  readonly job: Job;
  readonly standing: FitStanding;
  /** What there is to upload before the client is asked; null once they are. */
  readonly unsent: string | null;
  readonly readAgain: () => void;
  /** Choose another hair system. */
  readonly onChange: () => void;
  /** The client decided against the fit. */
  readonly onDecline: () => void;
  /** The client cannot pay in the app: the fit is booked for another day, and the visit ends as a consultation. */
  readonly onCannotPay: () => void;
}) {
  const { job, standing, unsent } = props;
  const change = () => {
    props.onChange();
    focusRows("client-choice");
  };
  const cannotPay = (
    <Way
      onClick={() => {
        props.onCannotPay();
        focusRows("when");
      }}
    >
      {copy.cannotPay}
    </Way>
  );
  // Once sent, another may be chosen: while the client is to pay, after they asked for another, or after another was paid.
  const changes = standing === "asked" || standing === "not_this_one" || standing === "other_paid";
  const paidFor = job.products.find((one) => one.tier === job.fit_approval?.product)?.name ?? oneVisit.chosenProduct;
  return (
    <div className={styles.content}>
      <StandingWords jobId={job.id} standing={standing} unsent={unsent} />
      {standing === "not_this_one" && <ProblemCard live className={styles.flag} title={copy.notThisOne} />}
      {standing === "other_paid" && <ProblemCard live className={styles.flag} title={copy.paidFor(paidFor)} />}
      <div className={styles.ways}>
        {standing === "asked" && <CheckPayment job={job} asked={unsent === null} readAgain={props.readAgain} />}
        {changes && <Way onClick={change}>{copy.change}</Way>}
        {standing === "asked" && (
          <Way
            onClick={() => {
              props.onDecline();
              focusRows("client-choice");
            }}
          >
            {oneVisit.declined}
          </Way>
        )}
        {standing !== "paid" && standing !== "free" && standing !== "other_paid" && cannotPay}
      </div>
    </div>
  );
}

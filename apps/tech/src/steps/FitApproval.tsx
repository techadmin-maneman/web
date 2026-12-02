// A one visit's hair system, sent to the client to approve and pay for in their own app before the fit starts
// (docs/decisions/0358-the-fit-is-paid-before-it-starts.md). The step's action sends the ask, through the outbox, as the
// sign-off's does; while the client is to pay, the card is read again, and the technician may ask Razorpay at once.
// Never an amount.

import { ProblemCard } from "@maneman/ui/ProblemCard";
import { TextButton } from "@maneman/ui/TextLink";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useEffect, useState, type ReactNode } from "react";
import { api, type Job } from "../api.ts";
import { fitApproval as copy, oneVisit } from "../content.ts";
import { useSession } from "../session.ts";
import { dropOtherAsk } from "../store/fit-asks.ts";
import { queue, replay, type Queued } from "../store/outbox.ts";
import { fitStandingOf, type FitStanding } from "./fit-approval-standing.ts";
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
 * The step's part in the ask for the hair system to be paid for first, null for none: where it stands, the action's
 * words and what it waits on, and the send. While the client is to pay, the card is read again, the last one standing.
 */
export function useFitAsk(
  job: Job,
  product: string | null,
  listen: { readonly queued: readonly Queued[]; readonly readAgain: () => void },
) {
  const standing = product === null ? null : fitStandingOf(job, product, listen.queued);
  const [busy, once] = useOneAtATime();
  const { readAgain } = listen;
  useEffect(() => {
    if (standing !== "asked") return;
    const timer = setInterval(readAgain, LISTEN_MS);
    return () => {
      clearInterval(timer);
    };
  }, [standing, readAgain]);
  // Another hair system paid for is sent once ops give that payment back; till then the API answers it unchanged.
  const sends = standing === "unasked" || standing === "not_this_one" || standing === "other_paid";
  return {
    standing,
    sends,
    busy,
    action: sends ? copy.send : undefined,
    unfinished: standing === "asked" ? copy.unfinished : undefined,
    send: () =>
      void once(async () => {
        if (product === null) return;
        // The ask held for another hair system goes, so the one chosen last is asked.
        await dropOtherAsk(job.id, { product });
        await queueAndSend("fit_approval", job.id, { product }, job.starts_at);
      }),
  };
}

/** Asks Razorpay whether the client has paid, and says what came of it where they have not. */
function CheckPayment({ job, readAgain }: { job: Job; readAgain: () => void }) {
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
      <TextButton className={styles.link} busy={busy} disabled={offline} onClick={() => void check()}>
        {offline ? copy.needsSignal : words}
      </TextButton>
      {said !== null && (
        <p className={styles.line} role="status">
          {said}
        </p>
      )}
    </>
  );
}

/** A way on beneath the panel, a gloved tap high, as the step's other links. */
function Way({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <TextButton className={styles.link} onClick={onClick}>
      {children}
    </TextButton>
  );
}

/** Where it stands, said as it changes: one region whose words change, so "Paid. Start the fit." is heard. */
function StandingWords({ standing }: { standing: FitStanding }) {
  return (
    <div className={styles.status} role="status">
      {standing === "asked" && (
        <div className={styles.waiting}>
          <p className={styles.waitingTitle}>{copy.waiting}</p>
          <p className={styles.line}>{copy.waitingLine}</p>
        </div>
      )}
      {(standing === "paid" || standing === "free") && (
        <p className={styles.done}>{standing === "paid" ? copy.paid : copy.free}</p>
      )}
    </div>
  );
}

export function FitApproval(props: {
  readonly job: Job;
  readonly standing: FitStanding;
  readonly readAgain: () => void;
  /** Choose another hair system. */
  readonly onChange: () => void;
  /** The client decided against the fit. */
  readonly onDecline: () => void;
  /** The client cannot pay in the app: the fit is booked for another day, and the visit ends as a consultation. */
  readonly onCannotPay: () => void;
}) {
  const { job, standing } = props;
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
  const paidFor = job.products.find((one) => one.tier === job.fit_approval?.product)?.name ?? oneVisit.chosenProduct;
  return (
    <div className={styles.content}>
      <StandingWords standing={standing} />
      {standing === "not_this_one" && <ProblemCard live className={styles.flag} title={copy.notThisOne} />}
      {standing === "other_paid" && <ProblemCard live className={styles.flag} title={copy.paidFor(paidFor)} />}
      <div className={styles.ways}>
        {standing === "asked" && <CheckPayment job={job} readAgain={props.readAgain} />}
        {(standing === "asked" || standing === "other_paid") && <Way onClick={change}>{copy.change}</Way>}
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

// A one visit's hair system, sent to the client to approve and pay for in their own app before the fit starts
// (docs/decisions/0358-the-fit-is-paid-before-it-starts.md). The ask goes through the outbox; while the client is to
// pay, the screen reads the card again, and the technician may ask Razorpay at once. Never an amount.

import { Button } from "@maneman/ui/Button";
import { ProblemCard } from "@maneman/ui/ProblemCard";
import { TextButton } from "@maneman/ui/TextLink";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useEffect, useState } from "react";
import { api, type Job } from "../api.ts";
import { fitApproval as copy } from "../content.ts";
import { queue, replay, type Queued } from "../store/outbox.ts";
import { fitStandingOf } from "./fit-approval-standing.ts";
import styles from "./fit-approval.module.css";

/** How often the card is read again while the client is to pay. */
const LISTEN_MS = 5_000;

/** Sends what the phone queued now, where there is signal; the outbox tries again itself where there is none. */
async function queueAndSend(...args: Parameters<typeof queue>): Promise<void> {
  await queue(...args);
  void replay();
}

/** Asks Razorpay whether the client has paid, and what it says when they have not. */
function CheckPayment({ job, retry }: { job: Job; retry: () => void }) {
  const [busy, once] = useOneAtATime();
  const [said, setSaid] = useState<string | null>(null);
  return (
    <>
      <TextButton
        busy={busy}
        onClick={() =>
          void once(async () => {
            const answer = await api.checkFitPayment(job.id);
            if (!answer.ok) {
              setSaid(copy.needsSignal);
              return;
            }
            setSaid(answer.body.state === "paid" || answer.body.state === "free" ? null : copy.notPaid);
            retry();
          })
        }
      >
        {busy ? copy.checking : copy.check}
      </TextButton>
      {said !== null && (
        <p className={styles.line} role="status">
          {said}
        </p>
      )}
    </>
  );
}

export function FitApproval(props: {
  readonly job: Job;
  /** The hair system chosen, by its tier. */
  readonly product: string;
  readonly queued: readonly Queued[];
  readonly retry: () => void;
  /** Choose another hair system. */
  readonly onChange: () => void;
  /** The client cannot pay in the app: the fit is booked for another day, and the visit ends as a consultation. */
  readonly onCannotPay: () => void;
}) {
  const { job, product, queued, retry } = props;
  const standing = fitStandingOf(job, product, queued);
  const [busy, once] = useOneAtATime();
  useEffect(() => {
    if (standing !== "asked") return;
    const timer = setInterval(retry, LISTEN_MS);
    return () => {
      clearInterval(timer);
    };
  }, [standing, retry]);

  if (standing === "paid" || standing === "free") {
    return (
      <div className={styles.content}>
        <p className={styles.done}>{standing === "paid" ? copy.paid : copy.free}</p>
      </div>
    );
  }
  if (standing === "other_paid") {
    const paidFor = job.products.find((one) => one.tier === job.fit_approval?.product)?.name ?? "";
    return (
      <div className={styles.content}>
        <ProblemCard className={styles.flag} title={copy.paidFor(paidFor)} />
      </div>
    );
  }
  const send = () =>
    once(async () => {
      await queueAndSend("fit_approval", job.id, { product }, job.starts_at);
    });
  return (
    <div className={styles.content}>
      {standing === "not_this_one" && <ProblemCard className={styles.flag} title={copy.notThisOne} />}
      {standing === "asked" ? (
        <div className={styles.waiting} role="status">
          <p className={styles.waitingTitle}>{copy.waiting}</p>
          <p className={styles.line}>{copy.waitingLine}</p>
        </div>
      ) : (
        <Button variant="primary" size="action" busy={busy} onClick={() => void send()}>
          {copy.send}
        </Button>
      )}
      <div className={styles.ways}>
        {standing === "asked" && <CheckPayment job={job} retry={retry} />}
        <TextButton onClick={props.onChange}>{copy.change}</TextButton>
        <TextButton onClick={props.onCannotPay}>{copy.cannotPay}</TextButton>
      </div>
    </div>
  );
}

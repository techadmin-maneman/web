// The wait before a service of a patch we did not supply (docs/decisions/0406-service-your-own-patch.md), in the place
// of its tasks (./Checklist.tsx): the client accepts one line in their own app, and the tasks start once they have.
// Opening the step asks them, where this visit has not yet; the ask goes through the outbox, and the card is read again
// while it waits, as ./SignOff.tsx does.

import { Card } from "@maneman/ui/Card";
import { Button } from "@maneman/ui/Button";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { rupees } from "@maneman/web-kit/money";
import { useCallback, useEffect, useRef } from "react";
import type { Job } from "../api.ts";
import { ownPatch as copy } from "../content.ts";
import { useSyncWords } from "../frame/SyncLabel.tsx";
import { queue, replay, type Queued } from "../store/outbox.ts";
import { AskWaiting } from "./AskWaiting.tsx";
import { changedAt, ownPatchOf } from "./own-patch-standing.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./own-patch.module.css";

/** How often the card is read again while the client is still to answer. */
const LISTEN_MS = 5_000;

/**
 * What there is to upload while the ask is on the phone, on its way or stopped; null once it has gone. One that stopped
 * is put right where what stopped is (../waiting/WaitingScreen.tsx).
 */
export function useUnsentAsk(job: Job, queued: readonly Queued[]): string | null {
  const sync = useSyncWords(job.id);
  return queued.some((event) => event.job_id === job.id && event.kind === "own_patch_request") ? sync : null;
}

export function OwnPatchAsk(props: {
  readonly job: Job;
  readonly unsent: string | null;
  /** The step's action was pressed while the client is still to answer. */
  readonly isMissed: boolean;
  readonly readAgain: () => void;
  /** Lets a refused close go, which the ask would wait behind. */
  readonly onAskAgain: () => Promise<void>;
}) {
  const { job, unsent, readAgain, onAskAgain } = props;
  const held = unsent !== null;
  const [busy, once] = useOneAtATime();
  const { id, starts_at: startsAt } = job;
  const send = useCallback(async () => {
    await queue("own_patch_request", id, {}, startsAt);
    void replay();
  }, [id, startsAt]);

  const price = changedAt(job);
  const unasked = !held && ownPatchOf(job)?.asked_at === null;
  // Once, as the step opens: the phone lets an ask go before the card, read again, says it was asked.
  const opened = useRef(false);
  useEffect(() => {
    if (!unasked || opened.current) return;
    opened.current = true;
    // A phone that would not keep it says so itself (../frame/Banners.tsx), and Send again stays.
    send().catch(() => undefined);
  }, [unasked, send]);
  useEffect(() => {
    const timer = setInterval(readAgain, LISTEN_MS);
    return () => {
      clearInterval(timer);
    };
  }, [readAgain]);

  const askAgain = async () => {
    await onAskAgain();
    await send();
  };
  return (
    <Card>
      <div role="status">
        <AskWaiting
          jobId={job.id}
          title={copy.waiting}
          line={copy.waitingLine}
          unsent={unsent}
          isMissed={props.isMissed}
        />
      </div>
      <Button
        variant="secondary"
        size="small"
        inRow
        className={styles.again}
        busy={busy}
        disabled={held}
        onClick={() => void once(askAgain)}
      >
        {copy.sendAgain}
      </Button>
      <h2 className={typeLook("card", styles.title)}>{copy.accepts}</h2>
      <p className={typeLook("body", styles.line)}>{copy.line}</p>
      {price !== null && (
        <p className={typeLook("body", styles.line)}>{price === 0 ? copy.free : copy.price(rupees(price))}</p>
      )}
    </Card>
  );
}

/**
 * Over the first task of a demo changed into the service: the client agreed, and where the payment link stands, or
 * that there is nothing to pay.
 */
export function Agreed({ job }: { readonly job: Job }) {
  const price = changedAt(job);
  if (price === null) return null;
  const link = job.payment_link;
  const unsent = price === 0 && link === null ? copy.free : copy.linkNotMade;
  const sent = (link?.url ?? null) === null ? unsent : copy.linkSent;
  return (
    <Card>
      <div role="status">
        <AskWaiting
          jobId={job.id}
          title={copy.agreed}
          isDone
          line={link?.paid === true ? copy.linkPaid : sent}
          unsent={null}
        />
      </div>
    </Card>
  );
}

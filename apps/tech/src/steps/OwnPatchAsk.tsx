// The wait before a service of a patch we did not supply (docs/decisions/0406-service-your-own-patch.md): the client
// accepts one line in their own app, and the tasks start once they have. Opening the step asks them, where this visit
// has not yet; the ask goes through the outbox, and the card is read again while it waits, as ./SignOff.tsx does.

import { TextButton } from "@maneman/ui/TextLink";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useCallback, useEffect, useRef } from "react";
import type { Job } from "../api.ts";
import { ownPatch as copy, visit } from "../content.ts";
import { useSyncWords } from "../frame/SyncLabel.tsx";
import { queue, replay, type Queued } from "../store/outbox.ts";
import { AskWaiting } from "./AskWaiting.tsx";
import { ownPatchOf } from "./own-patch-standing.ts";
import { StepFrame } from "./StepFrame.tsx";
import styles from "./own-patch.module.css";

/** How often the card is read again while the client is still to answer. */
const LISTEN_MS = 5_000;

export function OwnPatchAsk(props: {
  readonly job: Job;
  readonly title: string;
  readonly queued: readonly Queued[];
  readonly readAgain: () => void;
  readonly onBack: () => void;
}) {
  const { job, queued, readAgain } = props;
  // Still on the phone, on its way or stopped: it is put right where what stopped is (../waiting/WaitingScreen.tsx).
  const held = queued.some((event) => event.job_id === job.id && event.kind === "own_patch_request");
  const sync = useSyncWords(job.id);
  const unsent = held ? sync : null;
  const [busy, once] = useOneAtATime();
  const { id, starts_at: startsAt } = job;
  const send = useCallback(async () => {
    await queue("own_patch_request", id, {}, startsAt);
    void replay();
  }, [id, startsAt]);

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

  return (
    <StepFrame
      job={job}
      title={props.title}
      action={visit.nextTask}
      ready={false}
      unfinished={unsent ?? copy.waiting}
      onBack={props.onBack}
      onAction={() => undefined}
    >
      <div className={styles.content}>
        <div role="status">
          <AskWaiting jobId={job.id} title={copy.waiting} line={copy.waitingLine} unsent={unsent} />
        </div>
        <TextButton className={styles.again} disabled={held || busy} onClick={() => void once(send)}>
          {copy.sendAgain}
        </TextButton>
        <h2 className={styles.title}>{copy.accepts}</h2>
        <p className={styles.line}>{copy.line}</p>
      </div>
    </StepFrame>
  );
}

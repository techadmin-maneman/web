// The client's sign-off of a fit (docs/decisions/0254-client-signs-off-the-fit.md), after the after photos and before
// the outcome: the technician asks, and the client answers in their own app, the only place they sign, which this
// screen hears of by reading the card again while it waits. A flag says what isn't right, and once it is put right the
// technician asks again. A client who will not or cannot sign is recorded with why. The ask and the decline go through
// the outbox, so both work with no signal.

import { Card } from "@maneman/ui/Card";
import { Button } from "@maneman/ui/Button";
import { Field, TextArea } from "@maneman/ui/Field";
import { ProblemCard } from "@maneman/ui/ProblemCard";
import { Sheet } from "@maneman/ui/Sheet";
import { useMissing } from "@maneman/ui/useMissing";
import { useEffect, useState } from "react";
import type { Job } from "../api.ts";
import { signOff as copy, visit } from "../content.ts";
import { JobFailed } from "../frame/JobFailed.tsx";
import { ScreenLoading } from "../frame/States.tsx";
import { useSyncWords } from "../frame/SyncLabel.tsx";
import { useSheetKeeps } from "../lib/useSheetKeeps.ts";
import { stamp } from "../lib/when.ts";
import { follow, stepPath } from "../route.ts";
import { queue, replay, type Queued } from "../store/outbox.ts";
import { AskWaiting } from "./AskWaiting.tsx";
import { StepFrame } from "./StepFrame.tsx";
import { declinedWhy, heldOf, standingOf, type Standing } from "./sign-off-standing.ts";
import { useStep } from "./useStep.ts";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import styles from "./sign-off.module.css";

/** How often the card is read again while the client is still to answer. */
const LISTEN_MS = 10_000;

/** Sends what the phone queued now, where there is signal; the outbox tries again itself where there is none. */
async function queueAndSend(...args: Parameters<typeof queue>): Promise<void> {
  await queue(...args);
  void replay();
}

/** The client will not sign: why, which ops are given as a Tasks row, and the fit may close. */
function DeclineSheet({ job, onDone, onClose }: { job: Job; onDone: () => void; onClose: () => void }) {
  const [why, setWhy] = useState("");
  const [busy, keep] = useSheetKeeps(onClose);
  const missing = useMissing({ why: why.trim() === "" ? "" : null });
  return (
    <Sheet
      title={copy.decline.title}
      closeLabel={copy.decline.close}
      held={busy}
      foot={
        <Button
          variant="primary"
          size="action"
          busy={busy}
          onClick={missing.press(() =>
            keep(async () => {
              await queueAndSend("sign_off_declined", job.id, { reason: why.trim() }, job.starts_at);
              onDone();
            }),
          )}
        >
          {copy.decline.record}
        </Button>
      }
      onClose={onClose}
    >
      <div className={styles.panel}>
        <Field label={copy.decline.why} error={missing.at("why")}>
          {(control) => (
            <TextArea
              {...control}
              count
              required
              disabled={busy}
              maxLength={300}
              value={why}
              onChange={(event) => {
                setWhy(event.target.value);
              }}
            />
          )}
        </Field>
      </div>
    </Sheet>
  );
}

/** What the screen says of the sign-off, as it stands, in the words the card has or the phone holds. */
function StandingLine(props: {
  job: Job;
  standing: Standing;
  held: Queued | undefined;
  /** What there is to upload before the sign-off's latest write goes; null once it has. */
  unsent: string | null;
  isMissed: boolean;
}) {
  const { job, standing, held } = props;
  const signOff = job.sign_off;
  if (standing === "flagged") {
    const what = signOff?.flag_text ?? "";
    return (
      <ProblemCard className={styles.flag} title={copy.flagged}>
        {what === "" ? undefined : what}
      </ProblemCard>
    );
  }
  if (standing === "signed") {
    const at = signOff?.signed_at ?? null;
    return (
      <p className={typeLook("body", classes(strong, styles.done))}>
        {at === null ? copy.signed : `${copy.signed} · ${stamp(at)}`}
      </p>
    );
  }
  if (standing === "declined")
    return <p className={typeLook("body", classes(strong, styles.done))}>{copy.declined(declinedWhy(job, held))}</p>;
  if (standing === "asked") {
    return (
      <div role="status">
        <AskWaiting
          jobId={job.id}
          title={copy.waiting}
          line={copy.waitingLine}
          unsent={props.unsent}
          isMissed={props.isMissed}
        />
      </div>
    );
  }
  return null;
}

/** The way to close a fit the client will not, or cannot, sign in their app: recorded as declined, with why. */
function Decline({ job }: { job: Job }) {
  const [open, setOpen] = useState(false);
  const shut = () => {
    setOpen(false);
  };
  return (
    <div className={styles.ways}>
      <Button
        variant="secondary"
        size="small"
        inRow
        onClick={() => {
          setOpen(true);
        }}
      >
        {copy.declineOpen}
      </Button>
      {open && <DeclineSheet job={job} onDone={shut} onClose={shut} />}
    </div>
  );
}

/** The action's words: ask, ask again once a flag is put right, else "Next: Outcome". */
function actionWords(standing: Standing): string | undefined {
  if (standing === "unasked") return copy.ask;
  if (standing === "flagged") return copy.askAgain;
  return undefined;
}

function Signing({
  job,
  queued,
  readAgain,
  back,
}: {
  job: Job;
  queued: readonly Queued[];
  /** Reads the card again with this one standing meanwhile, so the screen never flickers while it listens. */
  readAgain: () => void;
  back: () => void;
}) {
  const held = heldOf(job, queued);
  const standing = standingOf(job, held);
  const sync = useSyncWords(job.id);
  const unsent = held === undefined ? null : sync;
  const listening = standing === "asked" || standing === "flagged";
  useEffect(() => {
    if (!listening) return;
    const timer = setInterval(readAgain, LISTEN_MS);
    return () => {
      clearInterval(timer);
    };
  }, [listening, readAgain]);
  const closes = standing === "signed" || standing === "declined";
  const missing = useMissing({ answer: standing === "asked" ? "" : null });
  return (
    <StepFrame
      job={job}
      title={visit.screens.sign_off}
      action={actionWords(standing)}
      missing={missing}
      onBack={back}
      onAction={async () => {
        if (closes) follow(stepPath(job.id, "outcome"));
        else await queueAndSend("sign_off_request", job.id, {}, job.starts_at);
      }}
    >
      <Card>
        <StandingLine
          job={job}
          standing={standing}
          held={held}
          unsent={unsent}
          isMissed={missing.at("answer") !== null}
        />
        {!closes && <Decline job={job} />}
      </Card>
    </StepFrame>
  );
}

export function SignOff({ id }: { id: string }) {
  const { loaded, retry, readAgain, queued, back } = useStep(id, "sign_off");
  if (loaded.state === "loading") return <ScreenLoading />;
  if (loaded.state === "failed") return <JobFailed failed={loaded} onRetry={retry} />;
  return <Signing job={loaded.value} queued={queued} readAgain={readAgain} back={back} />;
}

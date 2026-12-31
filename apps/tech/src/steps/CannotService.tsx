// "Can't be serviced" (docs/decisions/0406-service-your-own-patch.md): a client's own patch too worn to work on. A button
// beneath the first task, and beneath the wait for the client to accept, then a light sheet that asks for a photograph of
// the patch; the visit closes from it, and what the client paid for it goes back, which is asked first. The photograph goes up as the visit's
// after photograph of the hair patch. A close the API refused opens the sheet again, saying what stopped it.

import { Button } from "@maneman/ui/Button";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { ProblemCard } from "@maneman/ui/ProblemCard";
import { Sheet } from "@maneman/ui/Sheet";
import { useMissing } from "@maneman/ui/useMissing";
import { useState } from "react";
import type { EventBody, Job } from "../api.ts";
import { OnePhoto } from "../camera/index.ts";
import { steps, whatStopped } from "../content.ts";
import frame from "../frame/frame.module.css";
import { Needed } from "../frame/Needed.tsx";
import { buzz } from "../lib/haptics.ts";
import { useStill } from "../lib/still.ts";
import { useOutbox } from "../lib/useOutbox.ts";
import { useSheetKeeps } from "../lib/useSheetKeeps.ts";
import { clock } from "../lib/when.ts";
import { redirect } from "../route.ts";
import { dropFrame, keepFrame, STUCK, type Queued } from "../store/outbox.ts";
import { stoppedOf, type Stopped } from "./stopped.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./cannot-service.module.css";

const copy = steps.cannotService;

const OF_THE_PATCH = { angle: "hair", phase: "after" } as const;

const CLOSE: EventBody<"outcome"> = { outcome: "partial", reason: "cannot_service", cannot_service: true };

/** The photograph of the patch on the phone, good to send; undefined before it is taken, or once the API refused it. */
function usePatchPhoto(jobId: string) {
  return useOutbox().frames.find(
    (frame) =>
      frame.job_id === jobId &&
      frame.phase === OF_THE_PATCH.phase &&
      frame.angle === OF_THE_PATCH.angle &&
      frame.refused !== true,
  );
}

/** Lets a photograph of the patch go where the service went ahead after all: the after photographs are taken then. */
export const dropPatchPhoto = (jobId: string): Promise<void> =>
  dropFrame(`${jobId}:${OF_THE_PATCH.phase}:${OF_THE_PATCH.angle}`);

/** What the client gets back as the visit closes; nothing where they paid nothing for it. */
const givenBack = (badge: Job["badge"]): string | null =>
  badge === "prepaid" || badge === "credit" ? copy.body[badge] : null;

function CannotServiceSheet(props: {
  readonly job: Job;
  readonly taken: boolean;
  /** When the photograph was taken, as the row says it; null before, and once it has left the phone. */
  readonly takenAt: string | null;
  /** What stopped the close when it was last sent; null where it was not. */
  readonly problem: Stopped | null;
  readonly onTake: () => void;
  readonly onClose: () => Promise<void>;
  readonly onCancel: () => void;
}) {
  const [busy, keep] = useSheetKeeps(props.onCancel);
  const [asking, setAsking] = useState(false);
  const { job, taken, problem } = props;
  const missing = useMissing({ photo: taken ? null : "" });
  const back = givenBack(job.badge);
  const close = () => keep(props.onClose);
  // Only a demo changed into the service has a link, sent as its client agreed.
  const linkCloses = job.badge === "at_visit" && job.payment_link !== null;
  const line = linkCloses ? copy.linkCloses : back;
  return (
    <Sheet
      title={copy.title}
      closeLabel={copy.dismiss}
      held={busy}
      foot={
        <Button
          variant="primary"
          size="action"
          busy={busy}
          onClick={missing.press(() => {
            if (back === null) void close();
            else setAsking(true);
          })}
        >
          {copy.close[job.badge]}
        </Button>
      }
      onClose={props.onCancel}
    >
      <div className={styles.panel}>
        {problem !== null && <ProblemCard title={problem.title}>{problem.said}</ProblemCard>}
        <ul className={frame.needs}>
          <Needed
            done={taken}
            isMissed={missing.at("photo") !== null}
            title={copy.photo}
            state={taken ? copy.taken(props.takenAt) : copy.notTaken}
            action={
              !taken && (
                <Button variant="secondary" size="control" onClick={props.onTake}>
                  {copy.take}
                </Button>
              )
            }
          />
        </ul>
        {line !== null && <p className={typeLook("secondary", styles.body)}>{line}</p>}
      </div>
      {asking && (
        <ConfirmSheet
          act="visit.cannot-service"
          title={copy.title}
          body={back}
          yes={copy.close[job.badge]}
          no={steps.cancel}
          onYes={close}
          onNo={() => {
            setAsking(false);
          }}
        />
      )}
    </Sheet>
  );
}

/**
 * The button, the sheet it opens, and the camera in the sheet's place while the photograph is taken. It stands through the
 * whole step, so what is open stays open as the client accepts, and one put away is not opened again.
 */
export function CannotService({
  job,
  offered,
  refused,
  onClose,
}: {
  readonly job: Job;
  /** Whether the button is drawn: before the first task is passed. */
  readonly offered: boolean;
  /** The close as it was sent and refused. */
  readonly refused: Queued | null;
  readonly onClose: (outcome: EventBody<"outcome">) => Promise<void>;
}) {
  // What stopped the close was of the photograph before, never of one taken since.
  const [retaken, setRetaken] = useState(false);
  const problem =
    refused === null || retaken ? null : stoppedOf(refused, whatStopped({ ...refused, unserviced: true }));
  const [showing, setShowing] = useState<"sheet" | "camera" | null>(refused === null ? null : "sheet");
  // Kept beneath a Safety sheet, a photograph opens the sheet again as that one closes.
  const drawn = useStill(showing, null);
  const photo = usePatchPhoto(job.id);
  const standing = {
    // A close our end failed may have sent its photograph first, which the phone then holds no more.
    taken: photo !== undefined || refused?.note === STUCK,
    takenAt: photo === undefined ? null : clock(new Date(photo.kept_at).toISOString()),
    problem,
  };
  // Sent, the sheet stays as it stood until the next screen, though nothing stops the close any more.
  const [asSent, setAsSent] = useState<typeof standing | null>(null);
  return (
    <>
      {offered && (
        <Button
          variant="secondary"
          size="control"
          onClick={() => {
            setShowing("sheet");
          }}
        >
          {copy.action}
        </Button>
      )}
      {drawn === "sheet" && (
        <CannotServiceSheet
          job={job}
          {...(asSent ?? standing)}
          onTake={() => {
            setShowing("camera");
          }}
          onClose={() => {
            setAsSent(standing);
            return onClose(CLOSE);
          }}
          onCancel={() => {
            setShowing(null);
            setAsSent(null);
            // Our end had recorded the close, and only its answer was lost: there are no tasks to go on with.
            if (job.progress.outcome !== null) redirect(`/jobs/${job.id}`);
          }}
        />
      )}
      {drawn === "camera" && (
        <OnePhoto
          words={copy.camera}
          onTaken={async (taken) => {
            const { photo, small } = taken;
            await keepFrame({ jobId: job.id, ...OF_THE_PATCH, frame: photo.blob, small: small.blob, of_patch: true });
            buzz();
            setRetaken(true);
            setShowing("sheet");
          }}
          onCancel={() => {
            setShowing("sheet");
          }}
        />
      )}
    </>
  );
}

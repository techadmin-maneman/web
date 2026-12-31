// The guided tasks (docs/prompts/tech-redesign.md, "Guided tasks"): the visit's checklist, one item a screen, each with
// the training lead's words for it (../visit/tasks.ts) and the client's alerts under its name. Next task goes to the
// next, and the last to the step after, the list sent as done.
//
// The items are the API's, per visit type (src/config/job-sheet.ts); the app
// invents none and sends back the IDs it was given. The title names the visit
// the list is for: the board titles a service visit's. A consultation and fit in
// one visit runs the consultation's list and the fit's, which the API gives as
// one, or the consultation's alone once the client decided against the fit at
// the piece step before it. A service of a patch we did not supply waits here,
// in the tasks' place, until its client has accepted (./OwnPatchAsk.tsx).

import { focusIfLost } from "@maneman/ui/arrival";
import { useMissing } from "@maneman/ui/useMissing";
import { ProblemCard } from "@maneman/ui/ProblemCard";
import { useEffect, useState } from "react";
import type { EventBody, Job } from "../api.ts";
import { clientRecord, oneVisit, steps as copy, visit } from "../content.ts";
import { fitsNothingToday } from "../lib/progress.ts";
import { JobFailed } from "../frame/JobFailed.tsx";
import { ScreenLoading } from "../frame/States.tsx";
import { put } from "../store/db.ts";
import { taskFor } from "../visit/index.ts";
import { TaskGuide } from "./TaskGuide.tsx";
import { dropClose, type Queued } from "../store/outbox.ts";
import { useDraft, type Draft } from "./drafts.ts";
import { CannotService, dropPatchPhoto } from "./CannotService.tsx";
import { mayCloseUnserviced, refusedClose, waitsToAccept } from "./own-patch-standing.ts";
import { Agreed, OwnPatchAsk, useUnsentAsk } from "./OwnPatchAsk.tsx";
import { checklistSent } from "./sent-before.ts";
import { ServiceInstead } from "./ServiceInstead.tsx";
import { StepFrame } from "./StepFrame.tsx";
import { usePages } from "./usePages.ts";
import { useStep } from "./useStep.ts";
import { stoppedOf } from "./stopped.ts";
import { typeLook } from "@maneman/ui/type";
import frame from "../frame/frame.module.css";
import styles from "./steps.module.css";

/** The list's title: a declined one visit's, a one visit's, the visit's kind, or the step's where it is not known. */
function titleOf(job: Job, declined: boolean): string {
  if (declined) return copy.checklistTitles.consultation;
  if (job.one_visit) return oneVisit.checklist;
  return job.type === null ? copy.titles.checklist : copy.checklistTitles[job.type];
}

/** The task the list opens on: where it stood as it was sent and refused, or the one the technician was on. */
function opensAt(items: Job["checklist"], refused: Queued | null, draft: Draft<"checklist_draft"> | null): number {
  const listed = items.map((item) => item.id);
  const passed =
    refused === null && draft !== null
      ? draft.done.filter((id) => listed.includes(id)).length
      : checklistSent(refused, listed).length;
  return Math.min(passed, Math.max(0, items.length - 1));
}

const letGo = async (close: Queued | null) => {
  if (close !== null) await dropClose(close);
};

/** A list done after all lets go of a refused "Can't be serviced", and of the photo kept with it. */
async function letUnservicedGo(jobId: string, close: Queued | null): Promise<void> {
  await letGo(close);
  await dropPatchPhoto(jobId);
}

/**
 * The tasks once the job is in hand, one a screen, worked through by Next task; the last lands the list with every item
 * done (docs/decisions/0258-the-technician-design-pass.md). A list sent before and refused opens where it stood, and
 * one the phone kept opens on the task the technician was on. One frame stands while the client is to accept and after,
 * so what is open over it as they do, Safety or the close's sheet, stays.
 */
function Tasks({
  job,
  declined,
  refused,
  queued,
  draft,
  readAgain,
  onFinish,
  onClose,
  onBack,
}: {
  job: Job;
  /** Nothing fitted today, the fit declined or booked for later: the consultation's list alone. */
  declined: boolean;
  refused: Queued | null;
  queued: readonly Queued[];
  draft: Draft<"checklist_draft"> | null;
  readAgain: () => void;
  onFinish: (body: EventBody<"checklist">) => Promise<void>;
  onClose: (outcome: EventBody<"outcome">) => Promise<void>;
  onBack: () => void;
}) {
  const waits = waitsToAccept(job);
  const unsentAsk = useUnsentAsk(job, queued);
  const mayClose = mayCloseUnserviced(job, queued);
  const close = refusedClose(job, queued);
  const letCloseGo = () => letGo(close);
  // The list it opened with, while it is open, but for the client's no heard since, which only shortens it: the choice
  // is made at the piece step, before it, so the moment between that step leaving the phone and the card being read
  // again never draws the other list for long (docs/decisions/0273-why-a-hair-system-failed.md).
  const [shownDeclined, showDeclined] = useState(declined);
  if (declined && !shownDeclined) showDeclined(true);
  const items = shownDeclined ? job.checklist_if_declined : job.checklist;
  // A close to put right opens where it was made.
  const { page: at, next, before } = usePages(close === null ? opensAt(items, refused, draft) : 0, items.length - 1);
  const passed = items
    .slice(0, at)
    .map((each) => each.id)
    .join(" ");

  // Kept as the tasks passed: a phone closed mid-way opens on the task it was on.
  useEffect(() => {
    if (waits) return;
    const done = passed.split(" ").filter((id) => id !== "");
    put("device", { key: "checklist_draft", job_id: job.id, done }).catch(() => undefined);
  }, [job.id, passed, waits]);

  // What the focus was on may have gone with the wait.
  useEffect(() => {
    if (!waits) focusIfLost(document.querySelector("h1"), { preventScroll: true });
  }, [waits]);

  const item = items[Math.min(at, items.length - 1)];
  const last = at >= items.length - 1;
  const missing = useMissing({ yes: waits ? "" : null });
  return (
    <StepFrame
      job={job}
      title={titleOf(job, shownDeclined)}
      action={last && !waits ? undefined : visit.nextTask}
      missing={missing}
      notice={waits ? null : stoppedOf(refused, copy.corrected.other)}
      onBack={() => {
        if (at > 0) before();
        else onBack();
      }}
      onAction={async () => {
        if (!last) {
          next();
          return;
        }
        if (mayClose) await letUnservicedGo(job.id, close);
        await onFinish({ done: items.map((each) => each.id) });
      }}
    >
      {waits && (
        <OwnPatchAsk
          job={job}
          unsent={unsentAsk}
          isMissed={missing.at("yes") !== null}
          readAgain={readAgain}
          onAskAgain={letCloseGo}
        />
      )}
      {!waits && item !== undefined && <Task job={job} item={item} at={at} total={items.length} />}
      <Ends {...{ job, readAgain, mayClose, close, onClose }} isFirst={at === 0} />
    </StepFrame>
  );
}

/** The ways to end the visit, beneath the first task. */
function Ends(props: {
  job: Job;
  isFirst: boolean;
  readAgain: () => void;
  mayClose: boolean;
  close: Queued | null;
  onClose: (outcome: EventBody<"outcome">) => Promise<void>;
}) {
  const { job, isFirst } = props;
  return (
    <div className={frame.boxes}>
      {job.may_be_service && isFirst && <ServiceInstead job={job} readAgain={props.readAgain} />}
      {props.mayClose && <CannotService job={job} offered={isFirst} refused={props.close} onClose={props.onClose} />}
    </div>
  );
}

/** The client's alerts, in the task under its title, as the design has them. */
function Alerts({ job }: { job: Job }) {
  if (job.client_alerts.length === 0) return null;
  return (
    <ProblemCard title={clientRecord.alertLabel} runIn>
      {job.client_alerts.map((alert) => alert.body).join(" ")}
    </ProblemCard>
  );
}

/** One guided task: how far through, its name, the client's alerts and the training lead's words on it. */
function Task(props: { job: Job; item: { readonly id: string; readonly label: string }; at: number; total: number }) {
  const words = taskFor(props.item);
  return (
    <section className={styles.task} aria-labelledby="task-title">
      {props.at === 0 && <Agreed job={props.job} />}
      <p className={typeLook("secondary", styles.taskCount)}>{visit.task(props.at + 1, props.total)}</p>
      <h2 className={typeLook("section", styles.taskTitle)} id="task-title">
        {words.title}
      </h2>
      <Alerts job={props.job} />
      <TaskGuide words={words} inCards />
    </section>
  );
}

export function Checklist({ id }: { id: string }) {
  const { loaded, retry, readAgain, refused, queued, finish, closeWith, back } = useStep(id, "checklist");
  const kept = useDraft("checklist_draft", id);

  if (loaded.state === "loading" || !kept.read) return <ScreenLoading />;
  if (loaded.state === "failed") {
    return <JobFailed failed={loaded} onRetry={retry} />;
  }
  const job = loaded.value;
  return (
    <Tasks
      job={job}
      declined={fitsNothingToday(job, queued)}
      refused={refused}
      queued={queued}
      draft={kept.draft}
      readAgain={readAgain}
      onFinish={finish}
      onClose={closeWith}
      onBack={back}
    />
  );
}

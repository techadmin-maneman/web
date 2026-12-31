// What every in-job step needs: its job, and one way to finish it, which queues the event and moves on without waiting
// for the API (docs/decisions/0038-offline-writes.md). A step the API refused opens again to be put right; a closed job
// takes no more steps.

import { wasSteppedTo } from "@maneman/ui/router";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useCallback, useEffect, useState } from "react";
import { apiNow } from "@maneman/web-kit/clock";
import type { EventBody, Job, OutcomeRequest } from "../api.ts";
import { closed, done, sentBackFor, stepsOf } from "../lib/progress.ts";
import type { KeptLoad } from "../lib/useDay.ts";
import { useJob } from "../lib/useDay.ts";
import { signatureOf, useOutbox } from "../lib/useOutbox.ts";
import { follow, leaveFor, planPath, redirect, stepPath, type InJobStep } from "../route.ts";
import { keepClosed } from "../store/jobs.ts";
import { forgetDraft, type DraftKey } from "./drafts.ts";
import { giveCounts } from "../store/deliver-counts.ts";
import { correct, putRightOn, queue, replay, type EventKind, type Queued } from "../store/outbox.ts";

const LOADING: KeptLoad<Job> = { state: "loading" };

/** The step's own event; none for the sign-off's step, whose ask and decline are writes of their own. */
type WrittenAs<K extends InJobStep> = Extract<K, EventKind>;

/** The draft each step keeps, let go once the step itself is on the phone: a full phone loses neither. */
const DRAFT_OF: Partial<Record<InJobStep, DraftKey>> = {
  checklist: "checklist_draft",
  profile: "profile_draft",
  outcome: "options_draft",
};

/** A close without the note for the next technician, the alert and the client's patch, which only the API keeps. */
function decidedOf(body: OutcomeRequest): OutcomeRequest {
  const { handoff_note: _note, client_alert: _alert, current_patch: _patch, ...decided } = body;
  return decided;
}

/**
 * Whether a step reached by the browser's Back or Forward was finished already, as its card and the phone's list first
 * have it: it is passed over for the plan. One opened from the plan, or read again, never is.
 */
function usePassedOver(id: string, step: InJobStep, isFinished: boolean | null): boolean {
  const [passes, setPasses] = useState<boolean | null>(() => (wasSteppedTo() ? null : false));
  if (passes === null && isFinished !== null) setPasses(isFinished);
  useEffect(() => {
    if (passes !== true) return;
    const leave = () => {
      if (window.location.pathname === stepPath(id, step)) leaveFor(planPath(id));
    };
    // A second press may land on another page of the same step: looked at again, once that press has been told of.
    const landed = () => {
      window.setTimeout(leave);
    };
    leave();
    window.addEventListener("popstate", landed);
    return () => {
      window.removeEventListener("popstate", landed);
    };
  }, [passes, id, step]);
  return passes ?? isFinished === true;
}

interface Standing<K extends InJobStep> {
  /** Loading until the outbox has been read as well, so a step being put right starts from what it sent. */
  readonly loaded: KeptLoad<Job>;
  readonly retry: () => void;
  /** Reads the card again with the last one standing meanwhile: for a step waiting on the client, never a flicker. */
  readonly readAgain: () => void;
  /** This step as it was sent and refused, when the technician is putting it right. */
  readonly refused: Queued | null;
  /** Why ops sent this step back, while the phone has not sent it again (docs/decisions/0246-closed-and-sent-back.md). */
  readonly sentBack: string | null;
  /** Every write still on the phone, of every job. */
  readonly queued: readonly Queued[];
  /**
   * Queues this step's write, once however often it is tapped, and opens the next screen; null where there is nothing
   * new to send.
   */
  readonly finish: (body: EventBody<WrittenAs<K>> | null) => Promise<void>;
  /** Closes the job from this step, as "Can't fit today" does at the piece, and opens the close-out; again, where the
   * API refused the close. */
  readonly closeWith: (outcome: EventBody<"outcome">) => Promise<void>;
  readonly back: () => void;
}

export function useStep<K extends InJobStep>(id: string, step: K): Standing<K> {
  const waiting = useOutbox();
  const [heard, setHeard] = useState(0);
  const [card, retry] = useJob(id, `${signatureOf(waiting)}#${String(heard)}`);
  const readAgain = useCallback(() => {
    setHeard((times) => times + 1);
  }, []);
  const [, once] = useOneAtATime();
  const [finishing, setFinishing] = useState(false);
  const loaded = waiting.read ? card : LOADING;
  const job = loaded.state === "loaded" ? loaded.value : null;
  const refused =
    waiting.events.find((event) => event.job_id === id && event.kind === step && event.state === "refused") ?? null;
  const toPutRight = waiting.events.some(
    (event) => event.job_id === id && event.state === "refused" && putRightOn(event) === step,
  );
  const sentBack = job === null ? null : sentBackFor(job, waiting.events, step);
  // A step being put right opens, refused or sent back by ops: the job's close does not shut it. Finishing a step can
  // close the job, and then the screen moves on by itself.
  const putsRight = toPutRight || sentBack !== null;
  const leaves = !finishing && job !== null && !putsRight && closed(job, waiting.events);
  const isFinished = job === null ? null : !leaves && !putsRight && done(job, waiting.events).has(step);
  const isPassed = usePassedOver(id, step, isFinished);

  useEffect(() => {
    if (leaves) redirect(`/jobs/${id}`);
  }, [leaves, id]);

  const send = async (card: Job, body: EventBody<WrittenAs<K>>) => {
    if (step === "consumables") {
      const again = card.sent_back.find((one) => one.kind === step)?.sent_at ?? null;
      const expected = card.consumables.filter((each) => each.expected > 0).map((each) => each.code);
      await giveCounts(id, { body: body as EventBody<"consumables">, starts_at: card.starts_at, again, expected });
    } else if (refused === null) await queue(step as WrittenAs<K>, id, body, card.starts_at);
    else await correct(refused.seq, body);
  };

  const finish = (body: EventBody<WrittenAs<K>> | null) =>
    once(async () => {
      if (job === null) return;
      setFinishing(true);
      // A step with no event of its own takes no body, so it never reaches here.
      if (body !== null) await send(job, body);
      const draft = DRAFT_OF[step];
      if (draft !== undefined) await forgetDraft(draft, id).catch(() => undefined);
      // The duration the close-out shows runs from Start job to the outcome, and nothing gives it back. The close's
      // words about the client go to the API alone: the phone keeps what was decided, not what was written.
      if (step === "outcome") await keepClosed(id, apiNow(), decidedOf(body as OutcomeRequest));
      void replay();

      const sent = done(job, waiting.events);
      const following = stepsOf(job)
        .slice(stepsOf(job).indexOf(step) + 1)
        .find((later) => !sent.has(later));
      if (following === undefined || step === "outcome") redirect(`/jobs/${id}/done`);
      else follow(stepPath(id, following));
    });

  const closeWith = (outcome: EventBody<"outcome">) =>
    once(async () => {
      if (job === null) return;
      setFinishing(true);
      const stopped = waiting.events.find(
        (event) => event.job_id === id && event.kind === "outcome" && event.state === "refused",
      );
      if (stopped === undefined) await queue("outcome", id, outcome, job.starts_at);
      else await correct(stopped.seq, outcome);
      await keepClosed(id, apiNow(), outcome);
      void replay();
      redirect(`/jobs/${id}/done`);
    });

  // A step goes back to the visit's plan, which lists every step and opens any of them.
  const back = () => {
    leaveFor(planPath(id));
  };

  return {
    loaded: leaves || isPassed ? LOADING : loaded,
    retry,
    readAgain,
    refused,
    sentBack,
    queued: waiting.events,
    finish,
    closeWith,
    back,
  };
}

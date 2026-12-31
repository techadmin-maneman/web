// A step of the visit in the new look (docs/prompts/tech-redesign.md, "Visit engine"; docs/decisions/0245-the-steps.md):
// the step's name with the client and the visit beneath, the visit's steps as a bar with "Step n of N" and All steps,
// the step's own groups, each a white card on the grey, and one action at the foot, "Next: <the step after>". Pressed with
// something missing it sends nothing and goes to it (@maneman/ui/useMissing). A step the API refused says so in red.
//
// A step slides in on the house curve, 160 ms. A second tap that lands as it arrives was the first one's, so it does
// nothing (packages/ui/second-tap.ts).

import { ActionBar } from "@maneman/ui/ActionBar";
import { Button } from "@maneman/ui/Button";
import { ProblemCard } from "@maneman/ui/ProblemCard";
import { StepProgress, type StepState } from "@maneman/ui/Progress";
import { ScreenHead } from "@maneman/ui/ScreenHead";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import type { ReactNode } from "react";
import type { Job } from "../api.ts";
import { steps as copy, visit } from "../content.ts";
import { Chevron } from "../frame/Chevron.tsx";
import { Safety } from "../frame/Safety.tsx";
import { kindNameLower } from "../lib/kind.ts";
import { done, sentBackFor } from "../lib/progress.ts";
import { useOutbox } from "../lib/useOutbox.ts";
import { useScreen } from "../lib/useScreen.ts";
import { leaveFor, planPath, routeOf, usePath } from "../route.ts";
import { screensOf } from "../visit/index.ts";
import type { Stopped } from "./stopped.ts";
import { classes } from "@maneman/ui/classes";
import { typeLook } from "@maneman/ui/type";
import frame from "../frame/frame.module.css";
import styles from "./step-frame.module.css";

/** Where the visit stands, from the step's address and the card it was opened with: no step needs to say where it is. */
interface Where {
  readonly at: number;
  readonly states: readonly StepState[];
  /** The step the visit goes to after this one, by its name: the first after it not yet sent; null where none is. */
  readonly next: string | null;
  /** Why ops sent this step back, while the phone has not sent it again; null for a step not sent back. */
  readonly sentBack: string | null;
}

function useWhere(job: Job): Where | null {
  const route = routeOf(usePath());
  const { events } = useOutbox();
  if (route.page !== "step") return null;
  const screens = screensOf(job);
  const sent = done(job, events);
  const here = screens.findIndex((screen) => screen.event === route.step);
  // A step the card's visit has no screen for, as a card kept from before the visit's type changed: no bar to draw.
  if (here < 0) return null;
  const states = screens.map((screen, index): StepState => {
    if (index === here) return "current";
    return sent.has(screen.event) ? "done" : "todo";
  });
  const next = screens.slice(here + 1).find((screen) => screen.event !== route.step && !sent.has(screen.event));
  return { at: here + 1, states, next: next?.title ?? null, sentBack: sentBackFor(job, events, route.step) };
}

/** The visit's steps as a bar, with which one this is, and the way to the visit's plan. */
function StepBar({ jobId, where }: { jobId: string; where: Where }) {
  return (
    <div className={typeLook("secondary", styles.bar)}>
      <StepProgress steps={where.states} />
      <div className={styles.barLine}>
        <span>{visit.step(where.at, where.states.length)}</span>
        <Button
          variant="secondary"
          size="small"
          inRow
          onClick={() => {
            leaveFor(planPath(jobId));
          }}
        >
          {visit.allSteps}
          <Chevron />
        </Button>
      </div>
    </div>
  );
}

/** "Next: <the step it goes to>", "Close visit" where none is left, or plain Next where the visit's place is not known. */
function labelOf(where: Where | null): string {
  if (where === null) return copy.next;
  if (where.next !== null) return visit.next(where.next);
  // A step ops sent back sends itself; the visit's close is behind it.
  return where.sentBack === null ? visit.close : visit.sendFix;
}

/** What ops said when they sent the step back, their words as they wrote them, ended as a sentence. */
const sentBackLine = (reason: string | null): string | null =>
  reason === null ? null : keptWhole(/[.!?]$/.test(reason.trim()) ? reason.trim() : `${reason.trim()}.`);

/** The step's one action at the foot, live but while it keeps the step or something it sends is being checked. */
function StepAction(props: {
  readonly missing: Missing | undefined;
  readonly checking: boolean;
  readonly onAction: () => void | Promise<void>;
  readonly children: string;
}) {
  const [busy, once] = useOneAtATime();
  // Where nothing can be missing, a day typed that is none still holds the step.
  const unread = useMissing({});
  const act = () =>
    void once(async () => {
      await props.onAction();
    });
  return (
    <ActionBar>
      <Button
        variant="primary"
        size="action"
        busy={busy || props.checking}
        onClick={(props.missing ?? unread).press(act)}
      >
        {props.children}
      </Button>
    </ActionBar>
  );
}

/** What the step still needs, as its action asks it. */
type Missing = Pick<ReturnType<typeof useMissing>, "press">;

export function StepFrame({
  job,
  title,
  at,
  of,
  action,
  missing,
  checking = false,
  notice,
  onBack,
  onAction,
  children,
}: {
  /** The card in hand, which the head, the bar and Safety read. */
  readonly job: Job;
  readonly title: string;
  /** How far through this screen's own work it is: items done, tasks seen. */
  readonly at?: number;
  readonly of?: number;
  /** The action's words where they are not "Next: <the step after>": the outcome's, say. */
  readonly action?: string;
  /** What the step still needs; left out where it needs nothing. */
  readonly missing?: Missing;
  /** Something the action sends is being checked, which it waits for. */
  readonly checking?: boolean;
  /** What stopped this step as it was sent, which is being put right (./stopped.ts). */
  readonly notice?: Stopped | null;
  readonly onBack: () => void;
  /** Where the step is being kept on the phone, done once it is: the action says it is working until then. */
  readonly onAction: () => void | Promise<void>;
  readonly children: ReactNode;
}) {
  const heading = useScreen(title);
  const where = useWhere(job);
  const label = action ?? labelOf(where);
  // A refusal says what to put right; failing one, what ops said when they sent the step back.
  const sentBack = sentBackLine(where?.sentBack ?? null);
  const stopped = notice ?? (sentBack === null ? null : { title: visit.refused, said: sentBack });
  return (
    <main className={classes(frame.screen, styles.screen)}>
      <header className={frame.head}>
        <ScreenHead
          size="page"
          title={title}
          line={visit.whoAndWhat(job.client?.name ?? kindNameLower(job), kindNameLower(job))}
          backLabel={copy.back}
          back={onBack}
          end={<Safety jobId={job.id} />}
          headingRef={heading}
        />
      </header>
      {where !== null && <StepBar jobId={job.id} where={where} />}
      <div className={frame.body} data-page-end="">
        <div className={frame.cards}>
          {stopped !== null && (
            <ProblemCard title={stopped.title} live>
              {stopped.said}
            </ProblemCard>
          )}
          {at !== undefined && of !== undefined && (
            <p className={typeLook("secondary", styles.count)} role="status">
              {copy.of(at, of)}
            </p>
          )}
          {children}
        </div>
      </div>
      <StepAction missing={missing} checking={checking} onAction={onAction}>
        {label}
      </StepAction>
    </main>
  );
}

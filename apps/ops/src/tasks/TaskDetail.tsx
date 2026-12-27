// A task's drawer, opened from its row on Tasks (./TasksScreen.tsx): what it is, whom it is about and whose it is; all
// else done on it here, the payment link, UPI, the call about a move, leave, items and a claim's photographs; at its foot,
// taking it, giving it to someone or closing it, beside the step that settles it.

import { DescriptionList } from "@maneman/ui/DescriptionList";
import { Drawer } from "@maneman/ui/Drawer";
import { NoValue } from "@maneman/ui/NoValue";
import { Suspense, useId, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Task, TaskGroup } from "../api.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { tasks } from "../content.ts";
import { Left } from "../lib/Left.tsx";
import { orderCalled, patchCalled, taskClientPath, technicianOf, visitDayOf } from "../lib/task-links.ts";
import { nameParts } from "../lib/who.ts";
import { indiaDate } from "@maneman/web-kit/dates";
import { rupees } from "@maneman/web-kit/money";
import { lazyScreen } from "@maneman/ui/lazyScreen";
import { PanelLoading } from "@maneman/ui/States";
import { plainDay } from "@maneman/web-kit/plain-date";
import { BookFromTask } from "./BookFromTask.tsx";
import { DecideLink } from "./DecideLink.tsx";
import { CallAboutMove } from "./CallAboutMove.tsx";
import { CallClient } from "./CallClient.tsx";
import { LeaveDecision } from "./LeaveDecision.tsx";
import { RemedyDecision } from "./RemedyDecision.tsx";
import { PaymentLinkActions } from "./PaymentLinkActions.tsx";
import { headSubOf } from "./task-subs.ts";
import type { Asked } from "./AskStep.tsx";
import { TaskActions } from "./TaskActions.tsx";
import { UpiPaymentAction } from "./UpiPaymentAction.tsx";
import { SnoozeButton } from "./Snooze.tsx";
import { isWrittenTask } from "@rules/policy/tasks.ts";
import { StaffTaskDone } from "./StaffTaskDone.tsx";
import shared from "./tasks.module.css";

/** An item request's decision, loaded when one is first opened, so Today's first load leaves kits out. */
const RequestDecision = lazyScreen(() => import("../kit-templates/index.ts").then((module) => module.RequestDecision));

/** A claim's photographs, loaded when a claim is first opened, so Today's first load leaves Care's section out. */
const ReportPhotos = lazyScreen(() => import("../care/index.ts").then((module) => module.ReportPhotos));

/** What Growth decide a call by, loaded when such a task is first opened. */
const AskDetail = lazyScreen(() => import("./AskDetail.tsx").then((module) => module.AskDetail));

type Group = TaskGroup["group"];

/** "priya.sharma@maneman.in" reads "Priya", as the board names an owner in ops by their first name. */
export function ownerName(email: string): string {
  const [first = email] = nameParts(email);
  return first.charAt(0).toUpperCase() + first.slice(1);
}

/** Why a technician asked for items; a dash where they gave no reason. */
const whyAsked = ({ reason, note }: Extract<Task["facts"], { group: "kit_request" }>) =>
  tasks.itemsAsked.why(reason === null ? null : tasks.itemsAsked.reasons[reason], note) ?? <NoValue />;

/**
 * What the task's actions need beyond the task: who is signed in, who a task may be given to, what their access lets
 * them do with it, and what changed.
 */
export interface Acting {
  readonly me: string | null;
  readonly staff: readonly string[];
  /** Whether they may take it, give it or hand it back: Act in the department that decides its group. */
  readonly mayOwn: boolean;
  /** Whether they may close it without a follow-up: a group that allows it, and access that reaches it. */
  readonly closable: boolean;
  /** Whether its group may be snoozed: all but the requests about a client's own data. */
  readonly snoozable: boolean;
  /** How a call that waited for a yes stands, once pressed too late (./AskStep.tsx). */
  readonly asked: Asked;
  readonly owner: string | null;
  readonly onOwner: (owner: string | null) => void;
  readonly onClosed: () => void;
  /** It was snoozed until the moment given: it leaves the list, and the page says until when. */
  readonly onSnoozed?: (until: string) => void;
}

interface Props {
  readonly group: Group;
  readonly task: Task;
  readonly subject: string;
  readonly now: Date;
  readonly acting: Acting;
  readonly onDismiss: () => void;
}

/** The groups that go by their visit for a reader who may not see its client. */
const BY_THEIR_VISIT: readonly Group[] = ["stock_at_risk", "consumables_short"];

/** A task's subject under what it is: its technician, its client, or what it goes by with no client to name. */
function aboutOf(task: Task, subject: string): { term: string; details: string } {
  if (technicianOf(task) !== null) return { term: tasks.about.technician, details: subject };
  if (task.person !== null) return { term: tasks.about.client, details: subject };
  if (orderCalled(task.facts) !== null) return { term: tasks.about.customOrder, details: subject };
  if (patchCalled(task.facts) !== null) return { term: tasks.about.hairPatch, details: subject };
  if (!BY_THEIR_VISIT.includes(task.facts.group)) return { term: tasks.about.client, details: subject };
  return { term: tasks.about.visit, details: visitDayOf(task.facts, task.since) };
}

/** What failed of a refund, what was sent since and what is left, once some was sent. */
function refundLines({ facts }: Task): { term: string; details: string }[] {
  if (facts.group !== "payment_to_refund" || facts.failed === null || facts.sent === null) return [];
  const sumOn = ({ amount, at }: { amount: number; at: string }) => `${rupees(amount)}, ${plainDay(indiaDate(at))}`;
  return [
    { term: tasks.about.refundFailed, details: sumOn(facts.failed) },
    { term: tasks.about.sentSince, details: sumOn(facts.sent) },
    { term: tasks.about.leftToSend, details: rupees(facts.amount) },
  ];
}

function Facts({
  group,
  task,
  subject,
  owner,
  between = [],
}: Omit<Props, "acting" | "onDismiss" | "now"> & {
  owner: string | null;
  /** The facts its own part of the drawer reads, between its client and whose it is. */
  between?: readonly { readonly term: string; readonly details: ReactNode }[];
}) {
  const { term, details } = aboutOf(task, subject);
  const who = task.person === null ? details : <OpsLink to={taskClientPath(group, task.person.id)}>{details}</OpsLink>;
  return (
    <DescriptionList
      className={shared.facts}
      layout="list"
      items={[
        { term: tasks.columns.what, details: tasks.groups[group] },
        { term, details: who },
        ...(task.facts.group === "kit_request" ? [{ term: tasks.about.why, details: whyAsked(task.facts) }] : []),
        ...refundLines(task),
        ...between,
        { term: tasks.columns.owner, details: owner === null ? <NoValue /> : ownerName(owner) },
      ]}
    />
  );
}

/** What the task is: its facts, and for a call to a number not proved, all that one decides it by. */
function WhatOf(props: Omit<Props, "now" | "onDismiss"> & { onDecided: () => void }) {
  const { acting, onDecided, ...facts } = props;
  const { task, subject } = facts;
  if (task.facts.group !== "call_this_number") return <Facts {...facts} owner={acting.owner} />;
  return (
    <Suspense fallback={<PanelLoading />}>
      <AskDetail
        {...{ task, subject, onDecided }}
        facts={task.facts}
        me={acting.me}
        asked={acting.asked}
        draw={(between) => <Facts {...facts} between={between} owner={acting.owner} />}
      />
    </Suspense>
  );
}

/** The task's drawer while it is open. */
export function TaskDrawer({ group, task, subject, now, acting, onDismiss }: Props) {
  const titleId = useId();
  // A task done here leaves the list: the drawer shuts first, so the list behind it can take the keyboard.
  const done = () => {
    onDismiss();
    requestAnimationFrame(acting.onClosed);
  };
  const settling = { ...acting, onClosed: done };
  return createPortal(
    <Drawer
      titleId={titleId}
      title={subject}
      sub={headSubOf(task, now)}
      aside={<Left due={task.due} now={now} />}
      onClose={onDismiss}
      foot={
        // Pressed too late, there is nothing left to do with it.
        acting.asked.stands !== null ? undefined : (
          <div className={shared.foot}>
            <div className={shared.footOwner}>
              <TaskActions group={group} task={task} subject={subject} {...settling} />
            </div>
            <div className={shared.footStep}>
              <SnoozeButton
                group={group}
                task={task}
                mayAct={acting.mayOwn && acting.snoozable}
                onSnoozed={(until) => {
                  onDismiss();
                  requestAnimationFrame(() => {
                    if (acting.onSnoozed === undefined) acting.onClosed();
                    else acting.onSnoozed(until);
                  });
                }}
              />
              {isWrittenTask(group) && acting.mayOwn && <StaffTaskDone task={task} onDone={done} primary />}
              <DecideLink group={group} task={task} subject={subject} primary />
              <BookFromTask task={task} subject={subject} primary onBooked={done} />
              <CallClient task={task} subject={subject} primary />
            </div>
          </div>
        )
      }
    >
      <div className={shared.detail}>
        <WhatOf {...{ group, task, subject, acting }} onDecided={done} />
        {(group === "upi_due" || group === "payment_owed") && (
          <div className={shared.acts}>
            {group === "payment_owed" && <PaymentLinkActions task={task} subject={subject} />}
            <UpiPaymentAction task={task} subject={subject} onRecorded={done} />
          </div>
        )}
        <CallAboutMove group={group} task={task} subject={subject} onTold={done} />
        <LeaveDecision group={group} task={task} onDecided={done} />
        <RemedyDecision group={group} task={task} onDecided={done} />
        {task.facts.group === "kit_request" && (
          <div className={shared.request}>
            <Suspense fallback={<PanelLoading count={task.facts.items.length} />}>
              <RequestDecision requestId={task.id} request={task.facts} onDecided={done} />
            </Suspense>
          </div>
        )}
        {task.facts.group === "fit_guarantee_claim" && task.facts.conversation_id !== null && (
          <Suspense fallback={null}>
            <ReportPhotos conversationId={task.facts.conversation_id} only={task.facts.references} />
          </Suspense>
        )}
      </div>
    </Drawer>,
    document.body,
  );
}

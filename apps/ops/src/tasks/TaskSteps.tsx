// What settles a task, by its kind, in its drawer (./TaskDetail.tsx): the boxes and questions it needs, and its steps in
// the drawer's bar (./TaskBar.tsx), the main one last. A call to a number not proved has its own (./AskDetail.tsx).

import { VERBS } from "@maneman/brand/action-icons";
import { lazyScreen } from "@maneman/ui/lazyScreen";
import { PanelLoading } from "@maneman/ui/States";
import { isWrittenTask } from "@rules/policy/tasks.ts";
import { Suspense } from "react";
import type { Task, TaskGroup } from "../api.ts";
import { clients, tasks } from "../content.ts";
import { kits } from "../content/kits.ts";
import { phoneWords } from "../lib/phone.ts";
import { AboutALead } from "./AboutALead.tsx";
import { useBooking } from "./BookFromTask.tsx";
import { useCallAboutMove } from "./CallAboutMove.tsx";
import { callsFrom } from "./CallClient.tsx";
import { useWayTo } from "./DecideLink.tsx";
import { LeaveDecision } from "./LeaveDecision.tsx";
import { usePaymentLink } from "./PaymentLinkActions.tsx";
import { RemedyDecision } from "./RemedyDecision.tsx";
import { doneAct } from "./StaffTaskDone.tsx";
import { TaskBar, type Act } from "./TaskBar.tsx";
import shared from "./tasks.module.css";
import { useUpiPayment } from "./UpiPaymentAction.tsx";

/** An item request's decision, loaded when one is first opened, so Today's first load leaves kits out. */
const RequestDecision = lazyScreen(() => import("../kit-templates/index.ts").then((module) => module.RequestDecision));

interface StepsProps {
  readonly task: Task;
  readonly subject: string;
  /** The way to where it is decided, for one who may go there. */
  readonly way: readonly Act[];
  readonly onDone: () => void;
}

function PaymentSteps({ task, subject, way, onDone }: StepsProps) {
  const link = usePaymentLink(task);
  const upi = useUpiPayment(task, subject, onDone);
  return (
    <>
      <TaskBar acts={[...way, ...link.copies, ...upi.acts, ...link.sends]} />
      {link.under}
      {upi.under}
    </>
  );
}

function MoveSteps({ task, way, onDone }: StepsProps) {
  const { calls, tells } = useCallAboutMove(task, onDone);
  return <TaskBar acts={[...calls, ...way, ...tells]} />;
}

function RequestSteps({ task, subject, way, onDone }: StepsProps) {
  if (task.facts.group !== "kit_request") return null;
  const waits = (
    <>
      <PanelLoading count={task.facts.items.length} />
      <TaskBar acts={way} />
    </>
  );
  return (
    <div className={shared.request}>
      <Suspense fallback={waits}>
        <RequestDecision
          {...{ subject, requestId: task.id, request: task.facts }}
          bar={({ send, decline }) => (
            <TaskBar
              no={decline && { id: "decline", label: kits.decline.open, icon: VERBS.decline, opens: decline }}
              acts={[...way, ...(send ? [{ id: "send", label: kits.tab.send, icon: VERBS.send, opens: send }] : [])]}
            />
          )}
          onDecided={onDone}
        />
      </Suspense>
    </div>
  );
}

/** The first of the way to where it is decided, booking them and calling them is the main one; the others go before it. */
function OtherSteps({ task, subject, way, onDone }: StepsProps) {
  const booking = useBooking(task, onDone);
  const mobile = callsFrom(task);
  const words = mobile === null ? "" : phoneWords(mobile);
  const said = clients.callLabel(subject, words);
  const [main, ...others]: Act[] = [
    ...way,
    ...(booking === null ? [] : [{ id: "book", icon: VERBS.book, isNamed: true, ...booking }]),
    ...(mobile === null
      ? []
      : [{ id: "call", label: tasks.call.call(words), said, icon: VERBS.call, href: `tel:${mobile}` }]),
  ];
  return (
    <>
      <TaskBar acts={main === undefined ? [] : [...others, main]} />
      {booking?.under(true)}
    </>
  );
}

export function TaskSteps(props: Omit<StepsProps, "way"> & { readonly group: TaskGroup["group"]; mayAct: boolean }) {
  const { group, mayAct, ...step } = props;
  const { facts } = step.task;
  const where = useWayTo(group, step.task);
  const way: Act[] =
    where === null ? [] : [{ id: "way", label: where.action, icon: VERBS.goTo, isNamed: true, to: where.to }];
  if (facts.group === "payment_owed" || facts.group === "upi_due") return <PaymentSteps {...step} way={way} />;
  if (facts.group === "untold_move") return <MoveSteps {...step} way={way} />;
  if (facts.group === "leave_request") return <LeaveDecision task={step.task} way={way} onDecided={step.onDone} />;
  if (facts.group === "remedy_approval")
    return <RemedyDecision task={step.task} visits={facts.visits} way={way} onDecided={step.onDone} />;
  if (facts.group === "kit_request") return <RequestSteps {...step} way={way} />;
  if (isWrittenTask(group)) return <TaskBar acts={mayAct ? [...way, doneAct(step.task, step.onDone)] : way} />;
  return (
    <AboutALead group={group}>
      <OtherSteps {...step} way={way} />
    </AboutALead>
  );
}

// What a message's drawer or a call's says beside its words: when it goes, after what, and whether it is on.

import { Badge } from "@maneman/ui/Badge";
import { MessagePreview } from "@maneman/ui/MessagePreview";
import { ReadRow } from "@maneman/ui/RecordRows";
import form from "@maneman/ui/forms.module.css";
import type { FlowStep } from "@rules/policy/flows.ts";
import type { ReactNode } from "react";
import { drawers as copy, editing as words } from "../content/flow-drawers.ts";
import { flowPage } from "../content/flows.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { useAccess } from "../lib/access.ts";
import { rulePath } from "../route.ts";
import { howLate } from "./drawer-words.ts";
import { AfterRow, PickRow, StatusRow, type Pick } from "./EditRows.tsx";
import { latesOf, messageGoes, messageLate } from "./flow-edit.ts";
import { hoursOf, messageOf, wordsOf, type FlowPage } from "./flow-view.ts";
import { callHoursWords, goesWords, upper } from "./step-words.ts";
import styles from "./step-drawer.module.css";

type Message = Extract<FlowStep, { kind: "message" }>;
type Call = Extract<FlowStep, { kind: "call" }>;
/** When a message goes, and how late it still may. */
function TimeRows({ page, step }: { page: FlowPage; step: Message }) {
  const { flow } = page;
  const { definition } = flow;
  const goes = (["any_time", "from_reminder_hour"] as const).map((each): Pick => [
    each,
    goesWords(flow, { ...step, goes: each }),
    messageGoes(definition, step.id, each),
  ]);
  const saysLate = {
    any: copy.whenever,
    same_day: howLate(flow, { ...step, late: "same_day" }),
    until_next_wait: words.untilNextWait,
    until_moment: words.untilMoment,
  };
  const lates = latesOf(definition, step.id, flow.made).map((late): Pick => [
    late,
    saysLate[late],
    messageLate(definition, step.id, late),
  ]);
  return (
    <>
      <PickRow page={page} label={copy.goes} value={step.goes} shown={goesWords(flow, step)} picks={goes} />
      <PickRow
        page={page}
        label={copy.howLate}
        value={typeof step.late === "string" ? step.late : "length"}
        shown={howLate(flow, step)}
        picks={lates}
      />
    </>
  );
}

/** The hours of promotional messages, with the way to where they are set for whoever may open that. */
function HoursRow({ from, to }: { readonly from: string; readonly to: string }) {
  const mayOpen = useAccess().mayCall("GET /api/settings");
  const link = (
    <span className={styles.sub}>
      <OpsLink to={rulePath("promotion_hours")}>{copy.changeHours}</OpsLink>
    </span>
  );
  return (
    <ReadRow
      label={copy.hours}
      value={
        <>
          <span className={styles.line}>{flowPage.fromTo(from, to)}</span>
          {mayOpen && link}
        </>
      }
    />
  );
}

/** A message's rows but its words, around where those stand with WhatsApp (./MessageDrawer.tsx). */
export function MessageRows(props: { page: FlowPage; step: Message; stands: ReactNode; kind?: ReactNode }) {
  const { page, step, stands, kind } = props;
  const said = messageOf(page.flow, step);
  const hours = hoursOf(page.flow, step);
  const waiting = page.flow.waiting[step.id] ?? 0;
  return (
    <div className={form.record}>
      <TimeRows page={page} step={step} />
      {hours !== null && <HoursRow {...hours} />}
      <AfterRow page={page} id={step.id} />
      {typeof hours?.until === "string" && (
        <ReadRow label={copy.waitingNow} value={copy.waitingUntil(waiting, hours.until)} />
      )}
      {kind}
      {said !== undefined && (
        <ReadRow label={copy.consent} value={said.consent === null ? copy.noConsent : copy.consents[said.consent]} />
      )}
      {stands}
      <StatusRow page={page} id={step.id} isOff={step.off === true} />
    </div>
  );
}

/** A sign-in code, whose words are WhatsApp's own, or a message no template is known for. */
export function CodeRows({ page, step }: { page: FlowPage; step: Message }) {
  const said = messageOf(page.flow, step);
  if (said === undefined) return <MessageRows page={page} step={step} stands={null} />;
  const standing = said.approved ? (
    <Badge tone="done">{copy.passed}</Badge>
  ) : (
    <Badge tone="attention">{copy.waits}</Badge>
  );
  return (
    <>
      <div className={styles.said}>
        <div className={form.record}>
          <ReadRow item label={copy.words} value={<MessagePreview>{wordsOf(said)}</MessagePreview>} />
        </div>
      </div>
      <MessageRows page={page} step={step} stands={<ReadRow label={copy.withWhatsApp.en} value={standing} />} />
    </>
  );
}

/** Who waits at a call for a yes, and where Growth give it. */
function ForYesRow({ page, id }: { page: FlowPage; id: string }) {
  const { mayCall } = useAccess();
  const people = page.flow.awaiting_yes[id] ?? 0;
  if (people === 0) return null;
  const value = (
    <>
      {copy.forYes(people)}
      {mayCall("GET /api/call-asks/{id}") && (
        <span className={styles.sub}>
          <OpsLink to="/tasks">{copy.openTasks}</OpsLink>
        </span>
      )}
    </>
  );
  return <ReadRow label={copy.waitingNow} value={value} />;
}

interface CallRowsProps {
  readonly page: FlowPage;
  readonly step: Call;
  readonly told: ReactNode;
  readonly late: ReactNode;
  readonly tries: ReactNode;
  readonly stands: ReactNode;
}

/** A call's rows but its kind, its words and what it finds out, around who approved those (./CallDrawer.tsx). */
export function CallRows({ page, step, told, late, tries, stands }: CallRowsProps) {
  return (
    <div className={form.record}>
      {told}
      {late}
      {tries}
      <ReadRow label={copy.hours} value={upper(callHoursWords(page.flow, step))} />
      <AfterRow page={page} id={step.id} />
      <ForYesRow page={page} id={step.id} />
      <ReadRow label={copy.consent} value={copy.consents.contact} />
      {stands}
      <StatusRow page={page} id={step.id} isOff={step.off === true} />
    </div>
  );
}

// What happened on a visit, under its facts in its drawer (./BlockDrawer.tsx): each step the technician took, when and
// by whom, how it ended, and a way to the client's photographs. Read when the drawer opens. A landed step can be sent
// back to the technician with why, and says so until they do it again (docs/decisions/0246-closed-and-sent-back.md).

import { useLoad } from "@maneman/ui/useLoad";
import { PanelFailed } from "@maneman/ui/States";
import { clockOf } from "@maneman/web-kit/dates";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Timeline, type TimelineTone } from "@maneman/ui/Timeline";
import { Button } from "@maneman/ui/Button";
import { classes } from "@maneman/ui/classes";
import { Fragment, useCallback, useState, type ReactNode } from "react";
import { OpsLink } from "../frame/Shell.tsx";
import { dispatch } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import { rowPath } from "@maneman/ui/target";
import { clientPath, sectionOf } from "../route.ts";
import { strong, typeLook } from "@maneman/ui/type";
import styles from "./dispatch.module.css";
import { dispatchApi, type SentBackKind } from "./dispatch-api.ts";
import { SendBack } from "./SendBack.tsx";
import type { components } from "../api-schema.ts";

const copy = dispatch.drawer.story;

type Step = components["schemas"]["VisitStory"]["steps"][number];

/** What the step was, and on the last how the visit ended: "Arrived", "Closed, done". */
const wordsOf = ({ kind, outcome }: Step): string =>
  copy.step(copy.steps[kind] ?? kind, outcome === null ? undefined : copy.outcomes[outcome]);

/** One sent back waits on the technician; the one that closed the visit ends the story. */
function toneOf(step: Step, sentBack: string | null): TimelineTone {
  if (sentBack !== null) return "waiting";
  return step.outcome === null ? "ours" : "done";
}

/** Beneath a step: by whom, what they left at the door, and why it was sent back or the way to send it back. */
function StepText(props: {
  readonly step: Step;
  readonly sentBack: string | null;
  readonly onSendBack: (() => void) | null;
}) {
  const { technician, door } = props.step;
  const parts: [string, ReactNode][] = [];
  if (technician !== null) parts.push(["by", technician]);
  if (door?.note !== undefined && door.note !== null) parts.push(["note", copy.doorNote(door.note)]);
  if (door?.photo === true) {
    const to = rowPath(sectionOf("payments").path, "case", door.case_id);
    parts.push([
      "photo",
      <OpsLink key="photo" to={to}>
        {copy.doorPhoto}
      </OpsLink>,
    ]);
  }
  return (
    <div className={styles.storyWhat}>
      {parts.length > 0 && (
        <span>
          {parts.map(([key, part], at) => (
            <Fragment key={key}>
              {at > 0 && " · "}
              {part}
            </Fragment>
          ))}
        </span>
      )}
      {props.sentBack !== null && <InlineMessage tone="note">{copy.sendBack.sent(props.sentBack)}</InlineMessage>}
      {props.onSendBack !== null && (
        <Button words variant="secondary" size="small" onClick={props.onSendBack}>
          {copy.sendBack.action}
        </Button>
      )}
    </div>
  );
}

type SignOff = NonNullable<components["schemas"]["VisitStory"]["sign_off"]>;

/** A sign-off for ops to look at: declined, or flagged. */
const needsALook = (signOff: SignOff): boolean => signOff.state === "declined" || signOff.state === "flagged";

/** The client's sign-off of the fit, as the story's last line. */
function signOffLine(signOff: SignOff): string {
  const words = copy.signOff;
  switch (signOff.state) {
    case "asked":
      return words.asked;
    case "flagged":
      return words.flagged(signOff.flag_text ?? "");
    case "signed":
      return words.signed([
        ...(signOff.signed_at === null ? [] : [clockOf(signOff.signed_at)]),
        ...(signOff.flag_text === null ? [] : [words.flaggedFirst(signOff.flag_text)]),
      ]);
    case "declined":
      return [
        words.declined(signOff.declined_reason ?? ""),
        ...(signOff.flag_text === null ? [] : [words.flaggedFirst(signOff.flag_text)]),
      ].join(", ");
  }
}

type Approval = NonNullable<components["schemas"]["VisitStory"]["fit_approval"]>;

/** The hair system sent to the client to approve and pay for, and where it stands: "…: Mane Man Natural · Paid 1:42 pm". */
function approvalLine(approval: Approval): string {
  const words = copy.fitApproval;
  const parts = [words.sent(approval.product_name ?? approval.product)];
  if (approval.state === "not_this_one") parts.push(words.notThisOne);
  if (approval.state === "free") parts.push(words.free);
  if (approval.state === "paid" && approval.refunded) {
    parts.push(approval.fitted ? words.refundedFitted : words.refunded);
  } else if (approval.state === "paid") {
    parts.push(words.paid(approval.paid_at === null ? null : clockOf(approval.paid_at)));
  }
  return parts.join(" · ");
}

export function VisitStory({ visitId, clientId }: { visitId: string; clientId: string | null }) {
  const read = useCallback(() => dispatchApi.story(visitId), [visitId]);
  const [loaded, retry] = useLoad(read);
  const [sending, setSending] = useState<Step | null>(null);
  const access = useAccess();
  const mayRead = access.mayCall("GET /api/visits/{id}/story");
  const maySendBack = access.mayCall("POST /api/visits/{id}/send-back");
  if (!mayRead || loaded.state === "loading") return null;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  const {
    steps,
    sent_back: sentBack,
    may_send_back: mayBack,
    sign_off: signOff,
    fit_approval: approval,
  } = loaded.value;
  const lastOf = (kind: string) => steps.findLastIndex((one) => one.kind === kind);
  return (
    <section className={styles.story} aria-labelledby={`story-${visitId}`}>
      <h3 id={`story-${visitId}`} className={typeLook("body", classes(strong, styles.storyTitle))}>
        {copy.title}
      </h3>
      {steps.length === 0 ? (
        <p className={typeLook("body", styles.storyNone)}>{copy.none}</p>
      ) : (
        <Timeline
          items={steps.map((step, at) => {
            const isLast = lastOf(step.kind) === at;
            const why = isLast ? (sentBack.find((one) => one.kind === step.kind)?.reason ?? null) : null;
            const maySend = isLast && maySendBack && mayBack.some((kind) => kind === step.kind);
            return {
              key: `${step.kind}-${String(at)}`,
              when: clockOf(step.at),
              who: wordsOf(step),
              tone: toneOf(step, why),
              text: (
                <StepText
                  step={step}
                  sentBack={why}
                  onSendBack={
                    maySend
                      ? () => {
                          setSending(step);
                        }
                      : null
                  }
                />
              ),
            };
          })}
        />
      )}
      {approval !== null && <InlineMessage tone="note">{approvalLine(approval)}</InlineMessage>}
      {signOff !== null && (
        <InlineMessage tone={needsALook(signOff) ? "error" : "note"}>{signOffLine(signOff)}</InlineMessage>
      )}
      {clientId !== null && steps.some((step) => step.kind.endsWith("photos")) && (
        <OpsLink to={clientPath(clientId, "photos")}>{copy.photos}</OpsLink>
      )}
      {sending !== null && (
        <SendBack
          visitId={visitId}
          kind={sending.kind as SentBackKind}
          what={wordsOf(sending)}
          onSent={() => {
            setSending(null);
            retry();
          }}
          onBack={() => {
            setSending(null);
          }}
        />
      )}
    </section>
  );
}

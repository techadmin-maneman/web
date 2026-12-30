// The Payments page's disputes: a charge the client disputed in the app, with the evidence its no-show was ruled on,
// what it took and the client's words, and Refund or Uphold, each with a note
// (docs/decisions/0096-a-no-shows-charge-and-its-dispute.md). The client is told the ruling, never the note.

import { Field, TextArea } from "@maneman/ui/Field";
import { CaseHead, caseNameLook } from "@maneman/ui/CaseHead";
import { REASON_MAX_CHARS } from "@rules/policy/decision-reasons.ts";
import { Button } from "@maneman/ui/Button";
import { useLoad } from "@maneman/ui/useLoad";
import { clockOf, indiaDate, minutesBetween } from "@maneman/web-kit/dates";
import { rupees } from "@maneman/web-kit/money";
import { useEffect, useState } from "react";
import { type DisputeRuling, type NoShowDispute } from "../api.ts";
import { DecisionQueue } from "@maneman/ui/DecisionQueue";
import { Reach } from "../clients/index.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { noShows } from "../content.ts";
import { REFUNDING_A_DISPUTE, useAccess } from "../lib/access.ts";
import { Left } from "../lib/Left.tsx";
import { clientPath } from "../route.ts";
import { Panel } from "@maneman/ui/Panel";
import { PanelWaits } from "../lib/PanelWaits.tsx";
import { Distance } from "./Distance.tsx";
import { typeLook } from "@maneman/ui/type";
import shared from "./no-shows.module.css";
import styles from "./disputes.module.css";
import { Refusal } from "@maneman/ui/Refusal";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import { useMissing } from "@maneman/ui/useMissing";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { askRefund } from "../content/common.ts";
import { whyRefused, useAsk } from "../lib/ask.ts";
import { paymentsApi } from "./payments-api.ts";
import { notDeliveredOf } from "./not-sent.ts";
import { apiNow } from "@maneman/web-kit/clock";
import { dayTime, plainDay } from "@maneman/web-kit/plain-date";

const copy = noShows.dispute;

/** "Vikram Sethi disputes the charge", their name opening their visits. */
function Title({ person }: { person: NoShowDispute["person"] }) {
  if (person === null) return copy.erased;
  return (
    <>
      <OpsLink className={caseNameLook} to={clientPath(person.id, "visits")}>
        {person.name}
      </OpsLink>{" "}
      {copy.title}
    </>
  );
}

const tookWhat = (each: NoShowDispute): string => (each.kept > 0 ? rupees(each.kept) : copy.credit);

/** "The charge kept Rs. 1,000, for the visit of Sat 19 Sep", or the credit it spent. */
function tookOf(each: NoShowDispute): string {
  const what = tookWhat(each);
  const day = each.window_start === null ? noShows.queue.noDay : plainDay(indiaDate(each.window_start));
  return copy.took(what, day);
}

function waitedOf(each: NoShowDispute): string {
  if (each.closed_at === null) return noShows.queue.notClosed;
  return noShows.queue.waited(minutesBetween(each.checked_in_at, each.closed_at), clockOf(each.closed_at));
}

/** Whether the reminder reached the client, was sent and never delivered, or never went at all. */
function messageOf(each: NoShowDispute): string {
  if (each.message_delivered_at !== null) return noShows.queue.message.delivered(clockOf(each.message_delivered_at));
  return notDeliveredOf(each);
}

/** The check-in's time, and the phone's own where the bounds moved it (src/policy/phone-clock.ts). */
function checkInOf(each: NoShowDispute): string {
  const at = clockOf(each.checked_in_at);
  const said = each.phone_checked_in_at;
  if (said === null || said.slice(0, 16) === each.checked_in_at.slice(0, 16)) return at;
  const sameDay = indiaDate(said) === indiaDate(each.checked_in_at);
  return copy.adjusted(at, sameDay ? clockOf(said) : dayTime(said));
}

/** The board's four rows, in its order. */
function Evidence({ each }: { each: NoShowDispute }) {
  const rows = [
    [copy.facts.checkIn, checkInOf(each)],
    [copy.facts.distance, <Distance key="distance" metres={each.distance_m} radius={each.radius_m} />],
    [copy.facts.whatsapp, messageOf(each)],
    [copy.facts.waited, waitedOf(each)],
  ] as const;
  return (
    <dl className={shared.facts}>
      {rows.map(([name, value]) => (
        <div className={typeLook("body", shared.fact)} key={name}>
          <dt className={shared.factName}>{name}</dt>
          <dd className={shared.factValue}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** What the person's access lets them do with a dispute: uphold the charge, and refund it, which gives money back. */
interface MayRule {
  readonly uphold: boolean;
  readonly refund: boolean;
}

interface DisputeProps {
  readonly each: NoShowDispute;
  readonly now: Date;
  readonly may: MayRule;
  readonly onRuled: () => void;
}

function AskRefund({
  each,
  ...answers
}: {
  each: NoShowDispute;
  onYes: () => Promise<string | null>;
  onNo: () => void;
}) {
  return (
    <ConfirmSheet
      act="dispute.refund"
      {...askRefund(tookWhat(each), each.person?.name ?? null)}
      tone="danger"
      {...answers}
    />
  );
}

function Dispute({ each, now, may, onRuled }: DisputeProps) {
  const [reason, setReason] = useState("");
  const [refused, setRefused] = useState<string | null>(null);
  const [upholding, once] = useOneAtATime();
  const { asking, ask, close } = useAsk();
  const missing = useMissing({ reason: reason.trim() === "" ? "" : null });

  const rule = (ruling: DisputeRuling) =>
    whyRefused(copy.errors, paymentsApi.ruleOnDispute(each.id, ruling, reason.trim()), () => {
      close();
      onRuled();
    });
  const uphold = () =>
    once(async () => {
      setRefused(null);
      setRefused(await rule("upheld"));
    });
  // Not "dispute-…", which is the queue row's own id, and the address a task links to.
  const titleId = `dispute-title-${each.id}`;
  return (
    <section aria-labelledby={titleId}>
      <CaseHead
        lead={copy.label}
        title={<Title person={each.person} />}
        titleId={titleId}
        end={<Left due={each.due} now={now} />}
      />
      {each.person !== null && <Reach name={each.person.name} mobile={each.person.mobile} />}
      {each.reason === null ? (
        <p className={typeLook("body", styles.disputeWords)}>{copy.wordsErased}</p>
      ) : (
        <blockquote className={typeLook("body", styles.disputeWords)}>{each.reason}</blockquote>
      )}
      <p className={typeLook("body", shared.caseSub)}>{tookOf(each)}</p>
      <Evidence each={each} />
      {may.uphold && (
        <>
          <Field label={copy.reason.label} look={{ label: shared.reasonLabel }} error={missing.at("reason")}>
            {(control) => (
              <TextArea
                {...control}
                className={shared.reasonField}
                maxLength={REASON_MAX_CHARS}
                value={reason}
                disabled={upholding}
                onChange={(event) => {
                  setReason(event.target.value);
                }}
              />
            )}
          </Field>
          {refused !== null && <Refusal className={shared.error} said={refused} />}
          <div className={shared.actions} role="group" aria-label={copy.ruling}>
            {may.refund && (
              <Button
                variant="primary"
                size="small"
                settling={upholding}
                onClick={missing.press(() => {
                  setRefused(null);
                  ask();
                })}
              >
                {copy.refund}
              </Button>
            )}
            <Button words variant="secondary" size="small" busy={upholding} onClick={missing.press(uphold)}>
              {copy.uphold}
            </Button>
          </div>
          {asking && <AskRefund each={each} onYes={() => rule("refunded")} onNo={close} />}
        </>
      )}
    </section>
  );
}

/** `onRuled`: a dispute was ruled on, which may have refunded money today. */
export function Disputes({ onRuled, onCount }: { onRuled: () => void; onCount: (waiting: number) => void }) {
  const [loaded, retry] = useLoad(paymentsApi.disputes);
  const access = useAccess();
  // By id: a ruling reads the list again, which leaves the dispute out once the server has it.
  const [ruledHere, setRuledHere] = useState<readonly string[]>([]);
  const waiting =
    loaded.state === "loaded" ? loaded.value.disputes.filter((each) => !ruledHere.includes(each.id)).length : 0;
  useEffect(() => {
    onCount(waiting);
  }, [onCount, waiting]);
  if (loaded.state !== "loaded") {
    return (
      <Panel titleId="disputes" title={copy.queueTitle}>
        <PanelWaits loaded={loaded} onRetry={retry} />
      </Panel>
    );
  }

  const now = new Date(apiNow());
  const uphold = access.mayCall("POST /api/no-shows/disputes/{id}/ruling");
  const may: MayRule = { uphold, refund: uphold && access.reaches(REFUNDING_A_DISPUTE) };
  return (
    <DecisionQueue
      titleId="disputes"
      title={copy.queueTitle}
      items={loaded.value.disputes}
      more={loaded.value.more}
      rowKind="dispute"
      empty={copy.none}
    >
      {(each, ruled) => (
        <Dispute
          each={each}
          now={now}
          may={may}
          onRuled={() => {
            ruled();
            setRuledHere((ids) => [...ids, each.id]);
            say({ words: SAID.saved });
            onRuled();
          }}
        />
      )}
    </DecisionQueue>
  );
}

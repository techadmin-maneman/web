// Money › Charges: each no-show case with its evidence, charged or waived here, beside the disputed charges
// (Disputes.tsx), as the redesign draws them; the rulings beneath, today's or other days' (Decided.tsx), then the day's
// money over the charges kept on it (docs/decisions/0096-a-no-shows-charge-and-its-dispute.md). A ruling needs a
// reason and a charge is asked about once more; the server never charges by itself (src/policy/no-show.ts).

import { keptWhole } from "@maneman/web-kit/kept-whole";
import { dayTime, plainDay } from "@maneman/web-kit/plain-date";
import { WAITING_FOR } from "../content/common.ts";
import { typeLook } from "@maneman/ui/type";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { askedIn, DISMISS, SAID } from "@maneman/ui/words";
import { DatePicker } from "@maneman/ui/DatePicker";
import { Field, TextArea } from "@maneman/ui/Field";
import { REASON_MAX_CHARS } from "@rules/policy/decision-reasons.ts";
import { errorText } from "@maneman/web-kit/refusal";
import { Button } from "@maneman/ui/Button";
import { Panel } from "@maneman/ui/Panel";
import { type Loaded, useLoad } from "@maneman/ui/useLoad";
import { clockOf, indiaDate, indiaTimeOf, minutesBetween, todayInIndia } from "@maneman/web-kit/dates";
import { rupees } from "@maneman/web-kit/money";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { useHeaderSub } from "../frame/PageHead.tsx";
import { type ChargePreview, type NoShowCase } from "../api.ts";
import { DecisionQueue } from "@maneman/ui/DecisionQueue";
import { OpsLink } from "../frame/Shell.tsx";
import { noShows } from "../content.ts";
import { useAccess, WAIVING_A_NO_SHOW } from "../lib/access.ts";
import { Left } from "../lib/Left.tsx";
import { clientPath } from "../route.ts";
import { Charges } from "./Charges.tsx";
import { Disputes } from "./Disputes.tsx";
import { Distance } from "./Distance.tsx";
import { PanelWaits } from "../lib/PanelWaits.tsx";
import styles from "./no-shows.module.css";
import { Refusal } from "@maneman/ui/Refusal";
import { say } from "@maneman/ui/say";
import { paymentsApi } from "./payments-api.ts";
import { ChargeButton, keepsNothing } from "./ChargeButton.tsx";
import { DoorPhoto } from "./DoorPhoto.tsx";
import { Decided } from "./Decided.tsx";
import { apiNow } from "@maneman/web-kit/clock";

type Choice = "charged" | "waived";

/** India's date today, by this computer's clock. */
const indiaToday = () => todayInIndia(apiNow());

/** The field that asks for another day, in the panel's head beside the day it names. */
function DayPick({ shown, onDay }: { shown: string; onDay: (date: string) => void }) {
  return (
    <Field label={noShows.money.pick} labelHidden>
      {(control) => (
        <DatePicker
          {...control}
          label={noShows.money.pick}
          pill
          max={indiaToday()}
          value={shown}
          shown={plainDay(shown)}
          onDay={(day) => {
            if (day !== "") onDay(day);
          }}
        />
      )}
    </Field>
  );
}

function Money() {
  // The day asked for; null for today, which the API answers when it is given no date.
  const [asked, setAsked] = useState<string | null>(null);
  const load = useCallback(() => paymentsApi.dayMoney(asked), [asked]);
  const [loaded, retry] = useLoad(load);
  const copy = noShows.money;

  if (loaded.state !== "loaded") {
    // The day asked for, or today, which is the one read first.
    const day = asked ?? indiaToday();
    return (
      <Panel
        titleId="day-money"
        title={copy.title(plainDay(day), day === indiaToday())}
        actions={<DayPick shown={day} onDay={setAsked} />}
      >
        <PanelWaits loaded={loaded} onRetry={retry} shape="figures" />
      </Panel>
    );
  }

  const day = loaded.value;
  const isToday = day.date === indiaToday();
  return (
    <Panel
      titleId="day-money"
      title={copy.title(plainDay(day.date), isToday)}
      actions={<DayPick shown={asked ?? day.date} onDay={setAsked} />}
    >
      <dl className={styles.figures}>
        <div className={styles.figure}>
          <dt className={typeLook("secondary", styles.figureName)}>{copy.figures.collected(isToday)}</dt>
          <dd className={typeLook("figure", styles.amount)}>{rupees(day.collected)}</dd>
        </div>
        <div className={styles.figure}>
          <dt className={typeLook("secondary", styles.figureName)}>
            {copy.figures.processing}
            {day.refunded > 0 && <span className={styles.aside}>{copy.refunded(rupees(day.refunded), isToday)}</span>}
          </dt>
          <dd className={typeLook("figure", styles.amount)}>{rupees(day.refunds_processing)}</dd>
        </div>
        <div className={styles.figure}>
          <dt className={typeLook("secondary", styles.figureName)}>{copy.figures.charged}</dt>
          <dd className={typeLook("figure", styles.amount)}>{rupees(day.charged)}</dd>
        </div>
      </dl>
      <h3 className={typeLook("card", styles.chargesTitle)}>{copy.charges.title}</h3>
      <Charges charges={day.charges} today={isToday} more={day.more} />
    </Panel>
  );
}

const copy = noShows.queue;

/** "5 h 8 m after the booked start", or before it, as the Technicians page writes a length. */
function offsetOf(minutesLate: number): string {
  if (minutesLate === 0) return copy.onTime;
  const words = copy.span(Math.abs(minutesLate));
  return minutesLate > 0 ? copy.after(words) : copy.before(words);
}

/** An instant as the queue dates one: "Fri 18 Sep, 6:03 pm". */
const datedOf = (instant: string) => keptWhole(dayTime(instant));

function bookedOf(each: NoShowCase): string {
  if (each.window_start === null || each.window_end === null) return noShows.money.charges.undated;
  return copy.booked(
    plainDay(indiaDate(each.window_start)),
    indiaTimeOf(each.window_start),
    indiaTimeOf(each.window_end),
  );
}

function checkInOf(each: NoShowCase): string {
  const time = clockOf(each.checked_in_at);
  return each.minutes_late === null ? time : copy.checkIn(time, offsetOf(each.minutes_late));
}

function messageOf(each: NoShowCase): string {
  if (each.message_state === "delivered" && each.message_delivered_at !== null) {
    return copy.message.delivered(datedOf(each.message_delivered_at));
  }
  if (each.message_state === "delivered") return copy.message.sent;
  return copy.message[each.message_state];
}

/**
 * How long they waited, from the check-in to the close, and not the wait the
 * rules asked for. A check-in that reached us well after the phone's time says
 * how long it had been with us too, since that is the part our clock vouches for.
 */
function waitedOf(each: NoShowCase): string {
  if (each.closed_at === null) return copy.notClosed;
  const closed = clockOf(each.closed_at);
  const byPhone = minutesBetween(each.checked_in_at, each.closed_at);
  const withUs = minutesBetween(each.received_at, each.closed_at);
  return byPhone === withUs ? copy.waited(byPhone, closed) : copy.waitedBoth(byPhone, withUs, closed);
}

function Facts({ each }: { each: NoShowCase }) {
  const claimed = each.phone_checked_in_at;
  const rows: readonly (readonly [string, ReactNode])[] = [
    [copy.facts.booked, bookedOf(each)],
    [copy.facts.checkIn, checkInOf(each)],
    // The phone's own word, where the bounds would not take it (src/policy/phone-clock.ts).
    ...(claimed === null || claimed === each.checked_in_at ? [] : [[copy.facts.claimed, datedOf(claimed)] as const]),
    [copy.facts.received, datedOf(each.received_at)],
    [
      copy.facts.distance,
      <Distance key="distance" metres={each.distance_m} radius={each.radius_m} letIn={each.let_in} />,
    ],
    [copy.facts.whatsapp, messageOf(each)],
    [copy.facts.waited, waitedOf(each)],
    // What the technician added at the door, where they added anything.
    ...(each.door_note === null ? [] : [[copy.facts.note, each.door_note] as const]),
    ...(each.door_photo ? [[copy.facts.photo, <DoorPhoto key="door" caseId={each.id} />] as const] : []),
  ];

  return (
    <dl className={styles.facts}>
      {rows.map(([name, value]) => (
        <div className={typeLook("body", styles.fact)} key={name}>
          <dt className={styles.factName}>{name}</dt>
          <dd className={styles.factValue}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The case's first line: the client, a way to their page, or why there is none. */
function Client({ each }: { each: NoShowCase }) {
  if (each.person === null) return <span className={typeLook("body")}>{copy.erased}</span>;
  return (
    <OpsLink className={typeLook("body", styles.client)} to={clientPath(each.person.id, "visits")}>
      {each.person.name}
    </OpsLink>
  );
}

/** What charging keeps of what was paid and what it refunds, as one question: "Keep Rs. 1,234 of the Rs. 1,234 paid?" */
function chargeQuestion(preview: ChargePreview): string {
  const confirm = copy.confirm;
  const { paid, kept } = preview;
  if (paid === 0) return preview.credit_kept ? confirm.keepsCredit : confirm.nothingPaid;
  if (kept === paid) return confirm.keepsAll(rupees(paid));
  if (kept === 0) return confirm.keepsNone(rupees(paid));
  return confirm.keepsPart(rupees(kept), rupees(paid), rupees(paid - kept));
}

function questionOf(preview: Loaded<ChargePreview>): string {
  if (preview.state === "loading") return copy.confirm.working;
  if (preview.state === "failed") return copy.confirm.failed;
  return chargeQuestion(preview.value);
}

/** A charge on a visit paid for in money and with a credit keeps both, and the question names only the money. */
const keepsCreditToo = (preview: Loaded<ChargePreview>): boolean =>
  preview.state === "loaded" && preview.value.paid > 0 && preview.value.credit_kept;

/** The charge, asked about once more with what it keeps and refunds. It cannot be sent until the figures are in. */
function ConfirmCharge(props: { each: NoShowCase; onCharge: () => Promise<string | null>; onBack: () => void }) {
  const { each } = props;
  const [preview] = useLoad(useCallback(() => paymentsApi.chargePreview(each.id), [each.id]));
  const [title, more] = askedIn(questionOf(preview));
  return (
    <ConfirmSheet
      title={title}
      body={more}
      yes={keepsNothing(preview) ? copy.closeNoShow : copy.confirmCharge}
      sending={copy.deciding}
      no={DISMISS.back}
      ready={preview.state === "loaded"}
      onYes={props.onCharge}
      onNo={props.onBack}
    >
      {keepsCreditToo(preview) && <p className={typeLook("secondary", styles.confirmNote)}>{copy.confirm.creditToo}</p>}
      <p className={typeLook("secondary", styles.confirmNote)}>{copy.confirm.who}</p>
    </ConfirmSheet>
  );
}

/** The case as anyone who may read it sees it: the client, the visit, and the evidence. */
function CaseFacts({ each, now }: { each: NoShowCase; now: Date }) {
  return (
    <>
      <div className={styles.caseHead}>
        <Client each={each} />
        <Left due={each.due} now={now} />
      </div>
      <p className={typeLook("body", styles.caseSub)}>
        {each.visit_date === null ? copy.undated : copy.visit(plainDay(each.visit_date))}
        {each.technician !== null && ` · ${copy.attended(each.technician)}`}
      </p>
      <Facts each={each} />
      {each.closed_early && (
        <p className={typeLook("body", styles.closedEarly)} role="note">
          {copy.closedEarly}
        </p>
      )}
    </>
  );
}

/** What the person's access lets them do with a case: charge it, and waive it, which gives money back. */
interface MayRule {
  readonly charge: boolean;
  readonly waive: boolean;
}

interface CaseProps {
  readonly each: NoShowCase;
  readonly now: Date;
  readonly may: MayRule;
  readonly onDecided: () => void;
}

function Case({ each, now, may, onDecided }: CaseProps) {
  const [confirming, setConfirming] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [waiving, once] = useOneAtATime();

  const missing = useMissing({ reason: reason.trim() === "" ? WAITING_FOR.reason : null });
  /** Null once decided, or why not, in words. */
  const decide = async (choice: Choice) => {
    const answer = await paymentsApi.decideNoShow(each.id, choice, reason.trim());
    if (!answer.ok) return errorText(copy.errors, { code: answer.code });
    // The question goes before its case, so the keyboard it hands back is the queue's to pass on.
    setConfirming(false);
    onDecided();
    return null;
  };
  const waive = () =>
    once(async () => {
      setRefused(null);
      setRefused(await decide("waived"));
    });

  if (!may.charge) return <CaseFacts each={each} now={now} />;

  return (
    <>
      <CaseFacts each={each} now={now} />
      <Field label={copy.reason.label} look={{ label: styles.reasonLabel }} error={missing.at("reason")}>
        {(control) => (
          <TextArea
            {...control}
            className={styles.reasonField}
            maxLength={REASON_MAX_CHARS}
            value={reason}
            disabled={waiving}
            onChange={(event) => {
              setReason(event.target.value);
            }}
          />
        )}
      </Field>
      {refused !== null && <Refusal className={styles.error} said={refused} />}
      <div className={styles.actions}>
        <ChargeButton
          caseId={each.id}
          disabled={waiving}
          onClick={missing.press(() => {
            setRefused(null);
            setConfirming(true);
          })}
        />
        {may.waive && (
          <Button words variant="secondary" size="small" busy={waiving} onClick={missing.press(waive)}>
            {copy.waive}
          </Button>
        )}
      </div>
      {confirming && (
        <ConfirmCharge
          each={each}
          onCharge={() => decide("charged")}
          onBack={() => {
            setConfirming(false);
          }}
        />
      )}
    </>
  );
}

function NoShowQueue({ onDecided, onCount }: { onDecided: () => void; onCount: (waiting: number) => void }) {
  const [loaded, retry] = useLoad(paymentsApi.noShows);
  const access = useAccess();
  // By id: a ruling reads the list again, which leaves the case out once the server has it.
  const [ruledHere, setRuledHere] = useState<readonly string[]>([]);
  const waiting =
    loaded.state === "loaded" ? loaded.value.cases.filter((each) => !ruledHere.includes(each.id)).length : 0;
  useEffect(() => {
    onCount(waiting);
  }, [onCount, waiting]);
  if (loaded.state !== "loaded") {
    return (
      <Panel titleId="no-shows" title={copy.title}>
        <PanelWaits loaded={loaded} onRetry={retry} />
      </Panel>
    );
  }

  const now = new Date(apiNow());
  const charge = access.mayCall("POST /api/no-shows/{id}/decision");
  const may: MayRule = { charge, waive: charge && access.reaches(WAIVING_A_NO_SHOW) };
  return (
    <DecisionQueue
      titleId="no-shows"
      title={copy.title}
      items={loaded.value.cases}
      more={loaded.value.more}
      rowKind="case"
      empty={copy.empty}
    >
      {(each, ruled) => (
        <Case
          each={each}
          now={now}
          may={may}
          onDecided={() => {
            ruled();
            setRuledHere((ids) => [...ids, each.id]);
            say({ words: SAID.saved });
            onDecided();
          }}
        />
      )}
    </DecisionQueue>
  );
}

export function NoShowsScreen() {
  // Each ruling reads the day's money again, so it does not stand as it was before it; the rulings beneath read
  // themselves again, the days chosen there kept.
  const [rulings, setRulings] = useState(0);
  const ruled = useCallback(() => {
    setRulings((count) => count + 1);
  }, []);
  // How many wait on a ruling, said beside the page's title: the no-shows and the disputed charges.
  const [noShowsWaiting, setNoShowsWaiting] = useState(0);
  const [disputesWaiting, setDisputesWaiting] = useState(0);
  const waiting = noShowsWaiting + disputesWaiting;
  useHeaderSub(waiting === 0 ? undefined : noShows.toDecide(waiting));
  return (
    <div className={styles.screen}>
      <div className={styles.toDecide}>
        <NoShowQueue onDecided={ruled} onCount={setNoShowsWaiting} />
        <Disputes onRuled={ruled} onCount={setDisputesWaiting} />
      </div>
      <Decided />
      <Money key={`money-${String(rulings)}`} />
    </div>
  );
}

// The visit day on Home's card (design/client-redesign, the live card): from the morning of the visit to its end, where
// it stands, as the technician's app moves it on: a move ops asked for; their word on the way, running late or at the
// gate; at the door and how long they wait; the step under way; the line to accept on a patch we did not supply; the
// hair system to approve and pay for; the client's sign-off of a fit; done, being closed, or missed. Home is read again
// every 30 seconds while it is live, and its title is announced as it changes.

import { CLIENT_ICONS, GLYPHS } from "@maneman/brand/icons";
import { ButtonLink, buttonLook } from "@maneman/ui/Button";
import { StepProgress, stepStates } from "@maneman/ui/Progress";
import { apiNow } from "@maneman/web-kit/clock";
import { clockOf, shortDate, todayInIndia } from "@maneman/web-kit/dates";
import { plainDay } from "@maneman/web-kit/plain-date";
import { firstNameOf } from "@rules/lib/names.ts";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { VisitSummary } from "../api.ts";
import { home as homeCopy, live, note } from "../content.ts";
import { payAtVisitLine } from "./paid-line.ts";
import { AppLink } from "../frame/Shell.tsx";
import { oneVisitOf, summaryName } from "../lib/visit.ts";
import { useSession } from "../session.ts";
import { liveStateOf, MOVING, SETTLED, TRACK_AT, type LiveState } from "./live-state.ts";
import type { OwnPatchAsk } from "./own-patch-ask.ts";
import { ChangedPayment, OwnPatchPanel } from "./OwnPatchCard.tsx";
import { ProposedMove } from "./ProposedMove.tsx";
import { SignOffPanel, signedLine } from "./SignOffPanel.tsx";
import { chosenLine, FitApprovalPanel } from "./FitApprovalPanel.tsx";
import {
  Actions,
  AddNote,
  changingOf,
  Fact,
  notingOf,
  OneVisitTerms,
  Technician,
  whenText,
  type NotingVisit,
} from "./VisitCard.tsx";
import { whatsappWith } from "../lib/whatsapp.ts";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import home from "./home.module.css";
import styles from "./live-card.module.css";

const MINUTE_MS = 60_000;

/**
 * When the technician should now arrive: their minutes away from their word; running late, their minutes past the
 * arrival window, or past their word where it came after the window.
 */
function arrivingAround(visit: VisitSummary): string | null {
  const update = visit.latest_update;
  const minutes = update?.minutes ?? null;
  if (update === null || minutes === null) return null;
  const said = Date.parse(update.at);
  const from = update.kind === "running_late" ? Math.max(Date.parse(visit.arrives_by), said) : said;
  return clockOf(new Date(from + minutes * MINUTE_MS).toISOString());
}

/** The card's title, and the line beneath it. */
function headOf(visit: VisitSummary, state: LiveState, technician: string): { title: string; line: string | null } {
  const around = arrivingAround(visit);
  const arriving = around === null ? null : live.arrivingAround(around);
  switch (state) {
    case "today":
      return { title: summaryName(visit), line: whenText(visit) };
    case "proposal":
      return { title: live.moveAsked, line: whenText(visit) };
    case "on_the_way":
      return { title: live.onTheWay(technician), line: arriving };
    case "running_late":
      return { title: live.runningLate(technician), line: arriving };
    case "at_the_gate":
      return { title: live.atTheGate(technician), line: null };
    case "arrived":
      return { title: live.atTheDoor(technician), line: null };
    case "in_progress": {
      const step = visit.step;
      return {
        title: live.inProgress,
        line: step === null ? null : live.step(step.index, step.of, live.steps[step.name]),
      };
    }
    case "own_patch":
      return { title: homeCopy.ownPatch.title, line: null };
    case "fit_approval":
      return { title: live.fitApproval.title, line: chosenLine(visit, technician) };
    case "sign_off":
      return { title: live.signOff.title, line: null };
    case "done":
      return { title: live.done, line: signedLine(visit) };
    case "closing":
      return { title: live.closing, line: null };
    case "not_home":
      return { title: live.notHome, line: null };
    case "missed":
      return { title: live.missed, line: null };
  }
}

/** Home read again while the visit is live, so the card follows it. */
function useReadAgain(live: boolean): void {
  const { refresh } = useSession();
  const readAgain = useRef(refresh);
  readAgain.current = refresh;
  useEffect(() => {
    if (!live) return;
    const timer = window.setInterval(() => {
      readAgain.current();
    }, 30_000);
    return () => {
      window.clearInterval(timer);
    };
  }, [live]);
}

function Track({ at }: { at: number }) {
  return (
    <div className={styles.track} aria-hidden="true">
      <StepProgress steps={stepStates(live.track.length, at)} />
      <div className={typeLook("caption", styles.trackNames)}>
        {live.track.map((name, index) => (
          <span key={name} className={index === at ? styles.trackNow : undefined}>
            {name}
          </span>
        ))}
      </div>
    </div>
  );
}

/** The technician's last word, as their app sent it: who, when, and what. */
function Word({ visit, technician }: { visit: VisitSummary; technician: string }) {
  const update = visit.latest_update;
  if (update === null) return null;
  return (
    <p className={typeLook("secondary", styles.word)}>
      <strong>{`${technician}, ${clockOf(update.at)}: `}</strong>
      {`“${live.word[update.kind](update.minutes)}”`}
    </p>
  );
}

/** On the way: a note for the technician, or a word with us on WhatsApp. */
function OnTheWayActions(props: { visit: VisitSummary; noting: NotingVisit; onNoted: (note: string) => void }) {
  const what = summaryName(props.visit);
  return (
    <div className={home.actions}>
      <AddNote what={what} date={shortDate(props.visit.date)} noting={props.noting} onNoted={props.onNoted} />
      <ButtonLink
        variant="outlineOnInk"
        size="control"
        className={home.action}
        href={whatsappWith(live.aboutToday(what))}
        rel="noopener"
      >
        {live.messageUs}
      </ButtonLink>
    </div>
  );
}

/** Before the technician arrives: what is paid at the visit, a one visit's terms, and the client's note. */
function Kept({ visit, clientNote }: { visit: VisitSummary; clientNote: string | null }) {
  const oneVisit = oneVisitOf(visit);
  return (
    <>
      {visit.pay_at_visit !== null && (
        <ul className={typeLook("secondary", home.facts)}>
          <Fact icon={CLIENT_ICONS.receipt}>{payAtVisitLine(visit.pay_at_visit)}</Fact>
        </ul>
      )}
      {oneVisit !== null && <OneVisitTerms price={oneVisit} />}
      {clientNote !== null && <p className={typeLook("secondary", home.place)}>{note.shown(clientNote)}</p>}
    </>
  );
}

/** Paid in the app, or approved with nothing to pay, and the technician still at the hair system: the fit starts next. */
function fitStarting(visit: VisitSummary, technician: string): string | null {
  const approval = visit.fit_approval;
  if (approval === null || (visit.step !== null && visit.step.name !== "hair_system")) return null;
  if (approval.state === "free") return live.fitApproval.approved(technician);
  return approval.state === "paid" && !approval.refunded ? live.fitApproval.paid(technician) : null;
}

function Body({
  visit,
  state,
  technician,
  ownPatch,
}: {
  visit: VisitSummary;
  state: LiveState;
  technician: string;
  ownPatch: OwnPatchAsk | null;
}): ReactNode {
  switch (state) {
    case "proposal":
      return visit.proposed_move === null ? null : <ProposedMove visitId={visit.id} proposal={visit.proposed_move} />;
    case "on_the_way":
    case "running_late":
    case "at_the_gate":
      return (
        <>
          <Word visit={visit} technician={technician} />
          <ul className={typeLook("secondary", home.facts)}>
            {visit.place !== "" && <Fact icon={GLYPHS.pin}>{visit.place}</Fact>}
          </ul>
        </>
      );
    case "arrived":
      return visit.waits_until === null ? null : (
        <p className={typeLook("secondary", styles.line)}>{live.waits(clockOf(visit.waits_until))}</p>
      );
    case "in_progress": {
      const starting = fitStarting(visit, technician);
      return starting === null ? (
        <ChangedPayment servicing={technician} />
      ) : (
        <p className={typeLook("secondary", styles.line)}>{starting}</p>
      );
    }
    case "own_patch":
      return ownPatch === null ? null : <OwnPatchPanel ask={ownPatch} />;
    case "fit_approval":
      return <FitApprovalPanel key={visit.fit_approval?.asks ?? 0} visit={visit} technician={technician} />;
    case "sign_off":
      return <SignOffPanel key={visit.sign_off?.asks ?? 0} visit={visit} technician={technician} />;
    case "done":
      return (
        <AppLink
          className={buttonLook({ variant: "gold", size: "action", className: styles.see })}
          to={`/visits/${visit.id}`}
        >
          {live.seePhotos}
        </AppLink>
      );
    case "not_home":
      return <p className={typeLook("secondary", styles.line)}>{live.notHomeLine}</p>;
    case "closing":
      return <ChangedPayment servicing={null} />;
    case "today":
    case "missed":
      return null;
  }
}

/** Before the technician comes: what is kept on the visit can still be changed. */
const BEFORE: ReadonlySet<LiveState> = new Set(["today", "proposal", "on_the_way", "running_late", "at_the_gate"]);
/** The technician coming: their word, and a note or a message still to send. */
const ON_THE_WAY: ReadonlySet<LiveState> = new Set(["on_the_way", "running_late", "at_the_gate"]);
/** Who is coming, while that still helps. */
const NAMED: ReadonlySet<LiveState> = new Set(["today", "on_the_way", "running_late", "at_the_gate", "arrived"]);

export function LiveCard({
  visit,
  label,
  ownPatch,
}: {
  visit: VisitSummary;
  label: { readonly id: string };
  ownPatch: OwnPatchAsk | null;
}) {
  const state = liveStateOf(visit, ownPatch !== null);
  const today = todayInIndia(apiNow());
  useReadAgain(!SETTLED.has(state) && visit.date === today);
  // A note just saved, shown before the visit is read again.
  const [noted, setNoted] = useState<string | null>(null);
  const clientNote = noted ?? visit.client_note;
  const technician = visit.technician === null ? live.yourTechnician : firstNameOf(visit.technician.name);
  const { title, line } = headOf(visit, state, technician);
  const what = summaryName(visit);
  const track = TRACK_AT[state];
  return (
    <div className={home.card} data-ground="ink">
      <h2 className={typeLook("caption", home.eyebrow)} id={label.id}>
        {MOVING.has(state) && <span className={styles.pulse} aria-hidden="true" />}
        {visit.date === today ? live.today : plainDay(visit.date)}
      </h2>
      <div aria-live="polite">
        <p className={typeLook("page", home.date)}>{title}</p>
        {line !== null && <p className={typeLook("secondary", classes(strong, home.away))}>{line}</p>}
      </div>
      {track !== null && <Track at={track} />}
      <Body visit={visit} state={state} technician={technician} ownPatch={ownPatch} />
      {BEFORE.has(state) && <Kept visit={visit} clientNote={clientNote} />}
      {NAMED.has(state) && visit.technician !== null && <Technician technician={visit.technician} />}
      {ON_THE_WAY.has(state) && (
        <OnTheWayActions visit={visit} noting={{ ...notingOf(visit), note: clientNote }} onNoted={setNoted} />
      )}
      {(state === "today" || state === "proposal") && (
        <Actions
          what={what}
          date={shortDate(visit.date)}
          changing={changingOf(visit, what)}
          noting={{ ...notingOf(visit), note: clientNote }}
          onNoted={setNoted}
          proposed={state === "proposal"}
        />
      )}
    </div>
  );
}

/** Whether Home's card is the visit day's: on its day in India, or once the visit has begun. */
export const isLive = (visit: VisitSummary, today: string): boolean =>
  visit.date === today || (visit.stage !== null && visit.stage !== "booked");

/** Whether the live card leads with the line to accept on a patch we did not supply, so Home asks it nowhere else. */
export const leadsWithOwnPatch = (visit: VisitSummary | null): boolean =>
  visit !== null && liveStateOf(visit, true) === "own_patch";

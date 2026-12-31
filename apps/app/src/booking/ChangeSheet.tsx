// Moving or cancelling a visit (docs/decisions/0046-moving-and-cancelling.md). The sheet asks
// the API what the change costs now, and shows it before the client confirms. Moving goes on to the booking
// sheet's date and window, then pays whatever the move costs. Cancelling is confirmed on the terms shown; if the
// 24 hours ran out meanwhile, the new terms are shown instead.

import { refundDestination } from "../payments/index.ts";
import { fullDate, indiaDate, weekdayName } from "@maneman/web-kit/dates";
import { rupees } from "@maneman/web-kit/money";
import { Button } from "@maneman/ui/Button";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { Notice } from "@maneman/ui/Notice";
import { Refusal } from "@maneman/ui/Refusal";
import { say } from "@maneman/ui/say";
import { Sheet } from "@maneman/ui/Sheet";
import { CLIENT_ICONS, ICONS } from "@maneman/brand/icons";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { api, type BookableType, type CancelTerms, type Me, type MoveTerms } from "../api.ts";
import { booking, change, errors, states } from "../content.ts";
import { plainDay } from "@maneman/web-kit/plain-date";
import { usage } from "../lib/usage.ts";
import { whatsappWith } from "../lib/whatsapp.ts";
import { WhatsAppButton } from "../lib/WhatsAppButton.tsx";
import { useSession } from "../session.ts";
import { BookingSheet } from "./lazy-sheet.tsx";
import { moveButton } from "./late-change.ts";
import { moveLine } from "./steps/shared.tsx";
import { classes } from "@maneman/ui/classes";
import { typeLook } from "@maneman/ui/type";
import styles from "./booking.module.css";

export interface ChangingVisit {
  readonly id: string;
  readonly type: BookableType;
  /** What the card calls it: "Service visit", "Demo and fit". */
  readonly name: string;
  /** India's calendar date. */
  readonly date: string;
  /** What a message to ops says, should the app not be able to change it. */
  readonly message: string;
}

type Step =
  | { readonly kind: "loading" }
  | { readonly kind: "move"; readonly terms: MoveTerms }
  | { readonly kind: "cancel"; readonly terms: CancelTerms; readonly changed: boolean }
  | { readonly kind: "picking"; readonly terms: MoveTerms }
  | { readonly kind: "unchangeable" }
  | { readonly kind: "broken"; readonly what: "move" | "cancel" };

/** The cancel sheet's "One left": the credits the client still has, in words. */
const COUNTS = ["One", "Two", "Three", "Four", "Five", "Six"];

/** What confirming a cancellation says: that a credit is lost, that a fee is kept, or only that it cancels. */
function cancelButton(terms: CancelTerms): string {
  if (terms.credit === "lost") return change.cancel.acceptCredit;
  return terms.kept > 0 ? change.cancel.accept : change.cancel.confirm;
}

/** The terms' line: ruled above when the change is free, and marked in red when it costs. */
const termsClass = (costs: boolean) =>
  costs ? `${typeLook("body", styles.terms)} ${styles.charged}` : typeLook("body", styles.terms);

/** What cancelling gives back, and what it keeps; for a credit booking, what becomes of the credit. */
function cancelLine(terms: CancelTerms, credits: Me["credits"]): string {
  if (terms.credit === "restored") return change.cancel.creditBack;
  if (terms.credit === "lost") {
    const left = credits === null ? null : (COUNTS[credits.visits - 1] ?? String(credits.visits));
    const soonest = credits?.earliest_expiry ?? null;
    const expiry = soonest === null ? "" : fullDate(indiaDate(soonest));
    return change.cancel.creditUsed(left, expiry);
  }
  const destination = refundDestination(terms.destination) ?? change.destination;
  if (terms.refund > 0 && terms.kept > 0) {
    return change.cancel.lessFee(rupees(terms.kept), rupees(terms.refund), destination);
  }
  if (terms.refund > 0) return change.cancel.refund(rupees(terms.refund), destination);
  if (terms.kept > 0) return change.cancel.charged(rupees(terms.kept));
  return change.cancel.nothingPaid;
}

const visitOf = (date: string) => change.visit(weekdayName(date));

/**
 * What the cancel did: that it is done and, where anything was paid, the terms' line, or, while its refund is still being
 * sent, that it is on its way.
 */
function cancelledWords(date: string, terms: CancelTerms, credits: Me["credits"]): string {
  const done = change.cancel.doneLine(visitOf(date));
  if (terms.refund_pending) return `${done} ${change.cancel.refundPending(rupees(terms.refund))}`;
  const line = cancelLine(terms, credits);
  return line === change.cancel.nothingPaid ? done : `${done} ${line}`;
}

/**
 * What a change sheet did to the visit, once it closes; null when nothing changed, and "unsure" where a cancel was sent
 * and nothing said what became of it, so the page is read again.
 */
export type VisitChange = "moved" | "cancelled" | "unsure" | null;

/** Picking the new time is the booking sheet's, in its own dialog. */
function PickAnother(props: { type: ChangingVisit["type"]; terms: MoveTerms; onClose: (hasMoved: boolean) => void }) {
  return <BookingSheet type={props.type} moving={props.terms} onClose={props.onClose} />;
}

/** What moving costs, and the ways on as rows: another time, or cancelling it. */
function MoveStep(props: { terms: MoveTerms; onPick: () => void; onCancelInstead: () => void }) {
  return (
    <>
      <p className={termsClass(props.terms.cost !== "free")}>{moveLine(props.terms)}</p>
      <ListRows className={styles.changeRows}>
        <ListRow icon={CLIENT_ICONS.calendar} title={moveButton(props.terms)} onClick={props.onPick} />
        <ListRow icon={ICONS.cross} title={change.move.cancelInstead} onClick={props.onCancelInstead} />
      </ListRows>
    </>
  );
}

/** What cancelling costs, said before anything is cancelled: what is lost in a notice, and what is free in plain words. */
function CancelCost(props: { terms: CancelTerms; changed: boolean; credits: Me["credits"] }) {
  const { terms } = props;
  const line = cancelLine(terms, props.credits);
  const costs = terms.kept > 0 || terms.credit === "lost";
  return (
    <div className={classes(styles.sheet, (props.changed || costs) && styles.boxFirst)}>
      {props.changed && <Refusal said={change.termsChanged} className={styles.refused} />}
      {costs ? <Notice tone="bad" title={line} /> : <p className={termsClass(false)}>{line}</p>}
    </div>
  );
}

/** A refusal of the terms as a step: a visit that can no longer be moved or priced here goes to ops, not a retry. */
const stepOfRefusal = (code: string, what: "move" | "cancel"): Step =>
  code === "not_changeable" || code === "not_bookable" ? { kind: "unchangeable" } : { kind: "broken", what };

/** Cancels the visit, as the terms shown gave notice; one cancelled is counted, and said in a message that outlives the page. */
async function cancelVisit(visit: ChangingVisit, notice: CancelTerms["notice"], credits: Me["credits"]) {
  const answer = await api.cancel(visit.id, notice, visit.date);
  if (!answer.ok) return answer;
  usage({ name: "visit_cancelled" });
  say({ words: cancelledWords(visit.date, answer.body, credits) });
  return answer;
}

/**
 * Cancels the visit, and what follows: another step, the question again as not done, or the sheet closed. `before` is
 * what was known of it as this was pressed. An answer that was lost may be of a cancel that landed, or that lands once
 * the visit has been asked about and still had terms, and one that can no longer be changed is not as the page has it:
 * the page read again shows what is so.
 */
async function cancelled(
  visit: ChangingVisit,
  terms: CancelTerms,
  before: VisitChange,
  credits: Me["credits"],
): Promise<{ readonly did: VisitChange; readonly then: Step | "failed" | "close" }> {
  const answer = await cancelVisit(visit, terms.notice, credits);
  if (answer.ok) return { did: "cancelled", then: "close" };
  if (answer.code === "not_changeable") {
    return { did: "unsure", then: before === "unsure" ? "close" : { kind: "unchangeable" } };
  }
  if (answer.code === "visit_day_changed") {
    say({ words: change.cancel.moved });
    return { did: "unsure", then: "close" };
  }
  const still = await api.cancelTerms(visit.id);
  // Its hour moved, and it costs what the question says: asked again as not done.
  if (answer.code === "terms_changed" && still.ok && still.body.notice === terms.notice) {
    return { did: before, then: "failed" };
  }
  if (answer.code === "terms_changed") {
    return {
      did: before,
      then: still.ok ? { kind: "cancel", terms: still.body, changed: true } : { kind: "broken", what: "cancel" },
    };
  }
  return { did: "unsure", then: !still.ok && still.code === "not_changeable" ? "close" : "failed" };
}

export function ChangeSheet(props: {
  visit: ChangingVisit;
  start: "move" | "cancel";
  onClose: (change: VisitChange) => void;
}) {
  const { visit, onClose } = props;
  const { me } = useSession();
  const [step, setStep] = useState<Step>({ kind: "loading" });
  const changed = useRef<VisitChange>(null);
  const asks = {
    move: change.move.title(visit.name, plainDay(visit.date)),
    cancel: change.cancel.title(visitOf(visit.date)),
  };

  const show = useCallback(
    async (what: "move" | "cancel") => {
      setStep({ kind: "loading" });
      if (what === "move") {
        const answer = await api.moveTerms(visit.id);
        setStep(answer.ok ? { kind: "move", terms: answer.body } : stepOfRefusal(answer.code, what));
      } else {
        const answer = await api.cancelTerms(visit.id);
        setStep(answer.ok ? { kind: "cancel", terms: answer.body, changed: false } : stepOfRefusal(answer.code, what));
      }
    },
    [visit.id],
  );

  useEffect(() => {
    void show(props.start);
  }, [show, props.start]);

  const close = () => {
    onClose(changed.current);
  };
  /** Null once another step has taken the question's place, or why it was not done. */
  const cancel = async (terms: CancelTerms) => {
    const { did, then } = await cancelled(visit, terms, changed.current, me.credits);
    changed.current = did;
    if (then === "failed") return change.failed;
    if (then === "close") close();
    else setStep(then);
    return null;
  };

  if (step.kind === "picking") {
    const picked = (hasMoved: boolean) => {
      onClose(hasMoved ? "moved" : changed.current);
    };
    return <PickAnother type={visit.type} terms={step.terms} onClose={picked} />;
  }
  if (step.kind === "cancel") {
    return (
      <ConfirmSheet
        key={JSON.stringify(step)} // changed terms are a new question: a second tap does not answer it
        act="visit.cancel"
        title={asks.cancel}
        body={<CancelCost terms={step.terms} changed={step.changed} credits={me.credits} />}
        yes={cancelButton(step.terms)}
        no={change.cancel.keep}
        onYes={() => cancel(step.terms)}
        onNo={close}
        onBack={props.start === "move" ? () => void show("move") : undefined}
      />
    );
  }

  const shown = ((): { title: string; body?: ReactNode; foot?: ReactNode } => {
    switch (step.kind) {
      case "loading":
        return { title: states.loading, body: <div className={styles.loading} aria-busy="true" /> };
      case "move":
        return {
          title: asks.move,
          body: (
            <MoveStep
              terms={step.terms}
              onPick={() => {
                setStep({ kind: "picking", terms: step.terms });
              }}
              onCancelInstead={() => void show("cancel")}
            />
          ),
        };
      case "unchangeable":
        return {
          title: change.notChangeable,
          foot: <WhatsAppButton href={whatsappWith(visit.message)}>{change.message}</WhatsAppButton>,
        };
      case "broken":
        return {
          title: asks[step.what],
          body: <Refusal said={change.failed} className={styles.boxFirst} />,
          foot: (
            <Button variant="primary" size="action" onClick={() => void show(step.what)}>
              {errors.retry}
            </Button>
          ),
        };
    }
  })();

  return (
    <Sheet
      title={shown.title}
      closeLabel={booking.close}
      says={JSON.stringify(step)} // a second tap on the way here is no answer to what it costs
      foot={shown.foot}
      onClose={close}
    >
      {shown.body !== undefined && <div className={styles.sheet}>{shown.body}</div>}
    </Sheet>
  );
}

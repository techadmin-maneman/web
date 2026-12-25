// Moving or cancelling a visit (docs/decisions/0046-moving-and-cancelling.md). The sheet asks
// the API what the change costs now, and shows it before the client confirms. Moving goes on to the booking
// sheet's date and window, then pays whatever the move costs. Cancelling is confirmed on the terms shown; if the
// 24 hours ran out meanwhile, the new terms are shown instead.

import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { refundDestination } from "../payments/index.ts";
import { fullDate, indiaDate, weekdayName } from "@maneman/web-kit/dates";
import { rupees } from "@maneman/web-kit/money";
import { Button, ButtonLink } from "@maneman/ui/Button";
import { Sheet, SheetClose, SheetPanel } from "@maneman/ui/Sheet";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { CLIENT_ICONS, ICONS } from "@maneman/brand/icons";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type BookableType, type CancelTerms, type Me, type MoveTerms } from "../api.ts";
import { booking, change, states } from "../content.ts";
import { focusIfLost } from "@maneman/ui/arrival";
import { plainDay } from "@maneman/web-kit/plain-date";
import { usage } from "../lib/usage.ts";
import { whatsappWith } from "../lib/whatsapp.ts";
import { useSession } from "../session.ts";
import { BookingSheet } from "./lazy-sheet.tsx";
import { moveButton } from "./late-change.ts";
import { moveLine } from "./steps/shared.tsx";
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
  | { readonly kind: "cancelled"; readonly terms: CancelTerms }
  | { readonly kind: "unchangeable" }
  | { readonly kind: "broken" };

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

/** What the cancel did: the terms' line, or, while its refund is still being sent, that it is on its way. */
function cancelledLine(terms: CancelTerms, credits: Me["credits"]): string {
  if (terms.refund_pending) return change.cancel.refundPending(rupees(terms.refund));
  return cancelLine(terms, credits);
}

/** What a change sheet did to the visit, once it closes; null when nothing changed. */
export type VisitChange = "moved" | "cancelled" | null;

/** Picking the new time is the booking sheet's, in its own dialog. */
function PickAnother(props: { type: ChangingVisit["type"]; terms: MoveTerms; onClose: (change: VisitChange) => void }) {
  return (
    <BookingSheet
      type={props.type}
      moving={props.terms}
      onClose={(moved) => {
        props.onClose(moved ? "moved" : null);
      }}
    />
  );
}

/** The visit and its day, what moving costs, and the ways on as rows: another time, or cancelling it. */
function MoveStep(props: { title: string; terms: MoveTerms; onPick: () => void; onCancelInstead: () => void }) {
  return (
    <>
      <h2 className={styles.changeTitle} id="change-title">
        {props.title}
      </h2>
      <p className={termsClass(props.terms.cost !== "free")}>{moveLine(props.terms)}</p>
      <ListRows className={styles.changeRows}>
        <ListRow icon={CLIENT_ICONS.calendar} title={moveButton(props.terms)} onClick={props.onPick} chevron />
        <ListRow icon={ICONS.cross} title={change.move.cancelInstead} onClick={props.onCancelInstead} chevron />
      </ListRows>
    </>
  );
}

/** What cancelling costs, said before anything is cancelled, and the way to keep the visit instead. */
function CancelStep(props: {
  name: string;
  terms: CancelTerms;
  changed: boolean;
  credits: Me["credits"];
  problem: string | null;
  busy: boolean;
  onCancel: () => void;
  onKeep: () => void;
}) {
  const { terms } = props;
  return (
    <>
      <h2 className={styles.changeTitle} id="change-title">
        {change.cancel.title(props.name)}
      </h2>
      {props.changed && (
        <p className={typeLook("secondary", styles.problem)} role="alert">
          {change.termsChanged}
        </p>
      )}
      <p className={termsClass(terms.kept > 0 || terms.credit === "lost")}>{cancelLine(terms, props.credits)}</p>
      {props.problem !== null && (
        <p className={typeLook("secondary", styles.problem)} role="alert">
          {props.problem}
        </p>
      )}
      <div className={styles.pair}>
        <Button
          variant="primary"
          size="control"
          className={styles.primary}
          disabled={props.busy}
          busy={props.busy}
          onClick={props.onCancel}
        >
          {cancelButton(terms)}
        </Button>
        <Button variant="secondary" size="control" className={styles.secondary} onClick={props.onKeep}>
          {change.cancel.keep}
        </Button>
      </div>
    </>
  );
}

/** A refusal of the terms as a step: a visit that can no longer be moved or priced here goes to ops, not a retry. */
const stepOfRefusal = (code: string): Step => ({
  kind: code === "not_changeable" || code === "not_bookable" ? "unchangeable" : "broken",
});

/** Cancels the visit, as the terms shown gave notice; one cancelled is counted. */
async function cancelVisit(id: string, notice: CancelTerms["notice"]) {
  const answer = await api.cancel(id, notice);
  if (answer.ok) usage({ name: "visit_cancelled" });
  return answer;
}

export function ChangeSheet(props: {
  visit: ChangingVisit;
  start: "move" | "cancel";
  onClose: (change: VisitChange) => void;
}) {
  const { visit, onClose } = props;
  const { me } = useSession();
  const dialog = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState<Step>({ kind: "loading" });
  const [busy, once] = useOneAtATime();
  const [problem, setProblem] = useState<string | null>(null);
  const changed = useRef<VisitChange>(null);
  const name = change.visit(weekdayName(visit.date));

  const show = useCallback(
    async (what: "move" | "cancel") => {
      setStep({ kind: "loading" });
      setProblem(null);
      const failed = stepOfRefusal;
      if (what === "move") {
        const answer = await api.moveTerms(visit.id);
        setStep(answer.ok ? { kind: "move", terms: answer.body } : failed(answer.code));
      } else {
        const answer = await api.cancelTerms(visit.id);
        setStep(answer.ok ? { kind: "cancel", terms: answer.body, changed: false } : failed(answer.code));
      }
    },
    [visit.id],
  );

  useEffect(() => {
    void show(props.start);
  }, [show, props.start]);

  // Each step's heading takes the focus the last step's button took with it: the move sheet to the cancel sheet, and to what came of it.
  useEffect(() => {
    focusIfLost(dialog.current?.querySelector<HTMLElement>("#change-title") ?? null);
  }, [step.kind]);

  const close = () => dialog.current?.close();

  const cancel = (terms: CancelTerms) =>
    once(async () => {
      setProblem(null);
      const answer = await cancelVisit(visit.id, terms.notice);
      if (answer.ok) {
        changed.current = "cancelled";
        setStep({ kind: "cancelled", terms: answer.body });
      } else if (answer.code === "terms_changed") {
        const fresh = await api.cancelTerms(visit.id);
        if (fresh.ok) setStep({ kind: "cancel", terms: fresh.body, changed: true });
        else setStep({ kind: "broken" });
      } else if (answer.code === "not_changeable") setStep({ kind: "unchangeable" });
      else setProblem(change.failed);
    });

  if (step.kind === "picking") return <PickAnother type={visit.type} terms={step.terms} onClose={onClose} />;

  return (
    <Sheet
      ref={dialog}
      className={styles.dialog}
      labelledBy="change-title"
      onClose={() => {
        onClose(changed.current);
      }}
    >
      <SheetClose onClose={close}>{booking.close}</SheetClose>
      <SheetPanel className={styles.sheet}>
        {step.kind === "loading" && (
          <>
            <VisuallyHidden as="h2" id="change-title">
              {states.loading}
            </VisuallyHidden>
            <div className={styles.loading} aria-busy="true" />
          </>
        )}
        {step.kind === "move" && (
          <MoveStep
            title={change.move.title(visit.name, plainDay(visit.date))}
            terms={step.terms}
            onPick={() => {
              setStep({ kind: "picking", terms: step.terms });
            }}
            onCancelInstead={() => void show("cancel")}
          />
        )}
        {step.kind === "cancel" && (
          <CancelStep
            name={name}
            terms={step.terms}
            changed={step.changed}
            credits={me.credits}
            problem={problem}
            busy={busy}
            onCancel={() => void cancel(step.terms)}
            onKeep={close}
          />
        )}
        {step.kind === "cancelled" && (
          <div role="status">
            <h2 className={styles.outcome} id="change-title">
              {change.cancel.doneLine(name)}
            </h2>
            <p className={typeLook("body", styles.outcomeLine)}>{cancelledLine(step.terms, me.credits)}</p>
            <Button variant="secondary" size="control" className={styles.secondary} onClick={close}>
              {change.cancel.close}
            </Button>
          </div>
        )}
        {step.kind === "unchangeable" && (
          <div role="alert">
            <h2 className={styles.outcome} id="change-title">
              {change.notChangeable}
            </h2>
            <ButtonLink
              variant="secondary"
              size="control"
              className={styles.secondary}
              href={whatsappWith(visit.message)}
              rel="noopener"
            >
              {change.message}
            </ButtonLink>
          </div>
        )}
        {step.kind === "broken" && (
          <div role="alert">
            <h2 className={styles.outcome} id="change-title">
              {change.failed}
            </h2>
            <Button variant="secondary" size="control" className={styles.secondary} onClick={close}>
              {booking.close}
            </Button>
          </div>
        )}
      </SheetPanel>
    </Sheet>
  );
}

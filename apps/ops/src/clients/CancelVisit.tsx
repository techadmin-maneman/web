// Cancelling a client's visit from the console, from their Visits tab or the dispatch board's drawer. The panel shows
// what the cancel gives back before anything changes: free to the client, unless ops tick the client's own late terms.
// It goes only with a reason, which is kept with the cancel (src/routes/ops/visit-changes.ts). No board draws it.

import { WAITING_FOR } from "../content/common.ts";
import { describedBy, Missing } from "@maneman/ui/Missing";
import { SubmitButton } from "@maneman/ui/SubmitButton";
import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { REASON_MAX_CHARS } from "@rules/policy/decision-reasons.ts";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { errorText } from "@maneman/web-kit/refusal";
import { Button } from "@maneman/ui/Button";
import { Drawer } from "@maneman/ui/Drawer";
import { Checkbox, Field, TextArea } from "@maneman/ui/Field";
import { FormActions } from "@maneman/ui/FormActions";
import { focusIfLost } from "@maneman/ui/arrival";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { rupees } from "@maneman/web-kit/money";
import { useCallback, useEffect, useState } from "react";
import { type CancelOutcome, type CancelTerms } from "../api.ts";
import { clients, CLOSE } from "../content.ts";
import styles from "./visit-dialog.module.css";
import { Refusal } from "@maneman/ui/Refusal";
import { clientsApi } from "./clients-api.ts";

const copy = clients.visits.cancel;

/** The panel's heading, where the focus lands when what had it goes. */
const TITLE_ID = "cancel-visit-title";

type Terms =
  | { readonly state: "loading" }
  | { readonly state: "failed"; readonly code: string }
  | { readonly state: "loaded"; readonly value: CancelTerms };

/** How the visit was paid for. */
function paidLine(terms: CancelTerms): string {
  if (terms.paid > 0) return copy.paid.money(rupees(terms.paid), destinationOf(terms));
  if (terms.free.credit !== null) return copy.paid.credit;
  return copy.paid.nothing;
}

const destinationOf = (terms: CancelTerms): string =>
  copy.destinations[terms.destination ?? ""] ?? copy.otherDestination;

/** What one choice of terms gives back, in a sentence or two. */
function givesOf(outcome: CancelOutcome, terms: CancelTerms): string {
  const parts: string[] = [];
  if (outcome.kept > 0) parts.push(copy.gives.kept(rupees(outcome.kept)));
  if (outcome.refund > 0) parts.push(copy.gives.refund(rupees(outcome.refund), destinationOf(terms)));
  if (outcome.credit !== null) parts.push(copy.gives[outcome.credit]);
  return parts.length === 0 ? copy.gives.nothing : parts.join(" ");
}

/** Whether the client's own terms would give back less than a cancel free to them. */
function lateTermsDiffer(terms: CancelTerms): boolean {
  const { free, client_terms: client } = terms;
  return free.refund !== client.refund || free.kept !== client.kept || free.credit !== client.credit;
}

function CancelForm({
  terms,
  reason,
  onReason,
  onCancelled,
  onTermsChanged,
}: {
  terms: CancelTerms;
  reason: string;
  onReason: (reason: string) => void;
  onCancelled: (gives: string) => void;
  onTermsChanged: () => void;
}) {
  const [onClientTerms, setOnClientTerms] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const offerLateTerms = lateTermsDiffer(terms);
  const chosen = onClientTerms ? terms.client_terms : terms.free;
  const gives = givesOf(chosen, terms);

  const cancel = () =>
    once(async () => {
      setFailed(null);
      const answer = await clientsApi.cancelVisit(terms.visit_id, terms.notice, onClientTerms, reason.trim());
      if (answer.ok) onCancelled(gives);
      else if (answer.code === "terms_changed") onTermsChanged();
      else setFailed(errorText(copy.errors, { code: answer.code }));
    });

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void cancel();
      }}
    >
      <p className={styles.done}>{paidLine(terms)}</p>
      <p className={styles.done}>{copy.terms(onClientTerms ? copy.clientTerms : copy.free, gives)}</p>
      {offerLateTerms && (
        <div className={styles.field}>
          <Checkbox
            label={copy.lateTerms}
            checked={onClientTerms}
            disabled={busy}
            onChange={(event) => {
              setOnClientTerms(event.currentTarget.checked);
            }}
          />
        </div>
      )}
      <Field className={styles.field} label={copy.reason}>
        {(control) => (
          <TextArea
            {...control}
            className={styles.reason}
            maxLength={REASON_MAX_CHARS}
            value={reason}
            disabled={busy}
            onChange={(event) => {
              onReason(event.target.value);
            }}
          />
        )}
      </Field>
      <FormActions>
        <SubmitButton
          variant="danger"
          icon={ACTION_ICONS.calendarX}
          busy={busy}
          disabled={reason.trim() === ""}
          aria-describedby={describedBy("cancel-visit-waits", reason.trim() === "")}
        >
          {busy ? copy.cancelling : copy.confirm}
        </SubmitButton>
      </FormActions>
      <Missing id="cancel-visit-waits" what={reason.trim() === "" ? WAITING_FOR.reason : null} />
      {failed !== null && <Refusal className={styles.error} said={failed} />}
    </form>
  );
}

/** Why the terms could not be read, and whether reading them again could help. */
function unreadableOf(code: string): { readonly said: string; readonly final: boolean } {
  if (code === "not_changeable" || code === "not_permitted") {
    return { said: copy.errors[code], final: true };
  }
  if (code === "offline") return { said: copy.errors.offline, final: false };
  return { said: copy.unreadable, final: false };
}

/** The terms, read when the panel opens and again when the client's notice ran out while it was open. */
function useTerms(visitId: string): readonly [Terms, () => void] {
  const [terms, setTerms] = useState<Terms>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    void clientsApi.cancelTerms(visitId).then((answer) => {
      if (!current) return;
      setTerms(answer.ok ? { state: "loaded", value: answer.body } : { state: "failed", code: answer.code });
    });
    return () => {
      current = false;
    };
  }, [visitId, attempt]);

  const readAgain = useCallback(() => {
    setTerms({ state: "loading" });
    setAttempt((count) => count + 1);
  }, []);
  return [terms, readAgain] as const;
}

function Body({ visitId, onCancelled }: { visitId: string; onCancelled: (gives: string) => void }) {
  const [terms, readAgain] = useTerms(visitId);
  const [changed, setChanged] = useState(false);
  // Kept here, as the form goes while changed terms are read again.
  const [reason, setReason] = useState("");
  // The button pressed goes as the terms are read again, so the focus lands on the panel's heading, not on nothing.
  useEffect(() => {
    if (changed && terms.state !== "loading") focusIfLost(document.getElementById(TITLE_ID));
  }, [changed, terms.state]);

  if (terms.state === "loading") return <p className={styles.note}>{copy.loading}</p>;
  if (terms.state === "failed") {
    const unreadable = unreadableOf(terms.code);
    return (
      <div>
        <Refusal className={styles.error} said={unreadable.said} />
        {!unreadable.final && (
          <FormActions>
            <Button icon={ACTION_ICONS.refreshCw} variant="outline" size="small" onClick={readAgain}>
              {copy.retry}
            </Button>
          </FormActions>
        )}
      </div>
    );
  }
  return (
    <>
      {changed && <Refusal className={styles.error} said={copy.termsChanged} />}
      <CancelForm
        terms={terms.value}
        reason={reason}
        onReason={setReason}
        onCancelled={onCancelled}
        onTermsChanged={() => {
          setChanged(true);
          readAgain();
        }}
      />
    </>
  );
}

/** The panel ops cancel one client's visit in. Closing it says whether the visit was cancelled. */
export function CancelVisit({
  visitId,
  name,
  onClose,
}: {
  visitId: string;
  name: string;
  onClose: (cancelled: boolean) => void;
}) {
  const [cancelled, setCancelled] = useState<string | null>(null);
  const close = () => {
    onClose(cancelled !== null);
  };
  return (
    <Drawer titleId={TITLE_ID} title={copy.title(name)} close={CLOSE} onDismiss={close}>
      {cancelled === null ? (
        <Body visitId={visitId} onCancelled={setCancelled} />
      ) : (
        <InlineMessage tone="saved">{copy.done(cancelled)}</InlineMessage>
      )}
    </Drawer>
  );
}

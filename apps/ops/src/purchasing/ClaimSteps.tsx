// One claim's next steps (docs/decisions/0169-supplier-claims.md): a drafted claim marked sent, with a note, or
// withdrawn with why; a sent claim settled by the supplier's answer, a credit of so much, a replacement or a refusal.

import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { Field, Fieldset, TextInput } from "@maneman/ui/Field";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { usePressed } from "@maneman/ui/usePressed";
import { Held } from "@maneman/ui/hold-open";
import { Refusal } from "@maneman/ui/Refusal";
import { DISMISS } from "@maneman/ui/words";
import { errorText, type Failure } from "@maneman/web-kit/refusal";
import { useContext, useState } from "react";
import { purchasing as copy } from "../content/purchasing.ts";
import form from "@maneman/ui/forms.module.css";
import { classes } from "@maneman/ui/classes";
import { useAccess } from "../lib/access.ts";
import { whyRefused, useAsk } from "../lib/ask.ts";
import { AskWhy } from "../lib/AskWhy.tsx";
import { StockPhoto } from "./StockPhoto.tsx";
import type { Claim } from "./types.ts";
import { inCurrency, paiseFromRupees, rupeesTyped } from "@maneman/web-kit/money";
import { SUPPLIER_BOUNDS } from "@rules/policy/suppliers.ts";
import { ActionBar } from "@maneman/ui/ActionBar";
import { purchasingApi } from "./purchasing-api.ts";

export type ClaimAnswer = Awaited<ReturnType<typeof purchasingApi.sendClaim>>;

/** The claim's whole value in its currency's main unit, as the credit box starts: "250.00" for 25,000 cents. */
const wholeValue = (claim: Claim) => rupeesTyped(claim.unit_price * claim.quantity);

type OnDone = (answer: ClaimAnswer, said: string) => void;

interface StepProps {
  readonly claim: Claim;
  /** A step taken: the claims as they now are, and what to say of it. */
  readonly onDone: OnDone;
  readonly onClose: () => void;
}

/** Sends one step at a time, and what it was refused for. */
function useStep(onDone: OnDone) {
  const [busy, once] = useOneAtATime();
  const [failure, setFailure] = useState<Failure | null>(null);
  const send = (step: () => Promise<ClaimAnswer>, said: string) =>
    once(async () => {
      setFailure(null);
      const answer = await step();
      if (answer.ok) onDone(answer, said);
      else setFailure({ code: answer.code, fields: answer.fields });
    });
  const refusal = failure !== null && <Refusal className={form.error} said={errorText(copy.errors, failure)} />;
  return { busy, send, refusal };
}

/** Withdrawing a drafted claim, asked first with why. */
function Withdraw({ claim, onDone, held }: Pick<StepProps, "claim" | "onDone"> & { readonly held: boolean }) {
  const { asking, ask, close } = useAsk();
  return (
    <>
      <Button words variant="secondary" disabled={held} onClick={ask}>
        {copy.claims.withdraw}
      </Button>
      {asking && (
        <AskWhy
          act="claim.withdraw"
          yes={copy.claims.confirmWithdraw}
          label={copy.claims.why}
          no={DISMISS.keep}
          tone="danger"
          onYes={(why) =>
            whyRefused(copy.errors, purchasingApi.withdrawClaim(claim.id, why), (answer) => {
              onDone(answer, copy.claims.withdrawnSaid);
            })
          }
          onNo={close}
        />
      )}
    </>
  );
}

function Drafted({ claim, onDone, onClose }: StepProps) {
  const access = useAccess();
  const [note, setNote] = useState("");
  const [photoId, setPhotoId] = useState<string | null>(null);
  const sending = useAsk();
  // The photograph's own upload holds it too, or the claim would be sent without it.
  const held = useContext(Held);
  const said = note.trim();
  return (
    <>
      <Fieldset className={form.fields} legend={copy.claims.number(claim.number)} legendLook="hidden">
        <Field label={copy.claims.note} className={classes(form.field, form.wide)}>
          {(control) => (
            <TextInput
              {...control}
              maxLength={200}
              value={note}
              onChange={(event) => {
                setNote(event.target.value);
              }}
            />
          )}
        </Field>
        <StockPhoto label={copy.photo.claim} photoId={photoId} onPhoto={setPhotoId} />
      </Fieldset>
      <ActionBar
        cancel={<CancelButton onClick={onClose} />}
        danger={
          access.mayCall("POST /api/supplier-claims/{id}/withdraw") && (
            <Withdraw claim={claim} onDone={onDone} held={held} />
          )
        }
      >
        {access.mayCall("POST /api/supplier-claims/{id}/send") && (
          <Button variant="primary" settling={held} onClick={sending.ask}>
            {copy.claims.send}
          </Button>
        )}
      </ActionBar>
      {sending.asking && (
        <ConfirmSheet
          act="claim.send"
          title={copy.claims.askSend}
          yes={copy.claims.send}
          onYes={() => {
            const sent = { note: said === "" ? null : said, photo_id: photoId };
            return whyRefused(copy.errors, purchasingApi.sendClaim(claim.id, sent), (answer) => {
              onDone(answer, copy.claims.sentSaid);
            });
          }}
          onNo={sending.close}
        />
      )}
    </>
  );
}

type Outcome = "credit" | "replacement" | "rejected";

/** Settles a sent claim by the supplier's answer. */
function useSettling(claim: Claim, onDone: OnDone) {
  const step = useStep(onDone);
  const settle = (outcome: Outcome, amount: number, said: string) => {
    const body = { outcome, credit_amount: outcome === "credit" ? amount : null, note: said === "" ? null : said };
    return step.send(() => purchasingApi.decideClaim(claim.id, body), copy.claims.settledSaid);
  };
  return { step, settle };
}

/** What the supplier credits; empty, it asks for itself, and out of range it says the most it takes. */
function Credit(props: {
  currency: string;
  value: string;
  fits: boolean;
  /** That it is empty, once Credited was pressed so. */
  missing: string | null;
  onValue: (value: string) => void;
}) {
  const { currency, value, fits } = props;
  const most = inCurrency(SUPPLIER_BOUNDS.claimCredit, currency);
  return (
    <Field
      label={copy.claims.credit(currency)}
      className={form.field}
      error={value.trim() === "" || fits ? props.missing : copy.claims.creditUpTo(most)}
    >
      {(control) => (
        <TextInput
          {...control}
          inputMode="decimal"
          value={value}
          onChange={(event) => {
            props.onValue(event.target.value);
          }}
        />
      )}
    </Field>
  );
}

function Sent({ claim, onDone, onClose }: StepProps) {
  const [credit, setCredit] = useState(wholeValue(claim));
  const [note, setNote] = useState("");
  const amount = paiseFromRupees(credit);
  const fits = amount >= 1 && amount <= SUPPLIER_BOUNDS.claimCredit;
  const { step, settle } = useSettling(claim, onDone);
  const pressed = usePressed(step.busy);
  const missing = useMissing({ credit: fits ? null : "" });
  const decide = (outcome: Outcome) => () => settle(outcome, amount, note.trim());
  const credited = pressed("credit", decide("credit"));
  return (
    <>
      <Fieldset
        className={form.fields}
        legend={copy.claims.number(claim.number)}
        legendLook="hidden"
        disabled={step.busy}
      >
        <Credit
          currency={claim.currency}
          value={credit}
          fits={fits}
          missing={missing.at("credit")}
          onValue={setCredit}
        />
        <Field label={copy.claims.note} className={classes(form.field, form.wide)}>
          {(control) => (
            <TextInput
              {...control}
              maxLength={200}
              value={note}
              onChange={(event) => {
                setNote(event.target.value);
              }}
            />
          )}
        </Field>
      </Fieldset>
      {step.refusal}
      <ActionBar
        cancel={<CancelButton onClick={onClose} />}
        second={
          <>
            <Button words variant="secondary" {...pressed("replacement", decide("replacement"))}>
              {copy.claims.replaced}
            </Button>
            <Button words variant="secondary" {...pressed("rejected", decide("rejected"))}>
              {copy.claims.rejected}
            </Button>
          </>
        }
      >
        <Button variant="primary" {...credited} onClick={missing.press(credited.onClick)}>
          {copy.claims.credited}
        </Button>
      </ActionBar>
    </>
  );
}

export function ClaimSteps(props: StepProps) {
  const access = useAccess();
  // Sending and withdrawing ask the same of whoever does them: with neither, there is nothing to fill in.
  if (props.claim.state === "drafted" && access.mayCall("POST /api/supplier-claims/{id}/withdraw")) {
    return <Drafted {...props} />;
  }
  if (props.claim.state === "sent" && access.mayCall("POST /api/supplier-claims/{id}/decide")) {
    return <Sent {...props} />;
  }
  return null;
}

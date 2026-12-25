// One claim's next steps (docs/decisions/0169-supplier-claims.md): a drafted claim marked sent, with a note, or
// withdrawn with why; a sent claim settled by the supplier's answer, a credit of so much, a replacement or a refusal.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Field, Fieldset, TextInput } from "@maneman/ui/Field";
import { useAskFocus } from "@maneman/ui/useAskFocus";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { Held } from "@maneman/ui/hold-open";
import { Refusal } from "@maneman/ui/Refusal";
import { errorText, type Failure } from "@maneman/web-kit/refusal";
import { useContext, useState, type RefObject } from "react";
import { purchasing as copy } from "../content/purchasing.ts";
import form from "@maneman/ui/forms.module.css";
import { classes } from "@maneman/ui/classes";
import { useAccess } from "../lib/access.ts";
import { StockPhoto } from "./StockPhoto.tsx";
import type { Claim } from "./types.ts";
import { inCurrency, paiseFromRupees } from "@maneman/web-kit/money";
import { SUPPLIER_BOUNDS } from "@rules/policy/suppliers.ts";
import { FormActions } from "@maneman/ui/FormActions";
import { purchasingApi } from "./purchasing-api.ts";

export type ClaimAnswer = Awaited<ReturnType<typeof purchasingApi.sendClaim>>;

/** The claim's whole value in its currency's main unit, as the credit box starts: "250.00" for 25,000 cents. */
const wholeValue = (claim: Claim) => ((claim.unit_price * claim.quantity) / 100).toFixed(2);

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
  /** Another step asked for: what the last was refused for is not its answer. */
  const clear = () => {
    setFailure(null);
  };
  return { busy, send, refusal, clear };
}

type Step = ReturnType<typeof useStep>;

/** Whether withdrawing is being asked for: the keyboard goes to the box it opens, and back to its button on Keep it. */
function useWithdrawing(step: Step) {
  const [withdrawing, setWithdrawing] = useState(false);
  const { opener, safe: box } = useAskFocus<HTMLInputElement>(withdrawing);
  const ask = (asked: boolean) => {
    step.clear();
    setWithdrawing(asked);
  };
  return { withdrawing, ask, box, opener };
}

/** Withdrawing a drafted claim: asked first, then sent with why. */
function Withdraw({
  claim,
  note,
  withdrawing,
  onWithdrawing,
  opener,
  step,
}: {
  claim: Claim;
  note: string;
  withdrawing: boolean;
  onWithdrawing: (withdrawing: boolean) => void;
  opener: RefObject<HTMLButtonElement | null>;
  step: Step;
}) {
  const held = useContext(Held);
  if (!withdrawing) {
    return (
      <Button
        ref={opener}
        icon={ACTION_ICONS.fileX}
        variant="secondary"
        size="small"
        disabled={held}
        onClick={() => {
          onWithdrawing(true);
        }}
      >
        {copy.claims.withdraw}
      </Button>
    );
  }
  return (
    <>
      <Button
        icon={ACTION_ICONS.fileX}
        variant="secondary"
        tone="danger"
        size="small"
        busy={step.busy}
        disabled={note === ""}
        onClick={() => void step.send(() => purchasingApi.withdrawClaim(claim.id, note), copy.claims.withdrawnSaid)}
      >
        {copy.claims.confirmWithdraw}
      </Button>
      <CancelButton
        keep
        onClick={() => {
          onWithdrawing(false);
        }}
      />
    </>
  );
}

function Drafted({ claim, onDone, onClose }: StepProps) {
  const access = useAccess();
  const [note, setNote] = useState("");
  const [why, setWhy] = useState("");
  const [photoId, setPhotoId] = useState<string | null>(null);
  const step = useStep(onDone);
  const { withdrawing, ask, box, opener } = useWithdrawing(step);
  // The photograph's own upload holds it too, or the claim would be sent without it.
  const held = useContext(Held);
  const said = note.trim();
  return (
    <>
      <Fieldset
        className={form.fields}
        legend={copy.claims.number(claim.number)}
        legendLook="hidden"
        disabled={step.busy}
      >
        <Field label={withdrawing ? copy.claims.why : copy.claims.note} className={classes(form.field, form.wide)}>
          {(control) => (
            <TextInput
              {...control}
              ref={box}
              maxLength={200}
              value={withdrawing ? why : note}
              onChange={(event) => {
                (withdrawing ? setWhy : setNote)(event.target.value);
              }}
            />
          )}
        </Field>
        {!withdrawing && <StockPhoto label={copy.photo.claim} photoId={photoId} onPhoto={setPhotoId} />}
      </Fieldset>
      <FormActions>
        {!withdrawing && access.mayCall("POST /api/supplier-claims/{id}/send") && (
          <Button
            icon={ACTION_ICONS.send}
            variant="primary"
            size="small"
            busy={step.busy}
            disabled={held && !step.busy}
            onClick={() =>
              void step.send(
                () => purchasingApi.sendClaim(claim.id, { note: said === "" ? null : said, photo_id: photoId }),
                copy.claims.sentSaid,
              )
            }
          >
            {copy.claims.send}
          </Button>
        )}
        {access.mayCall("POST /api/supplier-claims/{id}/withdraw") && (
          <Withdraw
            claim={claim}
            note={why.trim()}
            withdrawing={withdrawing}
            onWithdrawing={ask}
            opener={opener}
            step={step}
          />
        )}
        {!withdrawing && <CancelButton onClick={onClose} />}
      </FormActions>
      {step.refusal}
    </>
  );
}

type Outcome = "credit" | "replacement" | "rejected";

/** Settles a sent claim by the supplier's answer; `going` is the one being sent, whose button shows it. */
function useSettling(claim: Claim, onDone: OnDone) {
  const step = useStep(onDone);
  const [going, setGoing] = useState<Outcome | null>(null);
  const settle = (outcome: Outcome, amount: number, said: string) => {
    setGoing(outcome);
    const body = { outcome, credit_amount: outcome === "credit" ? amount : null, note: said === "" ? null : said };
    return step.send(() => purchasingApi.decideClaim(claim.id, body), copy.claims.settledSaid);
  };
  return { step, going, settle };
}

/** What the supplier credits; empty, it asks for itself, and out of range it says the most it takes. */
function Credit(props: { currency: string; value: string; fits: boolean; onValue: (value: string) => void }) {
  const { currency, value, fits } = props;
  const most = inCurrency(SUPPLIER_BOUNDS.claimCredit, currency);
  return (
    <Field
      label={copy.claims.credit(currency)}
      className={form.field}
      error={value.trim() === "" || fits ? undefined : copy.claims.creditUpTo(most)}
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
  const { step, going, settle } = useSettling(claim, onDone);
  const decide = (outcome: Outcome) => settle(outcome, amount, note.trim());
  return (
    <>
      <Fieldset
        className={form.fields}
        legend={copy.claims.number(claim.number)}
        legendLook="hidden"
        disabled={step.busy}
      >
        <Credit currency={claim.currency} value={credit} fits={fits} onValue={setCredit} />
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
      <FormActions>
        <Button
          icon={ACTION_ICONS.handCoins}
          variant="primary"
          size="small"
          busy={step.busy && going === "credit"}
          disabled={!fits || (step.busy && going !== "credit")}
          onClick={() => void decide("credit")}
        >
          {copy.claims.credited}
        </Button>
        <Button
          icon={ACTION_ICONS.packageCheck}
          variant="secondary"
          size="small"
          busy={step.busy && going === "replacement"}
          disabled={step.busy && going !== "replacement"}
          onClick={() => void decide("replacement")}
        >
          {copy.claims.replaced}
        </Button>
        <Button
          icon={ACTION_ICONS.circleX}
          variant="secondary"
          size="small"
          busy={step.busy && going === "rejected"}
          disabled={step.busy && going !== "rejected"}
          onClick={() => void decide("rejected")}
        >
          {copy.claims.rejected}
        </Button>
        <CancelButton onClick={onClose} />
      </FormActions>
      {step.refusal}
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

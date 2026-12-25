// A payment refunded by ops, with why: one the client made twice, as when they paid again for a fit owed to them, or
// part of it given back (src/routes/ops/payment-refunds.ts). The amount starts at what is left of it; the refund's row
// shows once Razorpay processes it.
// Offered beside each payment on a client's Payments tab and on the Ledger, which Finance reach without a client's page.

import { SubmitButton } from "@maneman/ui/SubmitButton";
import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { RowButton } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { FormActions } from "@maneman/ui/FormActions";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { Refusal } from "@maneman/ui/Refusal";
import { Field, NumberInput, TextInput } from "@maneman/ui/Field";
import { dataChanged } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { rupees } from "@maneman/web-kit/money";
import { errorText } from "@maneman/web-kit/refusal";
import { useEffect, useRef, useState } from "react";
import { focusIfLost } from "@maneman/ui/arrival";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import form from "@maneman/ui/forms.module.css";
import { clients } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import styles from "./clients.module.css";
import { clientsApi } from "./clients-api.ts";

const copy = clients.payments;

/** A payment as both lists carry it: what was paid, whether it is captured yet, and what has gone back. */
export interface Refundable {
  readonly id: string;
  readonly amount: number;
  readonly status: string;
  /** Where its refunds stand, a refund on its way among them: sent back with one asked, and refused if they moved on. */
  readonly refunds: {
    readonly given_back: number;
    readonly sent: number;
    readonly failed: number;
    readonly asked: number;
  };
}

/** Captured and not yet given back in full: the only payments a refund can be asked of. */
const refundable = (payment: Refundable) => payment.status !== "authorized" && payment.status !== "failed";

/** A refund asked of Razorpay, and where the payment's refunds stood as its drawer opened. */
interface Asked {
  readonly amount: number;
  readonly seen: Refundable["refunds"];
}

/** Whether the list has been read since, and counts the refund asked. */
const counted = ({ refunds }: Refundable, { seen }: Asked) =>
  refunds.given_back !== seen.given_back ||
  refunds.sent !== seen.sent ||
  refunds.failed !== seen.failed ||
  refunds.asked !== seen.asked;

/**
 * inFull: an advance, which goes back only whole, so its drawer has no amount box. listed: the payment's own row says
 * a refund is on its way, so the line here goes once the list shows it. titleId: the panel's heading.
 */
export function RefundPayment(props: { entry: Refundable; titleId: string; inFull?: boolean; listed?: boolean }) {
  const { entry, titleId, inFull = false, listed = false } = props;
  const mayRefund = useAccess().mayCall("POST /api/payments/{id}/refund");
  const [open, setOpen] = useState(false);
  const [asked, setAsked] = useState<Asked | null>(null);
  const pressed = useRef(false);
  // The refund, or the reread, takes Refund with it: the focus lands on the panel's heading rather than on nothing.
  useEffect(() => {
    if (pressed.current && !open) focusIfLost(document.getElementById(titleId), { preventScroll: true });
  }, [open, entry, titleId]);
  if (asked !== null && !(listed && counted(entry, asked))) {
    return (
      <span role="status" className={typeLook("secondary", styles.closedLine)}>
        {copy.refundAsked(rupees(asked.amount))}
      </span>
    );
  }
  if (!refundable(entry) || !mayRefund) return null;
  const left = entry.amount - entry.refunds.given_back;
  if (left <= 0) return null;
  const label = inFull ? copy.refundAdvanceLabel(rupees(left)) : copy.refundLabel(rupees(left));
  const close = () => {
    setOpen(false);
  };
  return (
    <>
      <RowButton
        icon={ACTION_ICONS.banknoteArrowDown}
        aria-label={label}
        onClick={() => {
          pressed.current = true;
          setOpen(true);
        }}
      >
        {copy.refundOpen}
      </RowButton>
      {open && (
        <FormDrawer title={label} onClose={close}>
          <RefundForm
            entry={entry}
            left={left}
            inFull={inFull}
            onAsked={(sent) => {
              setAsked(sent);
              close();
            }}
            onCancel={close}
          />
        </FormDrawer>
      )}
    </>
  );
}

/** Rupees as the amount box shows them: whole where they are, else to the paisa. */
const rupeeText = (paise: number): string => (paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2));

/** The paise typed in rupees; null for nothing, or what is not a number. */
const paiseOf = (text: string): number | null => {
  const rupeesTyped = Number(text);
  return text.trim() === "" || !Number.isFinite(rupeesTyped) ? null : Math.round(rupeesTyped * 100);
};

/** What is wrong with an amount that cannot go back: more than is left, or nothing at all. */
const amountProblem = (amount: number | null, left: number): string =>
  amount !== null && amount > left ? copy.refundAmountOver(rupees(left)) : copy.refundAmountNone;

/** Why the payment goes back, and how much of it, in a drawer beside the list, and the refund asked of Razorpay. */
function RefundForm(props: {
  entry: Refundable;
  left: number;
  inFull: boolean;
  onAsked: (sent: Asked) => void;
  onCancel: () => void;
}) {
  const { entry, left } = props;
  const [reason, setReason] = useState("");
  const [amountText, setAmountText] = useState(rupeeText(left));
  const [failed, setFailed] = useState<string | null>(null);
  // Made once, when the drawer opens: a refund pressed again after a lost answer shares it, so it goes back once. What
  // had gone back is kept with it, so a refund sent by someone else since refuses this one.
  const [drawer] = useState(() => ({ key: crypto.randomUUID(), seen: entry.refunds }));
  const [busy, once] = useOneAtATime();
  const amount = paiseOf(amountText);
  const amountFits = amount !== null && amount > 0 && amount <= left;
  // An empty box asks for itself; a value that cannot go back says why.
  const amountWrong = amountText.trim() === "" || amountFits ? null : amountProblem(amount, left);
  const refund = () =>
    once(async () => {
      setFailed(null);
      // All that is left goes back with no amount named, as it always has; a part names its own.
      const part = amount !== null && amount < left ? { amount } : {};
      const answer = await clientsApi.refundPayment(entry.id, { reason: reason.trim(), ...part, ...drawer });
      if (answer.ok) props.onAsked({ amount: answer.body.amount, seen: drawer.seen });
      else {
        setFailed(errorText(copy.refundErrors, answer));
        // Asked for all the same: read again once this drawer closes, so the next one opens on where the refunds stand.
        dataChanged();
      }
    });
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void refund();
      }}
    >
      <div className={form.fields}>
        <Field label={copy.refundReason} className={form.wide}>
          {(control) => (
            <TextInput
              {...control}
              width="area"
              maxLength={200}
              value={reason}
              disabled={busy}
              onChange={(event) => {
                setReason(event.target.value);
              }}
            />
          )}
        </Field>
        <RefundAmount
          inFull={props.inFull}
          text={amountText}
          wrong={amountWrong}
          busy={busy}
          onChange={setAmountText}
        />
      </div>
      <FormActions>
        <SubmitButton
          icon={ACTION_ICONS.banknoteArrowDown}
          variant="destructive"
          busy={busy}
          disabled={reason.trim() === "" || !amountFits}
        >
          {copy.refundConfirm(rupees(amountFits ? amount : left))}
        </SubmitButton>
        <CancelButton disabled={busy} onClick={props.onCancel} />
      </FormActions>
      {failed !== null && <Refusal className={form.error} said={failed} />}
    </form>
  );
}

/** How much goes back: a box starting at all that is left, or, for an advance, the line saying it goes back whole. */
function RefundAmount(props: {
  inFull: boolean;
  text: string;
  wrong: string | null;
  busy: boolean;
  onChange: (text: string) => void;
}) {
  return props.inFull ? (
    // Said in the amount's place, so the drawer keeps its shape; nothing is typed, so all that is left goes back.
    <div className={form.field}>
      <p className={typeLook("secondary", classes(strong, form.fieldLabel))}>{copy.refundInFullLabel}</p>
      <p>{copy.refundInFull}</p>
    </div>
  ) : (
    <Field label={copy.refundAmount} className={form.field} error={props.wrong}>
      {(control) => (
        <NumberInput
          {...control}
          width="amount"
          min={1}
          step="any"
          inputMode="decimal"
          value={props.text}
          disabled={props.busy}
          onChange={(event) => {
            props.onChange(event.target.value);
          }}
        />
      )}
    </Field>
  );
}

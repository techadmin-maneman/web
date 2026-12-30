// A custom order's payment made outside Razorpay, recorded on the unpaid order
// (docs/decisions/0427-free-and-hand-recorded-custom-orders.md), and the parts its refund by hand shares
// (./CustomOrderHandRefund.tsx): each is reviewed before it is sent, as a stock movement is.

import { VERBS } from "@maneman/brand/action-icons";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Button, RowButton } from "@maneman/ui/Button";
import { CheckPanel } from "@maneman/ui/CheckPanel";
import { DatePicker } from "@maneman/ui/DatePicker";
import { Field, NumberInput, Select, TextInput } from "@maneman/ui/Field";
import { ActionBar } from "@maneman/ui/ActionBar";
import { Drawer } from "@maneman/ui/Drawer";
import { Refused } from "@maneman/ui/Refusal";
import form from "@maneman/ui/forms.module.css";
import { apiNow } from "@maneman/web-kit/clock";
import { indiaDate, todayInIndia } from "@maneman/web-kit/dates";
import { inCurrency, paiseFromRupees, rupees, rupeesTyped } from "@maneman/web-kit/money";
import { boxError, type Failure } from "@maneman/web-kit/refusal";
import { plainDay } from "@maneman/web-kit/plain-date";
import { useMissing } from "@maneman/ui/useMissing";
import { useState } from "react";
import { customOrders as copy } from "../content/custom-orders.ts";
import type { CustomOrders } from "./RaiseCustomOrder.tsx";
import { clientsApi } from "./clients-api.ts";

export type Order = CustomOrders["orders"][number];
/** What a step answered: the client's whole list, or the refusal. */
export type Answer =
  | { readonly ok: true; readonly body: CustomOrders }
  | { readonly ok: false; readonly code: string; readonly fields: readonly string[] };

export const REFUND_REASONS = ["not_ordered", "late", "failed_check"] as const;
const WAYS = ["upi", "bank_transfer", "cash"] as const;
type Way = (typeof WAYS)[number];

/** Whether the order was paid outside Razorpay, so its refund is paid back from the bank and recorded. */
export const paidByHand = (order: Order): boolean => WAYS.some((way) => way === order.paid_by);

/** Editing the boxes, reviewing what sending them does, or sending them. */
export type Step = "editing" | "checking" | "saving";

/** A reference used already is said on its box; any other refusal by the box it names, else above its buttons. */
export function refusedAt(errors: Readonly<Record<string, string>>, failure: Failure | null) {
  return (box: string) =>
    box === "reference" && failure?.code === "reference_used"
      ? copy.errors.reference_used
      : boxError(errors, failure, box);
}

/** The boxes reviewed, or Review and Cancel beneath them. */
export function ReviewOrSend(props: {
  act: "custom-order.record-payment" | "custom-order.record-refund";
  step: Step;
  /** The press of Review, once nothing is missing. */
  press: ReturnType<typeof useMissing>["press"];
  check: { lines: readonly string[]; warnings?: readonly string[] };
  setStep: (step: Step) => void;
  send: () => Promise<void>;
  onCancel: () => void;
}) {
  if (props.step === "editing") {
    return (
      <ActionBar cancel={<CancelButton onClick={props.onCancel} />}>
        <Button
          variant="primary"
          onClick={props.press(() => {
            props.setStep("checking");
          })}
        >
          {copy.pay.review}
        </Button>
      </ActionBar>
    );
  }
  return (
    <CheckPanel
      act={props.act}
      lines={props.check.lines}
      warnings={props.check.warnings}
      busy={props.step === "saving"}
      onSend={() => void props.send()}
      onBack={() => {
        props.setStep("editing");
      }}
    />
  );
}

export function Entry(props: {
  label: string;
  box: string;
  hint?: string;
  value: string;
  error: string | null;
  onChange: (text: string) => void;
}) {
  return (
    <Field label={props.label} hint={props.hint} className={form.field} box={props.box} error={props.error}>
      {(control) => (
        <TextInput
          {...control}
          width="area"
          maxLength={60}
          value={props.value}
          onChange={(event) => {
            props.onChange(event.target.value);
          }}
        />
      )}
    </Field>
  );
}

export function DayEntry(props: {
  label: string;
  box: string;
  min: string;
  max: string;
  value: string;
  error: string | null;
  onChange: (day: string) => void;
}) {
  return (
    <Field label={props.label} className={form.field} box={props.box} error={props.error}>
      {(control) => (
        <DatePicker
          {...control}
          label={props.label}

          min={props.min}
          max={props.max}
          value={props.value}
          onDay={props.onChange}
        />
      )}
    </Field>
  );
}

interface PaymentDraft {
  readonly amount: string;
  readonly way: Way | "";
  readonly reference: string;
  readonly paidOn: string;
}

function PaymentFields(props: {
  order: Order;
  draft: PaymentDraft;
  edit: (change: Partial<PaymentDraft>) => void;
  refused: (box: string) => string | null;
}) {
  const { draft, edit, refused } = props;
  return (
    <div className={form.fields}>
      <Field label={copy.pay.amount} className={form.field} box="amount" error={refused("amount")}>
        {(control) => (
          <NumberInput
            {...control}
            width="amount"
            inputMode="decimal"
            min={0}
            value={draft.amount}
            onChange={(event) => {
              edit({ amount: event.target.value });
            }}
          />
        )}
      </Field>
      <Field label={copy.pay.how} className={form.field} box="method" error={refused("method")}>
        {(control) => (
          <Select
            {...control}
            value={draft.way}
            onChange={(event) => {
              edit({ way: WAYS.find((way) => way === event.target.value) ?? "" });
            }}
          >
            {draft.way === "" && <option value="">{copy.pay.choose}</option>}
            {WAYS.map((way) => (
              <option key={way} value={way}>
                {copy.pay.ways[way]}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Entry
        label={copy.pay.reference}
        hint={copy.pay.referenceHint}
        box="reference"
        value={draft.reference}
        error={refused("reference")}
        onChange={(reference) => {
          edit({ reference });
        }}
      />
      <DayEntry
        label={copy.pay.paidOn}
        box="paid_on"
        min={indiaDate(props.order.raised_at)}
        max={todayInIndia(apiNow())}
        value={draft.paidOn}
        error={refused("paid_on")}
        onChange={(paidOn) => {
          edit({ paidOn });
        }}
      />
    </div>
  );
}

const PAYMENT_BOXES = ["amount", "method", "reference", "paid_on"];

function PaymentForm(props: {
  order: Order;
  supplier: string;
  onDone: (answer: Answer) => void;
  onCancel: () => void;
}) {
  const { order } = props;
  const [draft, setDraft] = useState<PaymentDraft>({
    amount: rupeesTyped(order.amount),
    way: "",
    reference: "",
    paidOn: "",
  });
  const [step, setStep] = useState<Step>("editing");
  const [failure, setFailure] = useState<Failure | null>(null);
  const errors = { ...copy.errors, amount: copy.pay.onlyPrice(rupees(order.amount)) };
  const reference = draft.reference.trim().toUpperCase();
  const missing = useMissing<string>(
    {
      amount: draft.amount.trim() === "" ? "" : null,
      method: draft.way === "" ? "" : null,
      reference: reference === "" ? "" : null,
      paid_on: draft.paidOn === "" ? "" : null,
    },
    refusedAt(errors, failure),
  );
  const send = async () => {
    if (draft.way === "") return;
    setStep("saving");
    const answer = await clientsApi.recordCustomOrderPayment(order.id, {
      amount: paiseFromRupees(draft.amount),
      method: draft.way,
      reference,
      paid_on: draft.paidOn,
    });
    if (answer.ok) props.onDone(answer);
    else {
      setFailure({ code: answer.code, fields: answer.fields });
      setStep("editing");
    }
  };
  const lines = [
    copy.pay.paid(
      rupees(paiseFromRupees(draft.amount)),
      copy.pay.paidHow[draft.way] ?? "",
      plainDay(draft.paidOn),
      reference,
    ),
    copy.pay.receipt,
    copy.pay.poDrafted(props.supplier, inCurrency(order.supplier_price, order.currency)),
  ];
  return (
    <div>
      <PaymentFields
        order={order}
        draft={draft}
        edit={(change) => {
          setDraft({ ...draft, ...change });
          setStep("editing");
        }}
        refused={missing.at}
      />
      <Refused errors={errors} failed={failure?.code === "reference_used" ? null : failure} boxes={PAYMENT_BOXES} />
      <ReviewOrSend
        act="custom-order.record-payment"
        step={step}
        press={missing.press}
        check={{ lines }}
        setStep={setStep}
        send={send}
        onCancel={props.onCancel}
      />
    </div>
  );
}

/** An unpaid order's payment made outside Razorpay, recorded: in a drawer from its row. */
export function RecordPayment(props: {
  order: Order;
  supplier: string;
  onAnswer: (answer: Answer, said: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const title = copy.pay.title(copy.number(props.order.number));
  const close = () => {
    setOpen(false);
  };
  return (
    <>
      <RowButton
        icon={VERBS.pay}
        aria-label={title}
        onClick={() => {
          setOpen(true);
        }}
      >
        {copy.pay.open}
      </RowButton>
      {open && (
        <Drawer title={title} onClose={close}>
          <PaymentForm
            order={props.order}
            supplier={props.supplier}
            onDone={(answer) => {
              close();
              props.onAnswer(answer, copy.pay.recorded);
            }}
            onCancel={close}
          />
        </Drawer>
      )}
    </>
  );
}

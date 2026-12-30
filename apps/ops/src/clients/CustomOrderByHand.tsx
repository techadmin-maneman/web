// A custom order's payment made outside Razorpay, recorded on the unpaid order
// (docs/decisions/0427-free-and-hand-recorded-custom-orders.md), and the parts its refund by hand shares
// (./CustomOrderHandRefund.tsx): each is reviewed before it is sent, as a stock movement is.

import { VERBS } from "@maneman/brand/action-icons";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Button, RowButton } from "@maneman/ui/Button";
import { CheckLine } from "@maneman/ui/CheckPanel";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { DatePicker } from "@maneman/ui/DatePicker";
import { Field, Fieldset, NumberInput, Select, TextInput } from "@maneman/ui/Field";
import { ActionBar } from "@maneman/ui/ActionBar";
import { Drawer } from "@maneman/ui/Drawer";
import { DrawerChanged } from "@maneman/ui/hold-open";
import { useAsksFirst } from "@maneman/ui/leave-first";
import { Refused } from "@maneman/ui/Refusal";
import form from "@maneman/ui/forms.module.css";
import { apiNow } from "@maneman/web-kit/clock";
import { indiaDate, todayInIndia } from "@maneman/web-kit/dates";
import { inCurrency, paiseFromRupees, rupees, rupeesTyped } from "@maneman/web-kit/money";
import { boxError, errorText, type Failure } from "@maneman/web-kit/refusal";
import { plainDay } from "@maneman/web-kit/plain-date";
import { useMissing } from "@maneman/ui/useMissing";
import { useContext, useState, type ReactNode } from "react";
import type { Answer as Answered } from "../api.ts";
import { askRecorded } from "../content/common.ts";
import { customOrders as copy } from "../content/custom-orders.ts";
import type { CustomOrders } from "./RaiseCustomOrder.tsx";
import { useAsk, useUnsure } from "../lib/ask.ts";
import { mayBeIn } from "../lib/may-be-in.ts";
import { ClientName } from "./client-name.ts";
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

/** The words of a refusal here, where Razorpay has no part in it. */
export const HAND_ERRORS = { ...copy.errors, unavailable: copy.errors.unknown };

/** A reference used already is said on its box; any other refusal by the box it names, else above its buttons. */
export function refusedAt(errors: Readonly<Record<string, string>>, failure: Failure | null) {
  return (box: string) =>
    box === "reference" && failure?.code === "reference_used"
      ? copy.errors.reference_used
      : boxError(errors, failure, box);
}

/**
 * A payment or a refund made outside Razorpay, written down: its boxes, Review, and the question that records it. The API
 * goes on once the money is written, so one that failed then, or whose answer never came, is said to be unconfirmed: its
 * boxes are held, only the same goes again, and why that is refused may be the first's doing, so it is not said.
 */
export function HandForm(props: {
  title: string;
  act: "custom-order.record-payment" | "custom-order.record-refund";
  tone?: "danger";
  /** What was paid, and which way. */
  sum: string;
  way: "from" | "to";
  /** What recording it does. */
  lines: readonly string[];
  errors: Readonly<Record<string, string>>;
  boxes: readonly string[];
  /** The refusal of a box, which the box says. */
  onRefused: (failure: Failure | null) => void;
  press: ReturnType<typeof useMissing>["press"];
  /** Null until its boxes hold all it sends. */
  send: (() => Promise<Answered<CustomOrders>>) | null;
  onDone: (answer: Answer) => void;
  onCancel: () => void;
  children: ReactNode;
}) {
  const { errors, sum, way, send } = props;
  const name = useContext(ClientName);
  const { asking, ask, close } = useAsk();
  const { unsure, lost, heard } = useUnsure(asking);
  const first = useAsksFirst("changing", false, unsure);
  const ofABox = (failure: Failure) => props.boxes.some((box) => refusedAt(errors, failure)(box) !== null);
  const sent = async (sending: Promise<Answered<CustomOrders>>) => {
    const answer = await sending;
    if (answer.ok || ofABox(answer) || !(unsure || mayBeIn(answer.code))) return answer;
    return { ...answer, code: "unconfirmed" as const };
  };
  const record = async (sending: Promise<Answered<CustomOrders>>) => {
    props.onRefused(null);
    const answer = await heard(sent(sending));
    if (!answer.ok && !ofABox(answer)) return errorText(errors, answer);
    if (answer.ok) {
      first.untouch();
      props.onDone(answer);
    } else {
      props.onRefused(answer);
      close();
    }
    return null;
  };
  const asked = askRecorded(sum, way, name ?? "");
  return (
    <form noValidate {...first.listens} onSubmit={props.press(ask)}>
      <Fieldset legend={props.title} legendLook="hidden" className={form.inDrawer} disabled={unsure}>
        <DrawerChanged value={first.changed}>{props.children}</DrawerChanged>
      </Fieldset>
      <Refused errors={errors} failed={lost} />
      <ActionBar
        cancel={
          <CancelButton
            onClick={() => {
              first.ask(props.onCancel);
            }}
          />
        }
      >
        <Button type="submit" variant="primary">
          {copy.pay.review}
        </Button>
      </ActionBar>
      {first.question}
      {asking && send !== null && (
        <ConfirmSheet
          act={props.act}
          yes={asked.yes}
          title={name === null ? undefined : asked.title}
          tone={props.tone}
          body={props.lines.map((line) => (
            <CheckLine key={line}>{line}</CheckLine>
          ))}
          onYes={() => record(send())}
          onNo={close}
        />
      )}
    </form>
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
  const [failure, setFailure] = useState<Failure | null>(null);
  const errors = { ...HAND_ERRORS, amount: copy.pay.onlyPrice(rupees(order.amount)) };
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
  const method = draft.way === "" ? null : draft.way;
  return (
    <HandForm
      title={copy.pay.title(copy.number(order.number))}
      act="custom-order.record-payment"
      sum={rupees(paiseFromRupees(draft.amount))}
      way="from"
      {...{ lines, errors }}
      boxes={PAYMENT_BOXES}
      onRefused={setFailure}
      press={missing.press}
      send={
        method &&
        (() =>
          clientsApi.recordCustomOrderPayment(order.id, {
            amount: paiseFromRupees(draft.amount),
            method,
            reference,
            paid_on: draft.paidOn,
          }))
      }
      onDone={props.onDone}
      onCancel={props.onCancel}
    >
      <PaymentFields
        order={order}
        draft={draft}
        edit={(change) => {
          setDraft({ ...draft, ...change });
        }}
        refused={missing.at}
      />
    </HandForm>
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

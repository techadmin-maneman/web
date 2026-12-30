// The refund of a custom order paid by hand (docs/decisions/0427-free-and-hand-recorded-custom-orders.md): ops pay it
// back from the bank first, then record it in the order's Refund drawer, reviewed before it is sent.

import { Field, Select } from "@maneman/ui/Field";
import { Note } from "@maneman/ui/Note";
import { Refused } from "@maneman/ui/Refusal";
import form from "@maneman/ui/forms.module.css";
import { apiNow } from "@maneman/web-kit/clock";
import { indiaDate, todayInIndia } from "@maneman/web-kit/dates";
import { rupees } from "@maneman/web-kit/money";
import type { Failure } from "@maneman/web-kit/refusal";
import { plainDay } from "@maneman/web-kit/plain-date";
import { useMissing } from "@maneman/ui/useMissing";
import { useState } from "react";
import { customOrders as copy } from "../content/custom-orders.ts";
import { clientsApi } from "./clients-api.ts";
import {
  type Answer,
  DayEntry,
  Entry,
  type Order,
  REFUND_REASONS,
  refusedAt,
  ReviewOrSend,
  type Step,
} from "./CustomOrderByHand.tsx";

interface RefundDraft {
  readonly reason: (typeof REFUND_REASONS)[number];
  readonly reference: string;
  readonly refundedOn: string;
}

/** Why the order is refunded, the bank's reference and the day it was paid back. */
function RefundFields(props: {
  order: Order;
  draft: RefundDraft;
  edit: (change: Partial<RefundDraft>) => void;
  refused: (box: string) => string | null;
}) {
  const { order, draft, edit, refused } = props;
  return (
    <div className={form.fields}>
      <Field label={copy.refundWhy} className={form.field}>
        {(control) => (
          <Select
            {...control}
            value={draft.reason}
            onChange={(event) => {
              edit({ reason: REFUND_REASONS.find((each) => each === event.target.value) ?? "late" });
            }}
          >
            {REFUND_REASONS.map((each) => (
              <option key={each} value={each}>
                {copy.reasons[each]}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Entry
        label={copy.handRefund.reference}
        box="reference"
        value={draft.reference}
        error={refused("reference")}
        onChange={(reference) => {
          edit({ reference });
        }}
      />
      <DayEntry
        label={copy.handRefund.paidBackOn}
        box="refunded_on"
        min={order.paid_at === null ? indiaDate(order.raised_at) : indiaDate(order.paid_at)}
        max={todayInIndia(apiNow())}
        value={draft.refundedOn}
        error={refused("refunded_on")}
        onChange={(refundedOn) => {
          edit({ refundedOn });
        }}
      />
    </div>
  );
}

const REFUND_BOXES = ["reference", "refunded_on"];

/** The refund of an order paid by hand: paid back from the bank first, then recorded here, in the Refund drawer. */
export function HandRefundForm(props: {
  order: Order;
  supplier: string;
  onDone: (answer: Answer) => void;
  onCancel: () => void;
}) {
  const { order } = props;
  const [draft, setDraft] = useState<RefundDraft>({
    reason: order.status === "paid" ? "not_ordered" : "late",
    reference: "",
    refundedOn: "",
  });
  const [step, setStep] = useState<Step>("editing");
  const [failure, setFailure] = useState<Failure | null>(null);
  const reference = draft.reference.trim().toUpperCase();
  const missing = useMissing<string>(
    { reference: reference === "" ? "" : null, refunded_on: draft.refundedOn === "" ? "" : null },
    refusedAt(copy.errors, failure),
  );
  const send = async () => {
    setStep("saving");
    const answer = await clientsApi.refundCustomOrderByHand(order.id, {
      reason: draft.reason,
      reference,
      refunded_on: draft.refundedOn,
    });
    if (answer.ok) props.onDone(answer);
    else {
      setFailure({ code: answer.code, fields: answer.fields });
      setStep("editing");
    }
  };
  const cancelled = order.status === "paid" && order.po_number !== null;
  const lines = [
    copy.handRefund.paidBack(rupees(order.amount), plainDay(draft.refundedOn), reference),
    ...(cancelled && order.po_number !== null
      ? [copy.handRefund.poCancelled(copy.purchaseOrder(order.po_number), props.supplier)]
      : []),
    copy.handRefund.told,
  ];
  return (
    <div>
      <Note>{copy.handRefund.note(copy.handRefund.paidThus[order.paid_by ?? ""] ?? "", rupees(order.amount))}</Note>
      <RefundFields
        order={order}
        draft={draft}
        edit={(change) => {
          setDraft({ ...draft, ...change });
          setStep("editing");
        }}
        refused={missing.at}
      />
      <Refused errors={copy.errors} failed={failure?.code === "reference_used" ? null : failure} boxes={REFUND_BOXES} />
      <ReviewOrSend
        act="custom-order.record-refund"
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

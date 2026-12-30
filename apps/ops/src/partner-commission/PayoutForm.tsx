// A month's payment to a partner, as Finance made it from the payout tool (docs/decisions/0124-partner-statements.md):
// its amount, the day it was paid and the payout's reference. A payment short of what is due says so beneath the
// boxes before it is recorded.

import { CheckWarning } from "@maneman/ui/CheckPanel";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { askRecorded } from "../content/common.ts";
import { DatePicker } from "@maneman/ui/DatePicker";
import { Field, NumberInput, TextInput } from "@maneman/ui/Field";
import { paiseFromRupees, rupees, rupeesTyped } from "@maneman/web-kit/money";
import { useState } from "react";
import { type PartnerStatement, type PartnerStatements } from "../api.ts";
import { AddForm } from "@maneman/ui/AddForm";
import { partnerCommission } from "../content/partner-commission.ts";
import form from "@maneman/ui/forms.module.css";
import { partnerCommissionApi } from "./partner-commission-api.ts";

const { form: formWords, check, errors } = partnerCommission;

interface Draft {
  readonly amount: string;
  readonly paidOn: string;
  readonly reference: string;
}

function PayoutFields(props: { draft: Draft; month: string; today: string; edit: (change: Partial<Draft>) => void }) {
  const { draft, edit } = props;
  return (
    <div className={form.fields}>
      <Field label={formWords.amount} className={form.field} box="amount">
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
      <Field label={formWords.paidOn} className={form.field} box="paid_on">
        {(control) => (
          <DatePicker
            {...control}
            label={formWords.paidOn}

            min={`${props.month}-01`}
            max={props.today}
            value={draft.paidOn}
            onDay={(day) => {
              edit({ paidOn: day });
            }}
          />
        )}
      </Field>
      <Field label={formWords.reference} className={form.field} box="reference">
        {(control) => (
          <TextInput
            {...control}
            width="area"
            maxLength={60}
            value={draft.reference}
            onChange={(event) => {
              edit({ reference: event.target.value });
            }}
          />
        )}
      </Field>
    </div>
  );
}

export function PayoutForm(props: {
  readonly statement: PartnerStatement;
  readonly month: string;
  readonly monthName: string;
  readonly today: string;
  readonly maxAmount: number;
  readonly onDone: (statements: PartnerStatements) => void;
  readonly onCancel: () => void;
}) {
  const { statement, month } = props;
  const [draft, setDraft] = useState<Draft>({
    amount: rupeesTyped(Math.max(statement.due, 0)),
    paidOn: props.today,
    reference: "",
  });
  const amount = paiseFromRupees(draft.amount);
  return (
    <AddForm
      asks="changing"
      title={formWords.title(statement.name, props.monthName)}
      words={formWords}
      errors={{ ...errors, amount: partnerCommission.amountUpTo(rupees(props.maxAmount)) }}
      boxes={["amount", "paid_on", "reference"]}
      missing={[
        ...(amount > 0 ? [] : ["amount"]),
        ...(draft.paidOn === "" ? ["paid_on"] : []),
        ...(draft.reference.trim() === "" ? ["reference"] : []),
      ]}
      question={(onYes, onNo) => (
        <ConfirmSheet
          act="partner.record-payout"
          {...askRecorded(rupees(amount), "to", statement.name)}
          {...{ onYes, onNo }}
        />
      )}
      send={() =>
        partnerCommissionApi.recordPartnerPayout(statement.channel_id, {
          month,
          amount,
          paid_on: draft.paidOn,
          reference: draft.reference.trim(),
        })
      }
      onAdded={props.onDone}
      onCancel={props.onCancel}
    >
      <PayoutFields
        draft={draft}
        month={month}
        today={props.today}
        edit={(change) => {
          setDraft({ ...draft, ...change });
        }}
      />
      {draft.amount.trim() !== "" && amount < statement.due && (
        <CheckWarning>{check.short(rupees(statement.due))}</CheckWarning>
      )}
    </AddForm>
  );
}

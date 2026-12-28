// A pay grade added, and a grade's record (docs/decisions/0122-technician-pay-per-visit.md): its name, and what it
// pays for each kind of visit in the city the page shows, each changed where it reads. A rate asks its day in the same
// row, today to begin with; an empty amount is no rate of its own from that day. A grade no technician holds is
// deleted at the foot.

import { EditableRow } from "@maneman/ui/EditableRow";
import { DatePicker } from "@maneman/ui/DatePicker";
import { Field, NumberInput, TextInput } from "@maneman/ui/Field";
import { paiseFromRupees, rupees, rupeesTyped } from "@maneman/web-kit/money";
import { errorText } from "@maneman/web-kit/refusal";
import { useState } from "react";
import { type PayKind, type TechnicianPay } from "../api.ts";
import { AddForm } from "@maneman/ui/AddForm";
import { DeleteAction } from "@maneman/ui/DeleteAction";
import { ValueRow } from "@maneman/ui/ValueRow";
import { typeLook } from "@maneman/ui/type";
import form from "@maneman/ui/forms.module.css";
import { EDITING } from "../content/common.ts";
import { technicianPay } from "../content/technician-pay.ts";
import { useAccess } from "../lib/access.ts";
import { rateLines } from "./pay-rates.ts";
import { RateHistory } from "./GradeFrom.tsx";
import styles from "./pay-rates.module.css";
import { technicianPayApi } from "./technician-pay-api.ts";
import { NoValue } from "@maneman/ui/NoValue";

const { form: formWords, errors } = technicianPay;
const WHOLE = /^\d{1,7}$/;

type Grade = TechnicianPay["grades"][number];

export function AddGrade(props: { readonly onAdded: (pay: TechnicianPay) => void; readonly onCancel: () => void }) {
  const [name, setName] = useState("");
  return (
    <AddForm
      title={formWords.addTitle}
      words={formWords}
      errors={errors}
      boxes={["name"]}
      send={() => technicianPayApi.addPayGrade(name.trim())}
      onAdded={props.onAdded}
      onCancel={props.onCancel}
    >
      <div className={form.fields}>
        <Field label={formWords.name} className={form.field} box="name">
          {(control) => (
            <TextInput
              {...control}
              width="area"
              maxLength={40}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
          )}
        </Field>
      </div>
    </AddForm>
  );
}

interface RateDraft {
  /** Whole rupees as typed; empty for no rate of its own. */
  readonly amount: string;
  readonly from: string;
}

/** What the grade pays for one kind of visit in the city shown, and the rates set to start later. */
function RateRow(props: {
  readonly pay: TechnicianPay;
  readonly grade: Grade;
  readonly kind: PayKind;
  readonly city: string | null;
  readonly onSaved: (pay: TechnicianPay) => void;
}) {
  const { pay, grade, kind, city } = props;
  const cell = { grade: grade.id, kind, city };
  const lines = rateLines(pay, cell);
  const rates = pay.rates.filter((rate) => rate.grade_id === grade.id && rate.kind === kind && rate.city === city);
  const own = rates.find((rate) => rate.effective_from <= pay.today);
  const send = async (amount: number | null, from: string) => {
    const answer = await technicianPayApi.setPayRate({ grade_id: grade.id, city, kind, amount, from });
    if (!answer.ok) return errorText(errors, answer);
    props.onSaved(answer.body);
    return null;
  };
  return (
    <EditableRow<RateDraft>
      label={technicianPay.kinds[kind]}
      words={EDITING}
      mayChange={useAccess().mayCall("POST /api/technician-pay/rates")}
      value={lines.length === 0 ? <NoValue /> : lines.join(", then ")}
      start={() => ({
        amount: own?.amount === undefined || own.amount === null ? "" : rupeesTyped(own.amount),
        from: pay.today,
      })}
      save={async (draft) => {
        const typed = draft.amount.trim();
        const amount = typed === "" ? null : paiseFromRupees(typed);
        if ((typed !== "" && !WHOLE.test(typed)) || (amount ?? 0) > pay.max_amount) {
          return technicianPay.amountUpTo(rupees(pay.max_amount));
        }
        if (draft.from < pay.today) return errors.from;
        return send(amount, draft.from);
      }}
      // One set for a later day that had none cannot be taken away again.
      undo={({ from }) => {
        if (from === pay.today) return () => send(own?.amount ?? null, from);
        const set = rates.find((rate) => rate.effective_from === from);
        return set === undefined ? null : () => send(set.amount, from);
      }}
    >
      {(control, draft, edit) => (
        <>
          <NumberInput
            {...control}
            type="text"
            before="Rs."
            width="amount"
            inputMode="numeric"
            value={draft.amount}
            onChange={(event) => {
              edit({ ...draft, amount: event.target.value });
            }}
          />
          <DatePicker
            label={formWords.from}
            min={pay.today}
            value={draft.from}
            onDay={(day) => {
              edit({ ...draft, from: day });
            }}
          />
        </>
      )}
    </EditableRow>
  );
}

export function GradeRecord(props: {
  readonly pay: TechnicianPay;
  readonly grade: Grade;
  /** The city the page shows, or null for every city. */
  readonly city: string | null;
  readonly onSaved: (pay: TechnicianPay) => void;
  readonly onDeleted: (pay: TechnicianPay) => void;
}) {
  const { pay, grade, city, onSaved } = props;
  const access = useAccess();
  const mayChange = access.mayCall("POST /api/technician-pay/grades");
  return (
    <>
      <div className={form.record}>
        <ValueRow
          kind="words"
          label={formWords.name}
          value={grade.name}
          maxLength={40}
          mayChange={mayChange}
          save={async (typed) => {
            const answer = await technicianPayApi.renamePayGrade(grade.id, typed.trim());
            if (!answer.ok) return errorText(errors, answer);
            onSaved(answer.body);
            return null;
          }}
        />
      </div>
      <h3 className={typeLook("card", styles.ratesTitle)}>{formWords.ratesIn(city)}</h3>
      <div className={form.record}>
        {pay.kinds.map((kind) => (
          <RateRow key={kind} pay={pay} grade={grade} kind={kind} city={city} onSaved={onSaved} />
        ))}
      </div>
      <RateHistory pay={pay} gradeId={grade.id} />
      {mayChange && grade.technicians === 0 && (
        <div className={form.recordFoot}>
          <DeleteAction
            name={grade.name}
            send={() => technicianPayApi.deletePayGrade(grade.id)}
            refusal={(refused) =>
              refused === "in_use" ? technicianPay.rates.inUse : errorText(errors, { code: refused })
            }
            onDeleted={props.onDeleted}
          />
        </div>
      )}
    </>
  );
}

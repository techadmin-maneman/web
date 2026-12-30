// What ops do with a "UPI to record" task on the board itself: once the client's UPI payment is in the account, record
// it under its UTR, which closes the task and sends the client their receipt (docs/decisions/0209). A "Payment owed"
// task offers it too, for a one visit whose link was never paid.

import { Button } from "@maneman/ui/Button";
import { VERBS } from "@maneman/brand/action-icons";
import { CancelButton } from "@maneman/ui/CancelButton";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { DrawerStep } from "@maneman/ui/DrawerStep";
import { Field, TextInput } from "@maneman/ui/Field";
import { IconButton } from "@maneman/ui/IconButton";
import { useMissing } from "@maneman/ui/useMissing";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import { rupees } from "@maneman/web-kit/money";
import { useState } from "react";
import { type Task, type VisitType } from "../api.ts";
import { dispatch, tasks } from "../content.ts";
import { askRecorded } from "../content/common.ts";
import { useAccess } from "../lib/access.ts";
import { whyRefused, useAsk } from "../lib/ask.ts";
import shared from "./tasks.module.css";
import { tasksApi } from "./tasks-api.ts";

const copy = tasks.upi;

interface Due {
  readonly visitId: string;
  readonly kind: VisitType;
  readonly amount: number;
}

/** The visit a task's UPI payment is for, its kind and what it owes; null for a task of neither group. */
function dueOf(task: Task): Due | null {
  const { facts } = task;
  if (facts.group === "upi_due") return { visitId: task.id, kind: facts.kind, amount: facts.amount };
  if (facts.group === "payment_owed") return { visitId: facts.visit_id, kind: "first_fit", amount: facts.amount };
  return null;
}

/** A step of the task's drawer: its one field, the UTR, and its two buttons, the second of which asks. */
function UpiStep(props: { due: Due; subject: string; onRecorded: () => void; onClose: () => void }) {
  const { due, subject, onClose } = props;
  const [utr, setUtr] = useState("");
  const { asking, ask, close } = useAsk();
  const missing = useMissing({ utr: utr.trim() === "" ? "" : null });
  const sum = rupees(due.amount);
  const record = () =>
    whyRefused(copy.errors, tasksApi.recordUpiPayment(due.visitId, utr.trim()), () => {
      onClose();
      props.onRecorded();
      say({ words: SAID.saved });
    });
  return (
    <DrawerStep
      title={copy.title}
      sub={copy.sub(`${subject}, ${dispatch.typeNames[due.kind]}`, sum)}
      onBack={onClose}
      onSubmit={missing.press(ask)}
      foot={
        <>
          <CancelButton onClick={onClose} />
          <Button type="submit" variant="primary">
            {copy.record}
          </Button>
        </>
      }
    >
      <Field label={copy.utr} error={missing.at("utr")}>
        {(control) => (
          <TextInput
            {...control}
            value={utr}
            autoComplete="off"
            onChange={(event) => {
              setUtr(event.target.value);
            }}
          />
        )}
      </Field>
      {asking && (
        <ConfirmSheet act="visit.record-upi" {...askRecorded(sum, "from", subject)} onYes={record} onNo={close} />
      )}
    </DrawerStep>
  );
}

export function UpiPaymentAction({
  task,
  subject,
  onRecorded,
}: {
  task: Task;
  subject: string;
  onRecorded: () => void;
}) {
  const [open, setOpen] = useState(false);
  const mayRecord = useAccess().mayCall("POST /api/visits/{id}/upi-payment");
  const due = dueOf(task);
  if (due === null || !mayRecord) return null;
  return (
    <>
      <span className={shared.acts}>
        <IconButton
          size="small"
          d={VERBS.pay}
          label={`${copy.open} · ${subject}`}
          onClick={() => {
            setOpen(true);
          }}
        />
      </span>
      {open && (
        <UpiStep
          {...{ due, subject, onRecorded }}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

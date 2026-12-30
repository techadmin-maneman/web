// What ops do with a "UPI to record" task on the board itself: once the client's UPI payment is in the account, record
// it under its UTR, which closes the task and sends the client their receipt (docs/decisions/0209). A "Payment owed"
// task offers it too, for a one visit whose link was never paid.

import { Button } from "@maneman/ui/Button";
import { VERBS } from "@maneman/brand/action-icons";
import { CancelButton } from "@maneman/ui/CancelButton";
import { DrawerStep } from "@maneman/ui/DrawerStep";
import { Field, TextInput } from "@maneman/ui/Field";
import { IconButton } from "@maneman/ui/IconButton";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import { rupees } from "@maneman/web-kit/money";
import { errorText } from "@maneman/web-kit/refusal";
import { useState } from "react";
import { type Task, type VisitType } from "../api.ts";
import { dispatch, tasks } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import shared from "./tasks.module.css";
import { tasksApi } from "./tasks-api.ts";

const copy = tasks.upi;

/** The visit a task's UPI payment is for, its kind and what it owes; null for a task of neither group. */
function dueOf(task: Task): { visitId: string; kind: VisitType; amount: number } | null {
  const { facts } = task;
  if (facts.group === "upi_due") return { visitId: task.id, kind: facts.kind, amount: facts.amount };
  if (facts.group === "payment_owed") return { visitId: facts.visit_id, kind: "first_fit", amount: facts.amount };
  return null;
}

/** A step of the task's drawer: its one field, the UTR, and its two buttons. */
function UpiStep(props: {
  sub: string;
  utr: string;
  failed: string | null;
  busy: boolean;
  onUtr: (utr: string) => void;
  onRecord: () => void;
  onClose: () => void;
}) {
  const missing = useMissing({ utr: props.utr.trim() === "" ? "" : null }, () => props.failed);
  return (
    <DrawerStep
      title={copy.title}
      sub={props.sub}
      busy={props.busy}
      onBack={props.onClose}
      onSubmit={missing.press(props.onRecord)}
      foot={
        <>
          <CancelButton disabled={props.busy} onClick={props.onClose} />
          <Button type="submit" variant="primary" busy={props.busy} busyLabel={copy.recording}>
            {copy.record}
          </Button>
        </>
      }
    >
      <Field label={copy.utr} error={missing.at("utr")}>
        {(control) => (
          <TextInput
            {...control}
            value={props.utr}
            autoComplete="off"
            onChange={(event) => {
              props.onUtr(event.target.value);
            }}
          />
        )}
      </Field>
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
  const [utr, setUtr] = useState("");
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const mayRecord = useAccess().mayCall("POST /api/visits/{id}/upi-payment");
  const due = dueOf(task);
  if (due === null || !mayRecord) return null;

  const close = () => {
    setOpen(false);
    setUtr("");
    setFailed(null);
  };
  const record = () =>
    once(async () => {
      setFailed(null);
      const answer = await tasksApi.recordUpiPayment(due.visitId, utr.trim());
      if (answer.ok) {
        close();
        onRecorded();
        say({ words: SAID.saved });
      } else setFailed(errorText(copy.errors, { code: answer.code }));
    });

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
          sub={copy.sub(`${subject}, ${dispatch.typeNames[due.kind]}`, rupees(due.amount))}
          utr={utr}
          failed={failed}
          busy={busy}
          onUtr={setUtr}
          onRecord={() => void record()}
          onClose={close}
        />
      )}
    </>
  );
}

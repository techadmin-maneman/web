// A task closed without doing its thing, with why, in a drawer over the task's own, for the groups ops may close
// (docs/decisions/0092-task-owners.md, docs/decisions/0434-task-exits.md).

import { CancelButton } from "@maneman/ui/CancelButton";
import { Field, Select, TextArea } from "@maneman/ui/Field";
import { ActionBar } from "@maneman/ui/ActionBar";
import { DrawerStep } from "@maneman/ui/DrawerStep";
import form from "@maneman/ui/forms.module.css";
import { lazyScreen } from "@maneman/ui/lazyScreen";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { Refusal } from "@maneman/ui/Refusal";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import { Button } from "@maneman/ui/Button";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { REASON_MAX_CHARS } from "@rules/policy/decision-reasons.ts";
import { isClosedInWords } from "@rules/policy/tasks.ts";
import { Suspense, useState } from "react";
import type { ClosableGroup, Task } from "../api.ts";
import { tasks } from "../content.ts";
import { whyRefused, useAsk } from "../lib/ask.ts";
import styles from "./task-actions.module.css";
import { closeWords } from "./task-closing.ts";
import { formSubOf } from "./task-subs.ts";
import { tasksApi } from "./tasks-api.ts";

/** Who was at fault, loaded when a claim is first decided, so Today's first load leaves the clients' section out. */
const AtFault = lazyScreen(() => import("../clients/index.ts").then((module) => module.AtFault));

const copy = tasks.close;

/** The choice that asks for ops' own words. */
const OWN_WORDS = "own";

/** Why, in ops' own words. */
function InWords(props: {
  label: string;
  value: string;
  busy?: boolean;
  error: string | null;
  onChange: (words: string) => void;
}) {
  return (
    <Field label={props.label} className={form.wide} error={props.error}>
      {(control) => (
        <TextArea
          {...control}
          className={styles.reason}
          maxLength={REASON_MAX_CHARS}
          value={props.value}
          disabled={props.busy}
          onChange={(event) => {
            props.onChange(event.target.value);
          }}
        />
      )}
    </Field>
  );
}

/** Why the rest of a failed refund is not sent: agreed for less, or in ops' own words. */
function WhyNotSent(props: { error: string | null; onChange: (reason: string) => void }) {
  const [chosen, setChosen] = useState("");
  const [words, setWords] = useState("");
  const { refundLeft } = copy;
  return (
    <>
      <Field label={refundLeft.label} className={form.wide} error={chosen === OWN_WORDS ? null : props.error}>
        {(control) => (
          <Select
            {...control}
            value={chosen}
            onChange={(event) => {
              const next = event.currentTarget.value;
              setChosen(next);
              props.onChange(next === OWN_WORDS ? words : next);
            }}
          >
            <option value="" disabled>
              {refundLeft.choose}
            </option>
            <option value={refundLeft.agreed}>{refundLeft.agreed}</option>
            <option value={OWN_WORDS}>{refundLeft.other}</option>
          </Select>
        )}
      </Field>
      {chosen === OWN_WORDS && (
        <InWords
          label={refundLeft.ownWords}
          value={words}
          error={props.error}
          onChange={(next) => {
            setWords(next);
            props.onChange(next);
          }}
        />
      )}
    </>
  );
}

/** What is sent with why: a claim's hair patch at fault, or the sum left to refund as it was on screen. */
const besides = ({ facts }: Task, fault: string) => ({
  ...(fault === "" ? {} : { failure_reason: fault }),
  ...(facts.group === "payment_to_refund" ? { left: facts.amount } : {}),
});

export function CloseTask({
  as,
  task,
  subject,
  onClosed,
  onClose,
}: {
  readonly as: ClosableGroup;
  readonly task: Task;
  readonly subject: string;
  readonly onClosed: () => void;
  readonly onClose: () => void;
}) {
  // One whose person is erased, or may be, is closed with no words: nothing is kept about them.
  const asksWhy = isClosedInWords(as);
  const [reason, setReason] = useState(asksWhy ? "" : closeWords(as).open);
  const [fault, setFault] = useState("");
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const question = useAsk();
  const missing = useMissing({ reason: reason.trim() === "" ? "" : null });
  // What a refund still owed is closed without is never sent, so that asks first.
  const isRefund = as === "payment_to_refund";
  const send = () =>
    whyRefused(
      isRefund ? copy.refundLeft.errors : copy.errors,
      tasksApi.closeTask(as, task.id, { reason: reason.trim(), ...besides(task, fault) }),
      () => {
        say({ words: SAID.saved });
        onClosed();
      },
    );
  const close = () =>
    once(async () => {
      setFailed(null);
      setFailed(await send());
    });
  return (
    <DrawerStep title={copy.confirm} sub={formSubOf(task, subject)} busy={busy} onBack={onClose}>
      <form onSubmit={missing.press(isRefund ? question.ask : close)}>
        <div className={form.fields}>
          {isRefund && <WhyNotSent error={missing.at("reason")} onChange={setReason} />}
          {asksWhy && as !== "payment_to_refund" && (
            <InWords
              label={closeWords(as).label}
              value={reason}
              busy={busy}
              error={missing.at("reason")}
              onChange={setReason}
            />
          )}
          {as === "fit_guarantee_claim" && task.person !== null && (
            <Suspense fallback={null}>
              <AtFault
                clientId={task.person.id}
                className={form.wide}
                value={fault}
                disabled={busy}
                onChange={setFault}
              />
            </Suspense>
          )}
        </div>
        {failed !== null && <Refusal said={failed} />}
        <ActionBar cancel={<CancelButton disabled={busy} onClick={onClose} />}>
          <Button type="submit" variant="primary" busy={busy} busyLabel={copy.closing}>
            {copy.confirm}
          </Button>
        </ActionBar>
        {question.asking && (
          <ConfirmSheet act="refund.leave" yes={copy.refundLeft.yes} onYes={send} onNo={question.close} />
        )}
      </form>
    </DrawerStep>
  );
}

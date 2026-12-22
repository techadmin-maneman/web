// A task closed without doing its thing, with why, in a drawer over the task's own, for the groups ops may close
// (docs/decisions/0092-task-owners.md, docs/decisions/0434-task-exits.md).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Field, Select, TextArea } from "@maneman/ui/Field";
import { FormActions } from "@maneman/ui/FormActions";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import form from "@maneman/ui/forms.module.css";
import { lazyScreen } from "@maneman/ui/lazyScreen";
import { Refused } from "@maneman/ui/Refusal";
import { SubmitButton } from "@maneman/ui/SubmitButton";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import type { Failure } from "@maneman/web-kit/refusal";
import { REASON_MAX_CHARS } from "@rules/policy/decision-reasons.ts";
import { Suspense, useState } from "react";
import type { ClosableGroup, Task, TaskGroup } from "../api.ts";
import { tasks } from "../content.ts";
import styles from "./task-actions.module.css";
import { formSubOf } from "./task-subs.ts";
import { tasksApi } from "./tasks-api.ts";

/** Who was at fault, loaded when a claim is first decided, so Today's first load leaves the clients' section out. */
const AtFault = lazyScreen(() => import("../clients/index.ts").then((module) => module.AtFault));

const copy = tasks.close;

/** The close button's words and the reason's label, each group's own. */
const CLOSE_WORDS: Readonly<Record<ClosableGroup, { readonly open: string; readonly label: string }>> = {
  partial_visit: copy,
  consumables_short: copy.consumablesShort,
  fit_unsigned: copy.fitUnsigned,
  erasure_follow_up: copy.erasureFollowUp,
  fit_guarantee_claim: copy.guaranteeClaim,
  low_rating: copy.lowRating,
  at_risk_client: copy.atRisk,
  patch_ending: copy.patchEnding,
  city_matter: copy.cityMatter,
  reschedule_request: copy.reschedule,
  made_to_order_ask: copy.madeToOrder,
  message_undelivered: copy.messageUndelivered,
  payment_to_refund: copy.refundLeft,
};

export const closeWords = (group: ClosableGroup) => CLOSE_WORDS[group];

/** The group as the close route names it, for the groups whose tasks ops may close; null for any other. */
export const closableAs = (group: TaskGroup["group"]): ClosableGroup | null =>
  Object.hasOwn(CLOSE_WORDS, group) ? (group as ClosableGroup) : null;

/** The same for one task: a payment to refund closes only once some of what failed was sent. */
export const closableTask = ({ facts }: Task): ClosableGroup | null =>
  facts.group === "payment_to_refund" && facts.sent === null ? null : closableAs(facts.group);

/** The choice that asks for ops' own words. */
const OWN_WORDS = "own";

/** Why, in ops' own words. */
function InWords(props: { label: string; value: string; busy: boolean; onChange: (words: string) => void }) {
  return (
    <Field label={props.label} className={form.wide}>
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
function WhyNotSent(props: { busy: boolean; onChange: (reason: string) => void }) {
  const [chosen, setChosen] = useState("");
  const [words, setWords] = useState("");
  const { refundLeft } = copy;
  return (
    <>
      <Field label={refundLeft.label} className={form.wide}>
        {(control) => (
          <Select
            {...control}
            value={chosen}
            disabled={props.busy}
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
          busy={props.busy}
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
  // An erasure finished in the CRM is closed with no words: its person is erased, and nothing is kept about them.
  const asksWhy = as !== "erasure_follow_up";
  const [reason, setReason] = useState(asksWhy ? "" : copy.erasureFollowUp.open);
  const [fault, setFault] = useState("");
  const [failed, setFailed] = useState<Failure | null>(null);
  const [busy, once] = useOneAtATime();
  const close = () =>
    once(async () => {
      setFailed(null);
      const answer = await tasksApi.closeTask(as, task.id, { reason: reason.trim(), ...besides(task, fault) });
      if (answer.ok) onClosed();
      else setFailed(answer);
    });
  return (
    <FormDrawer title={copy.confirm} sub={formSubOf(task, subject)} busy={busy} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void close();
        }}
      >
        <div className={form.fields}>
          {as === "payment_to_refund" && <WhyNotSent busy={busy} onChange={setReason} />}
          {asksWhy && as !== "payment_to_refund" && (
            <InWords label={closeWords(as).label} value={reason} busy={busy} onChange={setReason} />
          )}
          {as === "fit_guarantee_claim" && task.person !== null && (
            <Suspense fallback={null}>
              <AtFault clientId={task.person.id} value={fault} disabled={busy} onChange={setFault} />
            </Suspense>
          )}
        </div>
        <FormActions>
          <SubmitButton icon={ACTION_ICONS.circleCheck} busy={busy} disabled={reason.trim() === ""}>
            {busy ? copy.closing : copy.confirm}
          </SubmitButton>
          <CancelButton disabled={busy} onClick={onClose} />
        </FormActions>
        <Refused failed={failed} errors={as === "payment_to_refund" ? copy.refundLeft.errors : copy.errors} />
      </form>
    </FormDrawer>
  );
}

// What ops do with a task on the Tasks board itself (docs/decisions/0092-task-owners.md): take it, give it to
// another member of staff who has signed in to the console, hand it back, and, for the groups ops may close, close it
// with why. The design draws each task's owner and none of these; they sit beneath the
// task's own lines, as the way to where it is decided does.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { REASON_MAX_CHARS } from "@rules/policy/decision-reasons.ts";
import { Refusal } from "@maneman/ui/Refusal";
import { CancelButton } from "@maneman/ui/CancelButton";
import { errorText } from "@maneman/web-kit/refusal";
import { Button, RowButton } from "@maneman/ui/Button";
import { staffName } from "../lib/who.ts";
import { Field, Select, TextArea } from "@maneman/ui/Field";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { Suspense, useRef, useState, type RefObject } from "react";
import { type ClosableGroup, type Task, type TaskGroup } from "../api.ts";
import { tasks } from "../content.ts";
import shared from "./tasks.module.css";
import styles from "./task-actions.module.css";
import { useRereadOnChange } from "@maneman/ui/Refusal";
import { lazyScreen } from "@maneman/ui/lazyScreen";
import { tasksApi } from "./tasks-api.ts";

/** Who was at fault, loaded when a claim is first decided, so Today's first load leaves the clients' section out. */
const AtFault = lazyScreen(() => import("../clients/index.ts").then((module) => module.AtFault));

type Group = TaskGroup["group"];

/** The group as the close route names it, for the groups whose tasks ops may close; null for any other. */
export const closableAs = (group: Group): ClosableGroup | null =>
  group === "erasure_follow_up" ||
  group === "partial_visit" ||
  group === "consumables_short" ||
  group === "fit_unsigned" ||
  group === "fit_guarantee_claim" ||
  group === "low_rating" ||
  group === "at_risk_client" ||
  group === "patch_ending" ||
  group === "city_matter" ||
  group === "reschedule_request" ||
  group === "made_to_order_ask" ||
  group === "message_undelivered"
    ? group
    : null;

/** The close button's words and the reason's label, each group's own. */
const CLOSE_WORDS: Readonly<Record<ClosableGroup, { readonly open: string; readonly label: string }>> = {
  partial_visit: tasks.close,
  consumables_short: tasks.close.consumablesShort,
  fit_unsigned: tasks.close.fitUnsigned,
  erasure_follow_up: tasks.close.erasureFollowUp,
  fit_guarantee_claim: tasks.close.guaranteeClaim,
  low_rating: tasks.close.lowRating,
  at_risk_client: tasks.close.atRisk,
  patch_ending: tasks.close.patchEnding,
  city_matter: tasks.close.cityMatter,
  reschedule_request: tasks.close.reschedule,
  made_to_order_ask: tasks.close.madeToOrder,
  message_undelivered: tasks.close.messageUndelivered,
};

export const closeWords = (group: ClosableGroup) => CLOSE_WORDS[group];

/** A label every row repeats, with whose it is said to a screen reader. */
const named = (label: string, subject: string) => (
  <>
    {label}
    <VisuallyHidden>{` · ${subject}`}</VisuallyHidden>
  </>
);

/** Which of the row's forms is open. */
type Open = "none" | "give" | "close";

function GiveForm({
  owner,
  me,
  staff,
  subject,
  busy,
  onGive,
  onCancel,
}: {
  owner: string | null;
  me: string | null;
  staff: readonly string[];
  subject: string;
  busy: boolean;
  onGive: (to: string | null) => void;
  onCancel: () => void;
}) {
  const others = staff.filter((email) => email !== owner);
  const [chosen, setChosen] = useState(others[0] ?? "");
  const copy = tasks.owner;
  return (
    <div className={styles.form}>
      <Field label={named(copy.giveTo, subject)}>
        {(control) => (
          <Select
            {...control}
            // The list stands where the button that asked for it stood, so the keyboard goes to it.
            autoFocus
            value={chosen}
            disabled={busy}
            onChange={(event) => {
              setChosen(event.currentTarget.value);
            }}
          >
            {others.map((email) => (
              <option key={email} value={email}>
                {email === me ? copy.you(staffName(email)) : staffName(email)}
              </option>
            ))}
            {owner !== null && <option value="">{copy.giveNobody}</option>}
          </Select>
        )}
      </Field>
      <div className={styles.formActions}>
        <Button
          icon={ACTION_ICONS.check}
          variant="outline"
          size="small"
          busy={busy}
          onClick={() => {
            onGive(chosen === "" ? null : chosen);
          }}
        >
          {busy ? copy.saving : copy.save}
        </Button>
        <CancelButton disabled={busy} onClick={onCancel} />
      </div>
    </div>
  );
}

function CloseForm({
  group,
  subject,
  personId,
  busy,
  onClose,
  onCancel,
}: {
  group: ClosableGroup;
  subject: string;
  /** The client the task is about, whose hair system a guarantee claim asks was at fault; null for none. */
  personId: string | null;
  busy: boolean;
  onClose: (reason: string, failure: string | null) => void;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState("");
  const [fault, setFault] = useState("");
  const copy = tasks.close;
  // An erasure finished in the CRM is closed with no words: its person is erased, and nothing is kept about them.
  const asksWhy = group !== "erasure_follow_up";
  return (
    <div className={styles.form}>
      {asksWhy && (
        <Field label={named(closeWords(group).label, subject)}>
          {(control) => (
            <TextArea
              {...control}
              className={styles.reason}
              autoFocus
              maxLength={REASON_MAX_CHARS}
              value={reason}
              disabled={busy}
              onChange={(event) => {
                setReason(event.target.value);
              }}
            />
          )}
        </Field>
      )}
      {group === "fit_guarantee_claim" && personId !== null && (
        <Suspense fallback={null}>
          <AtFault clientId={personId} value={fault} disabled={busy} onChange={setFault} />
        </Suspense>
      )}
      <div className={styles.formActions}>
        <Button
          icon={ACTION_ICONS.check}
          variant="outline"
          size="small"
          busy={busy}
          disabled={asksWhy && reason.trim() === ""}
          onClick={() => {
            onClose(asksWhy ? reason.trim() : copy.erasureFollowUp.open, fault === "" ? null : fault);
          }}
        >
          {busy ? copy.closing : copy.confirm}
        </Button>
        <CancelButton disabled={busy} onClick={onCancel} />
      </div>
    </div>
  );
}

/** An owner's action at the panel's foot, the size of the steps beside it; each says whose task it is to a screen reader. */
function Act({
  label,
  subject,
  icon,
  onClick,
  actRef,
  expanded,
}: {
  label: string;
  subject: string;
  icon: string;
  onClick: () => void;
  actRef?: RefObject<HTMLButtonElement | null>;
  expanded?: boolean;
}) {
  return (
    <Button ref={actRef} variant="outline" size="small" icon={icon} aria-expanded={expanded} onClick={onClick}>
      {named(label, subject)}
    </Button>
  );
}

type RowFailure = { readonly code: string; readonly closing: boolean; readonly fields?: readonly string[] };

/** The row's refusal in words, a change of owner's or a closing's; one because the task had changed reads the page again. */
function useRowRefusal(failed: RowFailure | null): string | null {
  const errors = failed?.closing === true ? tasks.close.errors : tasks.owner.errors;
  const refused = failed === null ? null : errorText(errors, failed);
  useRereadOnChange(refused);
  return refused;
}

interface TaskActionsProps {
  group: Group;
  task: Task;
  /** Who or what the task heads with, which each action names to a screen reader. */
  subject: string;
  owner: string | null;
  /** Who is signed in; null while it is not known, when a task cannot be taken. */
  me: string | null;
  staff: readonly string[];
  mayOwn: boolean;
  closable: boolean;
  onOwner: (owner: string | null) => void;
  onClosed: () => void;
}

export function TaskActions(props: TaskActionsProps) {
  const { group, task, subject, owner, me, staff, mayOwn, closable, onOwner, onClosed } = props;
  const [open, setOpen] = useState<Open>("none");
  const [failed, setFailed] = useState<RowFailure | null>(null);
  const [busy, once] = useOneAtATime();
  const mineButton = useRef<HTMLButtonElement>(null);
  const giveButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const closing = closable ? closableAs(group) : null;
  const mine = mayOwn && owner !== null && owner === me;
  const canTake = mayOwn && me !== null && staff.includes(me);
  // Someone to give it to, or, for a task that is someone's, nobody.
  const canGive = mayOwn && (owner !== null || staff.length > 0);

  /** Back to the button that opened a form, rather than to the top of the page. */
  const backTo = (button: RefObject<HTMLButtonElement | null>) => {
    setOpen("none");
    requestAnimationFrame(() => button.current?.focus());
  };

  const makeOwner = (next: string | null, back: RefObject<HTMLButtonElement | null>) =>
    once(async () => {
      setFailed(null);
      const answer = await tasksApi.setTaskOwner(group, task.id, next);
      if (!answer.ok) {
        setFailed({ code: answer.code, closing: false });
        return;
      }
      onOwner(answer.body.owner);
      backTo(back);
    });

  const close = (as: ClosableGroup, reason: string, failure: string | null) =>
    once(async () => {
      setFailed(null);
      const answer = await tasksApi.closeTask(as, task.id, reason, failure);
      if (answer.ok) onClosed();
      else setFailed({ code: answer.code, closing: true, fields: answer.fields });
    });

  const refused = useRowRefusal(failed);
  return (
    <>
      <span className={shared.ownerActs}>
        {/* Mine, it is handed back; anyone's else, or nobody's, it is taken. */}
        {(mine || canTake) && (
          <Act
            label={mine ? tasks.owner.handBack : tasks.owner.take}
            subject={subject}
            icon={mine ? ACTION_ICONS.userMinus : ACTION_ICONS.handGrab}
            actRef={mineButton}
            onClick={() => void makeOwner(mine ? null : me, mineButton)}
          />
        )}
        {canGive && (
          <Act
            label={tasks.owner.give}
            subject={subject}
            icon={ACTION_ICONS.userCheck}
            actRef={giveButton}
            expanded={open === "give"}
            onClick={() => {
              setOpen("give");
            }}
          />
        )}
        {closing !== null && (
          <Act
            label={closeWords(closing).open}
            subject={subject}
            icon={ACTION_ICONS.circleCheck}
            actRef={closeButton}
            expanded={open === "close"}
            onClick={() => {
              setOpen("close");
            }}
          />
        )}
      </span>
      {open === "give" && (
        <GiveForm
          owner={owner}
          me={me}
          staff={staff}
          subject={subject}
          busy={busy}
          onGive={(to) => void makeOwner(to, giveButton)}
          onCancel={() => {
            backTo(giveButton);
          }}
        />
      )}
      {open === "close" && closing !== null && (
        <CloseForm
          group={closing}
          subject={subject}
          busy={busy}
          personId={task.person?.id ?? null}
          onClose={(reason, failure) => void close(closing, reason, failure)}
          onCancel={() => {
            backTo(closeButton);
          }}
        />
      )}
      {refused !== null && <Refusal inline said={refused} />}
    </>
  );
}

/** A row's one action where the task has no step of its own: taking it, while nobody has it. */
export function TakeButton({
  group,
  task,
  subject,
  owner,
  me,
  staff,
  mayOwn,
  onOwner,
}: {
  group: Group;
  task: Task;
  subject: string;
  owner: string | null;
  me: string | null;
  staff: readonly string[];
  mayOwn: boolean;
  onOwner: (owner: string | null) => void;
}) {
  const [failed, setFailed] = useState<RowFailure | null>(null);
  const [busy, once] = useOneAtATime();
  const refused = useRowRefusal(failed);
  if (owner !== null || !mayOwn || me === null || !staff.includes(me)) return null;
  const take = () =>
    once(async () => {
      setFailed(null);
      const answer = await tasksApi.setTaskOwner(group, task.id, me);
      if (answer.ok) onOwner(answer.body.owner);
      else setFailed({ code: answer.code, closing: false });
    });
  return (
    <>
      <RowButton icon={ACTION_ICONS.handGrab} busy={busy} onClick={() => void take()}>
        {named(tasks.owner.take, subject)}
      </RowButton>
      {refused !== null && <Refusal inline said={refused} />}
    </>
  );
}

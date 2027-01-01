// Tasks changed together on the Tasks board (./TasksScreen.tsx): taken, assigned, or closed with one reason where all
// are of one group that closes with a reason alone. Each change is the API's own, task by task, with its audit entry;
// those refused stay chosen with why, or, where a task had changed meanwhile, the page is read again and the frame says
// so (docs/decisions/0282-tasks-chosen-together.md).

import { VERBS } from "@maneman/brand/action-icons";
import { ActionBar } from "@maneman/ui/ActionBar";
import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Drawer } from "@maneman/ui/Drawer";
import { Field, TextArea } from "@maneman/ui/Field";
import form from "@maneman/ui/forms.module.css";
import { useAsksFirst } from "@maneman/ui/leave-first";
import { PickList } from "@maneman/ui/PickList";
import { Popover } from "@maneman/ui/Popover";
import { useRefreshPage } from "@maneman/ui/refresh";
import { Refusal } from "@maneman/ui/Refusal";
import { say } from "@maneman/ui/say";
import { SelectionBar } from "@maneman/ui/SelectionBar";
import { useFocusOnMount } from "@maneman/ui/useFocusOnMount";
import { useHeldReads } from "@maneman/ui/useLoad";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { usePressed, type Pressed } from "@maneman/ui/usePressed";
import { isChanged, tables } from "@maneman/ui/words";
import { errorText } from "@maneman/web-kit/refusal";
import { REASON_MAX_CHARS } from "@rules/policy/decision-reasons.ts";
import { useState } from "react";
import { tasks } from "../content.ts";
import { staffName } from "../lib/who.ts";
import styles from "./task-actions.module.css";
import { closableAs, closeWords } from "./task-closing.ts";
import type { Acting } from "./TaskDetail.tsx";
import { keyOf } from "./TaskTable.tsx";
import type { Row } from "./task-views.ts";
import { tasksApi } from "./tasks-api.ts";

const copy = tasks.bulk;

interface Chosen {
  readonly row: Row;
  readonly acting: Acting;
}

/** What one change came to: done, or refused with the API's code. */
type Answered = { readonly ok: true } | { readonly ok: false; readonly code: string };

/**
 * Groups whose row closes with more than a reason, or none, so never together: a guarantee claim asks whether the hair
 * system was at fault (docs/decisions/0273-why-a-hair-system-failed.md), an erasure finished in the CRM closes with no
 * words, and a failed refund closes for its own sum left.
 */
const CLOSED_ALONE: ReadonlySet<string> = new Set([
  ...["fit_guarantee_claim", "erasure_follow_up", "payment_to_refund", "call_not_known"],
]);

/** Each chosen task changed in turn, and what each came to. */
async function eachOf(chosen: readonly Chosen[], change: (one: Chosen) => Promise<Answered>): Promise<Answered[]> {
  const answers: Answered[] = [];
  for (const one of chosen) answers.push(await change(one));
  return answers;
}

/** One task given to someone. */
const ownedBy =
  (owner: string) =>
  async ({ row, acting }: Chosen) => {
    const answer = await tasksApi.setTaskOwner(row.group, row.task.id, owner, acting.owner);
    if (!answer.ok) return answer;
    acting.onOwner(answer.body.owner);
    return { ok: true } as const;
  };

/** One task closed, with why. */
const closedFor =
  (why: string) =>
  async ({ row, acting }: Chosen) => {
    const group = closableAs(row.group);
    if (group === null) return { ok: false, code: "invalid_request" } as const;
    const answer = await tasksApi.closeTask(group, row.task.id, { reason: why });
    if (!answer.ok) return answer;
    acting.onClosed();
    return { ok: true } as const;
  };

/** A run's words: how many done, and for those not, why, as the row's own refusal says it; a changed task first. */
function saidOf(
  answers: readonly Answered[],
  closing: boolean,
): { readonly text: string; readonly why: string | null } {
  const done = answers.filter((answer) => answer.ok).length;
  const refusals = answers.flatMap((answer) => (answer.ok ? [] : [answer]));
  const whys = refusals.map((answer) => errorText(closing ? tasks.close.errors : tasks.owner.errors, answer));
  const why = whys.find(isChanged) ?? whys[0];
  if (why === undefined) return { text: copy.done(done), why: null };
  return { text: copy.partly(done, refusals.length, why), why };
}

/** Whether what a panel chose is on its way, or something chosen beside it is. */
type Sending = Pick<Pressed, "busy" | "settling">;

interface CloseProps extends Sending {
  readonly words: ReturnType<typeof closeWords>;
  readonly count: number;
  /** Why, where none was closed; null once any was. */
  readonly onSend: (why: string) => Promise<string | null>;
  readonly onLeave: () => void;
}

/** The reason, asked about before it is left; the tasks stay chosen where it is, as they do where none was closed. */
function CloseForm({ words, count, busy, settling, onSend, onLeave }: CloseProps) {
  const [reason, setReason] = useState("");
  const [refused, setRefused] = useState<string | null>(null);
  const box = useFocusOnMount<HTMLTextAreaElement>();
  const first = useAsksFirst("changing", busy, false);
  const missing = useMissing({ reason: reason.trim() === "" ? "" : null });
  const send = missing.press(() => {
    // What the bar has on its way ends first; the drawer and its reason wait for it.
    if (busy || settling) return;
    setRefused(null);
    void onSend(reason.trim()).then((said) => {
      if (said === null) onLeave();
      else setRefused(said);
    });
  });
  return (
    <form {...first.listens} onSubmit={send}>
      <Field label={words.label} error={missing.at("reason")}>
        {(control) => (
          <TextArea
            {...control}
            ref={box}
            className={styles.reason}
            disabled={busy}
            maxLength={REASON_MAX_CHARS}
            value={reason}
            onChange={(event) => {
              setReason(event.currentTarget.value);
            }}
          />
        )}
      </Field>
      {refused !== null && <Refusal className={form.error} said={refused} />}
      <ActionBar
        cancel={
          <CancelButton
            disabled={busy}
            onClick={() => {
              first.ask(onLeave);
            }}
          />
        }
      >
        <Button type="submit" variant="primary" busy={busy} settling={settling}>
          {copy.close(count)}
        </Button>
      </ActionBar>
      {first.question}
    </form>
  );
}

/** The right drawer it is asked in, held open until every task is answered. */
const CloseDrawer = (props: CloseProps) => (
  <Drawer title={props.words.open} sub={tables.chosen(props.count)} busy={props.busy} onClose={props.onLeave}>
    <CloseForm {...props} />
  </Drawer>
);

/** One reason for every task chosen, where all are of one group that closes. */
function CloseAll(props: Sending & { chosen: readonly Chosen[]; onSend: CloseProps["onSend"] }) {
  const { chosen, busy, settling, onSend } = props;
  const [isOpen, setIsOpen] = useState(false);
  const [first] = chosen;
  const group = first === undefined ? null : closableAs(first.row.group);
  const one = chosen.every(({ row, acting }) => acting.closable && row.group === first?.row.group);
  if (group === null || !one || CLOSED_ALONE.has(group)) return null;
  const words = closeWords(group);
  return (
    <>
      <Button
        icon={VERBS.done}
        variant="secondary"
        size="control"
        aria-haspopup="dialog"
        busy={busy}
        settling={settling}
        onClick={() => {
          setIsOpen(true);
        }}
      >
        {words.open}
      </Button>
      {isOpen && (
        <CloseDrawer
          {...{ words, onSend, busy, settling, count: chosen.length }}
          onLeave={() => {
            setIsOpen(false);
          }}
        />
      )}
    </>
  );
}

/** Someone to give every task chosen to, of those who have used the console lately: a name is all it takes. */
function AssignAll(
  props: Sending & {
    staff: readonly string[];
    me: string | null;
    onAssign: (email: string) => void;
  },
) {
  return (
    <Popover
      look="field"
      align="start"
      icon={VERBS.assign}
      label={copy.assignTo}
      button={copy.assignTo}
      busy={props.busy}
      settling={props.settling}
    >
      {(close) => (
        <PickList
          label={copy.assignTo}
          items={props.staff.map((email) => ({
            key: email,
            label: email === props.me ? tasks.owner.you(staffName(email)) : staffName(email),
            person: staffName(email),
          }))}
          held={props.busy || props.settling}
          onChoose={props.onAssign}
          onClose={close}
        />
      )}
    </Popover>
  );
}

export function BulkActions({
  rows,
  actingOn,
  onClear,
  onKeep,
}: {
  readonly rows: readonly Row[];
  readonly actingOn: (row: Row) => Acting;
  readonly onClear: () => void;
  /** Only the tasks named left chosen. */
  readonly onKeep: (keys: readonly string[]) => void;
}) {
  const [busy, once] = useOneAtATime();
  const pressed = usePressed(busy);
  const sending = (name: string): Sending => {
    const { busy: own, settling } = pressed(name, () => undefined);
    return { busy: own, settling };
  };
  const holding = useHeldReads();
  const chosen = rows.map((row) => ({ row, acting: actingOn(row) }));
  const refresh = useRefreshPage();
  const { me = null, staff = [] } = chosen[0]?.acting ?? {};
  const ownable = chosen.filter(({ acting }) => acting.mayOwn);
  const takeable = ownable.filter(({ acting }) => me !== null && staff.includes(me) && acting.owner !== me);

  /** Why, where none of those to close was: its drawer says it. */
  const send = async (those: readonly Chosen[], change: (one: Chosen) => Promise<Answered>, closing: boolean) => {
    const answers = await eachOf(those, change);
    const { text, why } = saidOf(answers, closing);
    if (closing && why !== null && !answers.some(({ ok }) => ok)) return why;
    if (why === null) onClear();
    // Only those refused stay chosen, to try again: one done is not sent twice.
    else onKeep(those.flatMap((one, at) => (answers[at]?.ok === true ? [] : [keyOf(one.row)])));
    // Where a task had changed meanwhile the page is read again, as a row's own refusal reads it, and the frame says the
    // run's words above it, the counts with them.
    if (why !== null && isChanged(why)) refresh(text);
    else say({ words: text, tone: why === null ? "done" : "failed" });
    return null;
  };
  const run = async (those: readonly Chosen[], change: (one: Chosen) => Promise<Answered>, closing = false) => {
    let said: string | null = null;
    await once(() =>
      holding(async () => {
        said = await send(those, change, closing);
      }),
    );
    return said;
  };

  if (rows.length === 0) return null;
  return (
    <SelectionBar count={rows.length} onClear={onClear}>
      {takeable.length > 0 && me !== null && (
        <Button
          icon={VERBS.take}
          variant="secondary"
          size="control"
          {...pressed("take", () => void run(takeable, ownedBy(me)))}
        >
          {copy.take(takeable.length)}
        </Button>
      )}
      {ownable.length > 0 && staff.length > 0 && (
        <AssignAll
          staff={staff}
          me={me}
          {...sending("assign")}
          onAssign={(email) => {
            pressed("assign", () => void run(ownable, ownedBy(email))).onClick();
          }}
        />
      )}
      <CloseAll
        chosen={chosen}
        {...sending("close")}
        onSend={(why) =>
          new Promise((answered) => {
            pressed("close", () => void run(chosen, closedFor(why), true).then(answered)).onClick();
          })
        }
      />
    </SelectionBar>
  );
}

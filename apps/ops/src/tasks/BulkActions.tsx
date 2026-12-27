// Tasks changed together on the Tasks board (./TasksScreen.tsx): taken, assigned, or closed with one reason where all
// are of one group that closes with a reason alone. Each change is the API's own, task by task, with its audit entry;
// those refused stay chosen with why, or, where a task had changed meanwhile, the page is read again and the frame says
// so (docs/decisions/0282-tasks-chosen-together.md).

import { VERBS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { Field, TextInput } from "@maneman/ui/Field";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { describedBy } from "@maneman/ui/Missing";
import { PickList } from "@maneman/ui/PickList";
import { Popover } from "@maneman/ui/Popover";
import { useRefreshPage } from "@maneman/ui/refresh";
import { SelectionBar } from "@maneman/ui/SelectionBar";
import { useHeldReads } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { usePressed, type Pressed } from "@maneman/ui/usePressed";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { isChanged } from "@maneman/ui/words";
import { errorText } from "@maneman/web-kit/refusal";
import { REASON_MAX_CHARS } from "@rules/policy/decision-reasons.ts";
import { useEffect, useState } from "react";
import { tasks } from "../content.ts";
import { staffName } from "../lib/who.ts";
import { closableAs, closeWords } from "./task-closing.ts";
import type { Acting } from "./TaskDetail.tsx";
import { keyOf } from "./TaskTable.tsx";
import type { Row } from "./task-views.ts";
import { tasksApi } from "./tasks-api.ts";
import styles from "./task-actions.module.css";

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
const CLOSED_ALONE: ReadonlySet<string> = new Set(["fit_guarantee_claim", "erasure_follow_up", "payment_to_refund"]);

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
    const answer = await tasksApi.setTaskOwner(row.group, row.task.id, owner);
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
interface Said {
  readonly text: string;
  readonly why: string | null;
  /** The rows chosen it left, by key: the words go once the choice is another. */
  readonly after: string;
}

function saidOf(answers: readonly Answered[], closing: boolean, after: string): Said {
  const done = answers.filter((answer) => answer.ok).length;
  const refusals = answers.flatMap((answer) => (answer.ok ? [] : [answer]));
  const refused = refusals.find((answer) => answer.code === "not_found") ?? refusals[0];
  if (refused === undefined) return { text: copy.done(done), why: null, after };
  const why = errorText(closing ? tasks.close.errors : tasks.owner.errors, refused);
  return { text: copy.partly(done, refusals.length, why), why, after };
}

const signatureOf = (chosen: readonly Chosen[]) => chosen.map(({ row }) => keyOf(row)).join(",");

/**
 * The last run's words, kept while the rows chosen are those it left. Where a task had changed meanwhile, the page is
 * read again, as a row's own refusal reads it, and the frame says the run's words above it, the counts with them.
 */
function useSaid(signature: string) {
  const [said, setSaid] = useState<Said | null>(null);
  const refresh = useRefreshPage();
  useEffect(() => {
    if (said !== null && said.after !== signature) setSaid(null);
  }, [said, signature]);
  const say = (next: Said) => {
    if (next.why !== null && isChanged(next.why)) refresh(next.text);
    else setSaid(next);
  };
  return [said, say] as const;
}

/** Whether what a panel chose is on its way, or something chosen beside it is. */
type Sending = Pick<Pressed, "busy" | "settling">;

/** One reason for every task chosen, where all are of one group that closes: asked for in the panel Close opens. */
function CloseAll({
  chosen,
  busy,
  settling,
  onClose,
}: Sending & {
  chosen: readonly Chosen[];
  onClose: (why: string) => void;
}) {
  const [reason, setReason] = useState("");
  const [first] = chosen;
  const group = first === undefined ? null : closableAs(first.row.group);
  const one = chosen.every(({ row, acting }) => acting.closable && row.group === first?.row.group);
  if (group === null || !one || CLOSED_ALONE.has(group)) return null;
  const words = closeWords(group);
  const waiting = reason.trim() === "";
  const held = busy || settling;
  return (
    <Popover
      look="field"
      align="start"
      icon={VERBS.done}
      label={words.open}
      button={words.open}
      busy={busy}
      settling={settling}
    >
      {(close) => (
        <form
          className={styles.closeAll}
          onSubmit={(event) => {
            event.preventDefault();
            // What the bar has on its way ends first; the panel and its reason wait for it.
            if (waiting || held) return;
            close();
            onClose(reason.trim());
          }}
        >
          <Field label={words.label}>
            {(control) => (
              <TextInput
                {...control}
                // The panel opens to be typed in.
                autoFocus
                maxLength={REASON_MAX_CHARS}
                value={reason}
                onChange={(event) => {
                  setReason(event.currentTarget.value);
                }}
              />
            )}
          </Field>
          <Button
            type="submit"
            variant="primary"
            disabled={waiting}
            settling={held}
            aria-describedby={describedBy("close-chosen-why", waiting)}
          >
            {copy.close(chosen.length)}
          </Button>
          {waiting && <VisuallyHidden id="close-chosen-why">{copy.whyFirst}</VisuallyHidden>}
        </form>
      )}
    </Popover>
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
  const [said, setSaid] = useSaid(signatureOf(chosen));
  const { me = null, staff = [] } = chosen[0]?.acting ?? {};
  const ownable = chosen.filter(({ acting }) => acting.mayOwn);
  const takeable = ownable.filter(({ acting }) => me !== null && staff.includes(me) && acting.owner !== me);

  const send = async (those: readonly Chosen[], change: (one: Chosen) => Promise<Answered>, closing: boolean) => {
    const answers = await eachOf(those, change);
    if (answers.every((answer) => answer.ok)) {
      setSaid(saidOf(answers, closing, ""));
      onClear();
      return;
    }
    // Only those refused stay chosen, to try again: one done is not sent twice, and one that left the view under
    // Unassigned or Mine takes nothing of the words with it.
    const refused = those.flatMap((one, at) => (answers[at]?.ok === true ? [] : [keyOf(one.row)]));
    onKeep(refused);
    setSaid(saidOf(answers, closing, refused.join(",")));
  };
  const run = (those: readonly Chosen[], change: (one: Chosen) => Promise<Answered>, closing = false) =>
    once(() => holding(() => send(those, change, closing)));

  return (
    <>
      {rows.length > 0 && (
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
            onClose={(why) => {
              pressed("close", () => void run(chosen, closedFor(why), true)).onClick();
            }}
          />
        </SelectionBar>
      )}
      {said !== null && <InlineMessage tone={said.why === null ? "saved" : "error"}>{said.text}</InlineMessage>}
    </>
  );
}

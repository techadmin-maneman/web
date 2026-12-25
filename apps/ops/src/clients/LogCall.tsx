// A call with a client, logged from the head of their page (docs/decisions/0434-task-exits.md), as a lead's contact is
// (../leads/LogContact.tsx): what came of it, a note, and, once they were spoken to, the call tasks it dealt with.

import { VERBS } from "@maneman/brand/action-icons";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Button } from "@maneman/ui/Button";
import { Checkbox, ChoiceGroup, Field, Radio, TextArea } from "@maneman/ui/Field";
import { Drawer } from "@maneman/ui/Drawer";
import form from "@maneman/ui/forms.module.css";
import { Refused } from "@maneman/ui/Refusal";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { Toast } from "@maneman/ui/Toast";
import { useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { boxError, type Failure } from "@maneman/web-kit/refusal";
import { CALL_OUTCOMES, CONTACT_NOTE_MAX } from "@rules/policy/leads.ts";
import { CALL_TASK_GROUPS } from "@rules/policy/tasks.ts";
import { useCallback, useId, useState } from "react";
import type { Tasks } from "../api.ts";
import { clients, tasks as taskCopy } from "../content.ts";
import { leads } from "../content/leads.ts";
import { taskNeed, useAccess } from "../lib/access.ts";
import { useCity } from "../lib/city.ts";
import { readTasks } from "../lib/waiting.ts";
import { clientsApi, type ClientCall } from "./clients-api.ts";

const copy = leads.log;
const words = clients.logCall;

type Kind = (typeof CALL_TASK_GROUPS)[number];
type Outcome = ClientCall["outcome"];

/** The kinds of call task open for them that the caller may close, each with its tasks: one tick closes a kind's all. */
function useCallTasks(clientId: string) {
  const access = useAccess();
  const load = useCallback(() => clientsApi.clientTasks(clientId), [clientId]);
  const [loaded, retry] = useLoad(load);
  const board: Tasks | null = valueOfLoad(loaded);
  const kinds = CALL_TASK_GROUPS.flatMap((group) => {
    const tasks = board?.groups.find((each) => each.group === group)?.tasks ?? [];
    return tasks.length > 0 && access.reaches(taskNeed(group, "act"))
      ? [{ group, ids: tasks.map(({ id }) => id) }]
      : [];
  });
  return { kinds, retry, failed: loaded.state === "failed" ? loaded : null, reading: loaded.state === "loading" };
}
type CallTasks = ReturnType<typeof useCallTasks>;

function TasksClosed(props: {
  tasks: CallTasks;
  ticked: readonly Kind[];
  busy: boolean;
  onTicked: (ticked: readonly Kind[]) => void;
}) {
  const { tasks, ticked, busy, onTicked } = props;
  if (tasks.failed !== null) return <PanelFailed onRetry={tasks.retry} requestId={tasks.failed.requestId} />;
  if (tasks.reading) return <PanelLoading />;
  if (tasks.kinds.length === 0) return null;
  return (
    <ChoiceGroup legend={words.closes} className={form.wide} disabled={busy}>
      {tasks.kinds.map(({ group }) => (
        <Checkbox
          key={group}
          label={taskCopy.groups[group]}
          checked={ticked.includes(group)}
          disabled={busy}
          onChange={(event) => {
            onTicked(event.target.checked ? [...ticked, group] : ticked.filter((each) => each !== group));
          }}
        />
      ))}
    </ChoiceGroup>
  );
}

function Outcomes(props: {
  chosen: Outcome | null;
  busy: boolean;
  error: string | null;
  onChosen: (outcome: Outcome) => void;
}) {
  return (
    <ChoiceGroup legend={copy.what} className={form.wide} error={props.error}>
      {CALL_OUTCOMES.map((each) => (
        <Radio
          key={each}
          name="outcome"
          label={copy.outcomes[each]}
          checked={props.chosen === each}
          disabled={props.busy}
          onChange={() => {
            props.onChosen(each);
          }}
        />
      ))}
    </ChoiceGroup>
  );
}

function CallDrawer(props: { clientId: string; name: string; onSaved: () => void; onClose: () => void }) {
  const { clientId, name } = props;
  const id = useId();
  const tasks = useCallTasks(clientId);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [note, setNote] = useState("");
  const [chosen, setChosen] = useState<readonly Kind[] | null>(null);
  const [failed, setFailed] = useState<Failure | null>(null);
  const [busy, once] = useOneAtATime();
  const [only] = tasks.kinds;
  // One open task comes ticked; of several, whoever called says which.
  const ticked = chosen ?? (tasks.kinds.length === 1 && only !== undefined ? [only.group] : []);
  const spoke = outcome === "spoke";
  const missing = useMissing({ outcome: outcome === null ? "" : null });
  const save = () =>
    once(async () => {
      if (outcome === null) return;
      setFailed(null);
      const written = note.trim();
      const closed = spoke ? tasks.kinds.filter(({ group }) => ticked.includes(group)) : [];
      const answer = await clientsApi.logCall(clientId, {
        outcome,
        ...(written === "" ? {} : { note: written }),
        tasks: closed.flatMap(({ group, ids }) => ids.map((task) => ({ group, id: task }))),
      });
      if (answer.ok) props.onSaved();
      else setFailed(answer);
    });
  return (
    <Drawer
      title={words.title(name)}
      busy={busy}
      onClose={props.onClose}
      foot={
        <>
          <CancelButton />
          <Button
            type="submit"
            variant="primary"
            form={id}
            busy={busy}
            busyLabel={copy.saving}
            // Until the tasks it may close are read.
            disabled={spoke && tasks.reading}
          >
            {copy.save}
          </Button>
        </>
      }
    >
      <form id={id} noValidate onSubmit={missing.press(save)}>
        <div className={form.fields}>
          <Outcomes chosen={outcome} busy={busy} error={missing.at("outcome")} onChosen={setOutcome} />
          {spoke && <TasksClosed tasks={tasks} ticked={ticked} busy={busy} onTicked={setChosen} />}
          <Field label={copy.note} className={form.wide} error={boxError(copy.errors, failed, "note")}>
            {(control) => (
              <TextArea
                {...control}
                rows={3}
                maxLength={CONTACT_NOTE_MAX}
                value={note}
                disabled={busy}
                onChange={(event) => {
                  setNote(event.target.value);
                }}
              />
            )}
          </Field>
        </div>
        <Refused failed={failed} errors={copy.errors} boxes={["note"]} />
      </form>
    </Drawer>
  );
}

/** Log a call, beside Call at the head of a client's page, for whoever may. */
export function LogCall({ clientId, name, onLogged }: { clientId: string; name: string; onLogged: () => void }) {
  const [open, setOpen] = useState(false);
  const [logged, setLogged] = useState(0);
  const { city } = useCity();
  if (!useAccess().mayCall("POST /api/clients/{id}/calls")) return null;
  return (
    <>
      <Button
        icon={VERBS.logCall}
        variant="secondary"
        onClick={() => {
          setOpen(true);
        }}
      >
        {words.open}
      </Button>
      {logged > 0 && <Toast key={logged}>{words.saved}</Toast>}
      {open && (
        <CallDrawer
          clientId={clientId}
          name={name}
          onSaved={() => {
            setOpen(false);
            setLogged((times) => times + 1);
            onLogged();
            // The menu counts what the call closed.
            void readTasks(city);
          }}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

// One count task (docs/decisions/0185-cycle-counts.md): counted blind, item by item, in SKUs and what is loose of an
// open one; what differed counted again; and a recount that still differs signed off by a manager, who alone sees what
// the ledger held.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { Toast } from "@maneman/ui/Toast";
import type { Success } from "@maneman/web-kit/api";
import { pluralOf } from "@maneman/web-kit/figures";
import { Button } from "@maneman/ui/Button";
import { classes } from "@maneman/ui/classes";
import { Field, Fieldset, TextInput } from "@maneman/ui/Field";
import { Note } from "@maneman/ui/Note";
import { columnWidth, FIGURE, Table } from "@maneman/ui/Table";
import { useLoad } from "@maneman/ui/useLoad";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { errorText, type Failure } from "@maneman/web-kit/refusal";
import { useCallback, useState } from "react";
import type { paths } from "../api-schema.ts";
import form from "@maneman/ui/forms.module.css";
import { counts as copy } from "../content/counts.ts";
import { stock } from "../content/stock.ts";
import { useAccess } from "../lib/access.ts";
import { notWhole } from "../lib/whole.ts";
import { useSaid } from "../lib/said.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { PieceScans } from "../stock/index.ts";
import { Refusal } from "@maneman/ui/Refusal";
import { RowHead } from "@maneman/ui/RowHead";
import { FormActions } from "@maneman/ui/FormActions";
import { countsApi } from "./counts-api.ts";
import styles from "./counts.module.css";
import { WholeWords } from "@maneman/ui/WholeWords";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";

type Task = Success<paths["/api/count-tasks/{id}"]["get"]>;

type Item = Task["items"][number];

/** What was typed and scanned for one item. */
interface Found {
  /** How many SKUs; of a labelled item, how many pieces with no label. */
  readonly figure: string;
  /** What is in an open SKU, in the item's unit. */
  readonly loose: string;
  readonly labels: readonly string[];
}

const NOT_FOUND: Found = { figure: "", loose: "", labels: [] };

/** Whether an item is counted: a whole figure in either box, or none in a labelled item's, all of its labels scanned. */
function counted(item: Item, found: Found): boolean {
  const typed = [found.figure, found.loose].filter((figure) => figure.trim() !== "");
  return (item.labelled || typed.length > 0) && typed.every((figure) => notWhole(figure) === null);
}

/** What one item's line sends: its figure, and the labels scanned where the place holds it under labels. */
function lineOf(item: Item, found: Found) {
  const { consumable_code } = item;
  if (!item.labelled) return { consumable_code, counted: Number(found.figure) * item.sku_size + Number(found.loose) };
  return { consumable_code, counted: found.labels.length + Number(found.figure), labels: [...found.labels] };
}

type Answer =
  | { readonly ok: true; readonly body: Task }
  | { readonly ok: false; readonly code: string; readonly fields: readonly string[] };

/** The step's note and button: a recount, a count, or a place that has since run out, which closes as counted. */
function stepWords(recount: boolean, items: number): { readonly note: string; readonly save: string } {
  if (recount) return { note: copy.recountNote, save: copy.saveRecount };
  if (items === 0) return { note: copy.nothingHere, save: copy.closeEmpty };
  return { note: copy.countNote, save: copy.saveCount };
}

function Figure(props: { readonly label: string; readonly value: string; readonly onChange: (text: string) => void }) {
  return (
    <Field label={props.label} className={form.field} error={notWhole(props.value)}>
      {(control) => (
        <TextInput
          {...control}
          width="figure"
          inputMode="numeric"
          value={props.value}
          onChange={(event) => {
            props.onChange(event.target.value);
          }}
        />
      )}
    </Field>
  );
}

/** One item's boxes: its labels to scan, or its SKUs and what is loose. */
function ItemCount({ item, found, onFound }: { item: Item; found: Found; onFound: (found: Found) => void }) {
  const figure = (label: string) => (
    <Figure
      label={label}
      value={found.figure}
      onChange={(text) => {
        onFound({ ...found, figure: text });
      }}
    />
  );
  if (item.labelled) {
    return (
      <div className={form.group}>
        <Note>{copy.scanEach(item.name)}</Note>
        <PieceScans
          units={found.labels}
          onUnits={(labels) => {
            onFound({ ...found, labels });
          }}
        />
        {figure(copy.unlabelled(item.name))}
      </div>
    );
  }
  if (item.sku_size === 1) return <div className={form.group}>{figure(copy.counted(item.name))}</div>;
  return (
    <div className={form.group}>
      {figure(stock.record.inUnit(copy.counted(item.name), pluralOf(item.sku)))}
      <Figure
        label={stock.record.inUnit(copy.loose(item.name), pluralOf(item.unit))}
        value={found.loose}
        onChange={(loose) => {
          onFound({ ...found, loose });
        }}
      />
    </div>
  );
}

interface StepProps {
  readonly task: Task;
  /** As it is sent: what an earlier try was refused for goes. */
  readonly onSend: () => void;
  readonly onAnswer: (answer: Answer, said: (waiting: number) => string) => void;
}

/** Each item's boxes, blind: the figure typed, never the ledger's. */
function Counting({ task, onSend, onAnswer }: StepProps) {
  const recount = task.task.state === "recount";
  const items = task.items.filter((item) => item.state === (recount ? "recount" : "to_count"));
  const [found, setFound] = useState<Readonly<Record<string, Found>>>({});
  const foundOf = (item: Item) => found[item.consumable_code] ?? NOT_FOUND;
  const ready = items.every((item) => counted(item, foundOf(item)));
  const [busy, once] = useOneAtATime();
  const save = async () => {
    onSend();
    const body = { lines: items.map((item) => lineOf(item, foundOf(item))) };
    const answer = recount
      ? await countsApi.askRecount(task.task.id, body)
      : await countsApi.recordCounts(task.task.id, body);
    onAnswer(answer, recount ? copy.recountSaid : copy.countSaid);
  };
  const words = stepWords(recount, items.length);
  return (
    <div className={form.group}>
      <Note>{words.note}</Note>
      <Fieldset legend={task.task.place} legendLook="hidden" disabled={busy}>
        {items.map((item) => (
          <ItemCount
            key={item.consumable_code}
            item={item}
            found={foundOf(item)}
            onFound={(now) => {
              setFound((was) => ({ ...was, [item.consumable_code]: now }));
            }}
          />
        ))}
      </Fieldset>
      <FormActions>
        <Button
          icon={ACTION_ICONS.check}
          variant="primary"
          size="small"
          busy={busy}
          disabled={!ready}
          onClick={() => void once(save)}
        >
          {words.save}
        </Button>
      </FormActions>
    </div>
  );
}

/** What the ledger held beside both counts, and the sign-off with why: for a manager. */
function SignOff({ task, onSend, onAnswer }: StepProps) {
  const load = useCallback(() => countsApi.differences(task.task.id), [task.task.id]);
  const [loaded, retry] = useLoad(load);
  const [note, setNote] = useState("");
  const [busy, once] = useOneAtATime();
  const signOff = async () => {
    onSend();
    const answer = await countsApi.signOff(task.task.id, note.trim());
    onAnswer(answer, () => copy.signedSaid);
  };
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  return (
    <div className={form.group}>
      <Table>
        <thead>
          <tr>
            {copy.differencesColumns.map((column, at) => (
              <th key={column} scope="col" className={at === 0 ? undefined : columnWidth("count")}>
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {loaded.value.lines.map((line) => (
            <tr key={line.consumable_code}>
              <RowHead>
                <WholeWords text={keptWhole(line.name)} />
              </RowHead>
              <td className={FIGURE}>{stock.held(line.held, line)}</td>
              <td className={FIGURE}>{stock.held(line.counted, line)}</td>
              <td className={FIGURE}>{line.recounted === null ? "" : stock.held(line.recounted, line)}</td>
            </tr>
          ))}
        </tbody>
      </Table>
      {loaded.value.lines.map(
        (line) =>
          (line.missing_labels.length > 0 || line.unknown_labels.length > 0) && (
            <Note key={line.consumable_code}>
              {keptWhole(line.name)}:{" "}
              {line.missing_labels.length > 0 && <WholeWords text={copy.notScanned(line.missing_labels)} />}{" "}
              {line.unknown_labels.length > 0 && <WholeWords text={copy.notHeld(line.unknown_labels)} />}
            </Note>
          ),
      )}
      <Field label={copy.why} className={classes(form.field, styles.why)}>
        {(control) => (
          <TextInput
            {...control}
            maxLength={200}
            value={note}
            disabled={busy}
            onChange={(event) => {
              setNote(event.target.value);
            }}
          />
        )}
      </Field>
      <FormActions>
        <Button
          icon={ACTION_ICONS.circleCheck}
          variant="primary"
          size="small"
          busy={busy}
          disabled={note.trim() === ""}
          onClick={() => void once(signOff)}
        >
          {copy.signOff}
        </Button>
      </FormActions>
    </div>
  );
}

function Step({ task, onSend, onAnswer }: StepProps) {
  const access = useAccess();
  const { state } = task.task;
  if (state === "done") return <Note>{copy.done}</Note>;
  if (state === "sign_off") {
    if (!access.mayCall("POST /api/count-tasks/{id}/sign-off")) return <Note>{copy.waiting}</Note>;
    return <SignOff task={task} onSend={onSend} onAnswer={onAnswer} />;
  }
  if (!access.mayCall("POST /api/count-tasks/{id}/counts")) return null;
  return <Counting key={state} task={task} onSend={onSend} onAnswer={onAnswer} />;
}

/** What a task counts: its one item, or its class. */
export const whatOf = (task: Task["task"]): string => task.item?.name ?? copy.classItems[task.count_class];

export function CountTaskPanel({
  id,
  panelId,
  onChanged,
  onClose,
}: {
  id: string;
  panelId: string;
  onChanged: () => void;
  onClose: () => void;
}) {
  const load = useCallback(() => countsApi.countTask(id), [id]);
  const [loaded, retry] = useLoad(load);
  const [task, setTask] = useState<Task | null>(null);
  const [said, say] = useSaid();
  const [failure, setFailure] = useState<Failure | null>(null);
  const current = task ?? (loaded.state === "loaded" ? loaded.value : null);
  const answered = (answer: Answer, words: (waiting: number) => string) => {
    if (!answer.ok) {
      setFailure({ code: answer.code, fields: answer.fields });
      return;
    }
    setTask(answer.body);
    say(words(answer.body.items.filter((item) => item.state !== "settled").length));
    onChanged();
  };
  if (current === null) {
    return loaded.state === "failed" ? <PanelFailed onRetry={retry} requestId={loaded.requestId} /> : <PanelLoading />;
  }
  return (
    <FormDrawer title={copy.heading(current.task.place, whatOf(current.task))} onClose={onClose}>
      <div id={panelId}>
        <Step
          task={current}
          onSend={() => {
            setFailure(null);
          }}
          onAnswer={answered}
        />
        {current.items.map(
          (item) =>
            item.unknown_labels.length > 0 && (
              <Note key={item.consumable_code}>
                {keptWhole(item.name)}: <WholeWords text={copy.notHeld(item.unknown_labels)} />
              </Note>
            ),
        )}
        {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
        {failure !== null && <Refusal className={form.error} said={errorText(copy.errors, failure)} />}
      </div>
    </FormDrawer>
  );
}

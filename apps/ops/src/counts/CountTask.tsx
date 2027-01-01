// One count task (docs/decisions/0185-cycle-counts.md): counted blind, item by item, in SKUs and what is loose of an
// open one; what differed counted again; and a recount that still differs signed off by a manager, who alone sees what
// the ledger held, and what each difference is worth if they may read costs.

import { CancelButton } from "@maneman/ui/CancelButton";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { Drawer } from "@maneman/ui/Drawer";
import { Toast } from "@maneman/ui/Toast";
import { roundRupeesChange } from "@maneman/web-kit/money";
import type { Success } from "@maneman/web-kit/api";
import { inSkus, pluralOf, sumOf } from "@maneman/web-kit/figures";
import { Button } from "@maneman/ui/Button";
import { classes } from "@maneman/ui/classes";
import { Field, Fieldset, TextInput } from "@maneman/ui/Field";
import { Note } from "@maneman/ui/Note";
import { NoValue } from "@maneman/ui/NoValue";
import { CellDetail, FIGURE, RowHead, Table, TableScroll } from "@maneman/ui/Table";
import { SortHeads, TableTotal } from "@maneman/ui/TableTools";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { useLoad } from "@maneman/ui/useLoad";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { errorText } from "@maneman/web-kit/refusal";
import { useCallback, useId, useState } from "react";
import type { Answer } from "../api.ts";
import type { paths } from "../api-schema.ts";
import { typeLook } from "@maneman/ui/type";
import form from "@maneman/ui/forms.module.css";
import { counts as copy } from "../content/counts.ts";
import { stock } from "../content/stock.ts";
import { useAccess } from "../lib/access.ts";
import { useAsk, useUnsure } from "../lib/ask.ts";
import { notWhole } from "../lib/whole.ts";
import { useSaid } from "../lib/said.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { PieceScans, useCosts, type Costs } from "../stock/index.ts";
import { Refused } from "@maneman/ui/Refusal";
import { ActionBar } from "@maneman/ui/ActionBar";
import { countsApi } from "./counts-api.ts";
import styles from "./counts.module.css";
import { WholeWords } from "@maneman/ui/WholeWords";
import { useMissing } from "@maneman/ui/useMissing";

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

/** Whether anything was typed or scanned for an item: a labelled one untouched may be saved, but nobody counted it yet. */
const touched = ({ figure, loose, labels }: Found): boolean =>
  labels.length > 0 || figure.trim() !== "" || loose.trim() !== "";

/** The step's button and its question, and a note over a recount or a place that has since run out, which closes as counted. */
function stepWords(recount: boolean, items: number): { readonly note: string | null; readonly act: Act } {
  if (recount) return { note: copy.recountNote, act: "saveRecount" };
  if (items === 0) return { note: copy.nothingHere, act: "closeEmpty" };
  return { note: null, act: "saveCount" };
}

function Figure(props: {
  readonly label: string;
  readonly value: string;
  /** Left empty where a figure is needed. */
  readonly missing?: boolean;
  readonly onChange: (text: string) => void;
}) {
  return (
    <Field
      label={props.label}
      className={form.field}
      error={notWhole(props.value) ?? (props.missing === true ? "" : null)}
    >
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

/** One item's boxes, under its name: its labels to scan, or its SKUs and what is loose. */
function ItemCount(props: { item: Item; found: Found; pressed: boolean; onFound: (found: Found) => void }) {
  const { item, found, onFound } = props;
  const figure = (label: string) => (
    <Figure
      label={label}
      value={found.figure}
      missing={props.pressed && !item.labelled && !touched(found)}
      onChange={(text) => {
        onFound({ ...found, figure: text });
      }}
    />
  );
  return (
    <div className={form.group}>
      <Fieldset legend={keptWhole(item.name)} legendLook="title">
        {item.labelled && (
          <div className={styles.scans}>
            <PieceScans
              units={found.labels}
              onUnits={(labels) => {
                onFound({ ...found, labels });
              }}
            />
          </div>
        )}
        <div className={form.fields}>
          {figure(item.labelled ? copy.unlabelled : copy.inSkus(item))}
          {!item.labelled && item.sku_size > 1 && (
            <Figure
              label={stock.record.inUnit(copy.loose, pluralOf(item.unit))}
              value={found.loose}
              onChange={(loose) => {
                onFound({ ...found, loose });
              }}
            />
          )}
        </div>
      </Fieldset>
    </div>
  );
}

type Act = keyof typeof copy.asked;

interface StepProps {
  readonly task: Task;
  /** What the step's act came to, and what is said of it. */
  readonly onDone: (task: Task, said: (waiting: number) => string) => void;
}

/** A step's act, asked at its foot: its boxes are held once its answer is lost, as only the same may go again. */
function useAsked(props: {
  readonly act: Act;
  readonly send: () => Promise<Answer<Task>>;
  readonly onDone: (task: Task) => void;
}) {
  const { asking, ask, close } = useAsk();
  const { unsure, lost, heard } = useUnsure(asking);
  const yes = async () => {
    const answer = await heard(props.send());
    if (!answer.ok) return errorText(copy.errors, answer);
    close();
    props.onDone(answer.body);
    return null;
  };
  const question = (
    <>
      <Refused errors={copy.errors} failed={lost} />
      {asking && (
        <ConfirmSheet act="stock.count" yes={copy[props.act]} title={copy.asked[props.act]} onYes={yes} onNo={close} />
      )}
    </>
  );
  return { ask, unsure, question };
}

/** Each item's boxes, blind: the figure typed, never the ledger's. */
function Counting({ task, onDone }: StepProps) {
  const recount = task.task.state === "recount";
  const items = task.items.filter((item) => item.state === (recount ? "recount" : "to_count"));
  const [found, setFound] = useState<Readonly<Record<string, Found>>>({});
  const foundOf = (item: Item) => found[item.consumable_code] ?? NOT_FOUND;
  const missing = useMissing({ items: items.every((item) => counted(item, foundOf(item))) ? null : "" });
  const done = items.filter((item) => counted(item, foundOf(item)) && touched(foundOf(item))).length;
  const words = stepWords(recount, items.length);
  const { ask, unsure, question } = useAsked({
    act: words.act,
    send: () => {
      const body = { lines: items.map((item) => lineOf(item, foundOf(item))) };
      return recount ? countsApi.askRecount(task.task.id, body) : countsApi.recordCounts(task.task.id, body);
    },
    onDone: (after) => {
      onDone(after, recount ? copy.recountSaid : copy.countSaid);
    },
  });
  return (
    <div className={form.group}>
      {words.note !== null && <Note>{words.note}</Note>}
      <Fieldset legend={task.task.place} legendLook="hidden" disabled={unsure}>
        {items.map((item) => (
          <ItemCount
            key={item.consumable_code}
            item={item}
            found={foundOf(item)}
            pressed={missing.at("items") !== null}
            onFound={(now) => {
              setFound((was) => ({ ...was, [item.consumable_code]: now }));
            }}
          />
        ))}
      </Fieldset>
      {items.length > 0 && <p className={typeLook("secondary", form.set)}>{copy.progress(done, items.length)}</p>}
      {question}
      <ActionBar cancel={<CancelButton />}>
        <Button variant="primary" onClick={missing.press(ask)}>
          {copy[words.act]}
        </Button>
      </ActionBar>
    </div>
  );
}

type Line = Success<paths["/api/count-tasks/{id}/differences"]["get"]>["lines"][number];

/** The latest count: the recount, where it was counted again. */
const latestOf = (line: Line): number => line.recounted ?? line.counted;
const differenceOf = (line: Line): number => latestOf(line) - line.held;

/** "−1 bottle", "+50 pieces", or "0". */
function differenceWords(line: Line): string {
  const by = differenceOf(line);
  return by === 0 ? "0" : copy.signed(by, inSkus(Math.abs(by), line));
}

const signedRupees = (paise: number): string => keptWhole(roundRupeesChange(paise));

/** What a difference is worth at cost, in words: blank while the costs are read, null where they cannot be. */
function valueWords(costs: Costs, lines: readonly Line[]): string | null {
  if (costs === null || costs === "failed") return null;
  if (costs === "unread") return "";
  return signedRupees(sumOf(lines, (line) => differenceOf(line) * (costs.at.get(line.consumable_code) ?? 0)));
}

/** One line's, its room kept while the costs load. */
const lineValue = (costs: Costs, line: Line): string | null =>
  costs === "unread" ? "\u00a0" : valueWords(costs, [line]);

function columnsFor(costs: Costs): readonly Column<Line>[] {
  const heads = copy.differencesColumns;
  const total = (lines: readonly Line[]) => valueWords(costs, lines) ?? "";
  return [
    { label: heads.item, sort: (line) => line.name },
    { label: heads.held, sort: (line) => line.held, figure: true, width: "count" },
    { label: heads.counted, sort: latestOf, figure: true, width: "count" },
    {
      label: heads.difference,
      sort: differenceOf,
      figure: true,
      width: "count",
      ...(costs === null || costs === "failed" ? {} : { total }),
    },
  ];
}

/** What a line says was held, counted last, and the difference, each figure kept with its unit. */
const amountsOf = (line: Line) =>
  [stock.held(line.held, line), stock.held(latestOf(line), line), differenceWords(line)].map(keptWhole);

/** How the amounts are drawn: on one line, or, where two columns hold two units, after the plus: "12 boxes + / 40 pieces". */
function amountLook(lines: readonly Line[]) {
  const inTwo = (column: number) => lines.some((line) => amountsOf(line)[column]?.includes(" + "));
  return [0, 1, 2].filter(inTwo).length > 1 ? classes(FIGURE, styles.amount) : FIGURE;
}

/** Each line that differed: what was held, the latest count, and how far apart, with its worth where costs are read. */
function Differences({ lines, titleId }: { readonly lines: readonly Line[]; readonly titleId: string }) {
  const costs = useCosts();
  const view = useTableView(lines, columnsFor(costs));
  const amount = amountLook(lines);
  return (
    <TableScroll labelledBy={titleId}>
      <Table>
        <thead>
          <tr>
            <SortHeads view={view} />
          </tr>
        </thead>
        <tbody>
          {view.shown.map((line) => {
            const [held, counted, difference] = amountsOf(line);
            const first = copy.firstCount(keptWhole(stock.held(line.counted, line)));
            return (
              <tr key={line.consumable_code}>
                <RowHead meta={latestOf(line) === line.counted ? undefined : first}>
                  <WholeWords text={keptWhole(line.name)} />
                </RowHead>
                <td className={amount}>{held}</td>
                <td className={amount}>{counted}</td>
                <td className={amount}>
                  {difference}
                  {costs !== null && (
                    <CellDetail>{costs === "failed" ? <NoValue /> : lineValue(costs, line)}</CellDetail>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
        <TableTotal view={view} />
      </Table>
    </TableScroll>
  );
}

/** What the ledger held beside what was counted, and the sign-off with why: for a manager. */
function SignOff({ task, titleId, onDone }: StepProps & { readonly titleId: string }) {
  const load = useCallback(() => countsApi.differences(task.task.id), [task.task.id]);
  const [loaded, retry] = useLoad(load);
  const [note, setNote] = useState("");
  const missing = useMissing({ why: note.trim() === "" ? "" : null });
  const { ask, unsure, question } = useAsked({
    act: "signOff",
    send: () => countsApi.signOff(task.task.id, note.trim()),
    onDone: (after) => {
      onDone(after, () => copy.signedSaid);
    },
  });
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  return (
    <div className={form.group}>
      <Differences lines={loaded.value.lines} titleId={titleId} />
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
      <Field label={copy.why} className={classes(form.field, styles.why)} error={missing.at("why")}>
        {(control) => (
          <TextInput
            {...control}
            maxLength={200}
            value={note}
            disabled={unsure}
            onChange={(event) => {
              setNote(event.target.value);
            }}
          />
        )}
      </Field>
      {question}
      <ActionBar>
        <Button variant="primary" onClick={missing.press(ask)}>
          {copy.signOff}
        </Button>
      </ActionBar>
    </div>
  );
}

function Step({ titleId, ...props }: StepProps & { readonly titleId: string }) {
  const { task } = props;
  const access = useAccess();
  const { state } = task.task;
  if (state === "done") return <Note>{copy.done}</Note>;
  if (state === "sign_off") {
    if (!access.mayCall("POST /api/count-tasks/{id}/sign-off")) return <Note>{copy.waiting}</Note>;
    return <SignOff {...props} titleId={titleId} />;
  }
  if (!access.mayCall("POST /api/count-tasks/{id}/counts")) return null;
  return <Counting key={state} {...props} />;
}

/** What a task counts: its one item, or its class. */
export const whatOf = (task: Task["task"]): string => task.item?.name ?? copy.classItems[task.count_class];

/** A count by name: where, and what is counted there. */
export const headingOf = (task: Task["task"]): string => copy.heading(task.place, whatOf(task));

/** A count's drawer, named for it from the start: it loads, or says it couldn't, inside. */
export function CountTaskPanel({
  id,
  heading,
  panelId,
  onChanged,
  onClose,
}: {
  id: string;
  /** The count's name, as the list or the count just started gives it, until its own is loaded. */
  heading: string;
  panelId: string;
  onChanged: () => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const load = useCallback(() => countsApi.countTask(id), [id]);
  const [loaded, retry, setTask] = useLoad(load);
  const [said, say] = useSaid();
  const current = loaded.state === "loaded" ? loaded.value : null;
  const done = (after: Task, words: (waiting: number) => string) => {
    setTask(after);
    say(words(after.items.filter((item) => item.state !== "settled").length));
    onChanged();
  };
  if (current === null) {
    return (
      <Drawer title={heading} titleId={titleId} onClose={onClose}>
        <div id={panelId}>
          {loaded.state === "failed" ? <PanelFailed onRetry={retry} requestId={loaded.requestId} /> : <PanelLoading />}
        </div>
      </Drawer>
    );
  }
  return (
    <Drawer title={headingOf(current.task)} titleId={titleId} onClose={onClose}>
      <div id={panelId}>
        <Step task={current} titleId={titleId} onDone={done} />
        {current.items.map(
          (item) =>
            item.unknown_labels.length > 0 && (
              <Note key={item.consumable_code}>
                {keptWhole(item.name)}: <WholeWords text={copy.notHeld(item.unknown_labels)} />
              </Note>
            ),
        )}
        {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
      </div>
    </Drawer>
  );
}

// Rows chosen in a table or a list and acted on together, as deleted: a box a row, the head's for every row shown, and
// over them the bar with a button an action (./SelectionBar.tsx). An action reaches those it can, says which in the
// question its panel asks, and is sent row by row, each the API's own change with its own refusal; a row refused stays
// chosen, with why (docs/decisions/0392-rows-deleted-together-totals-and-periods.md).
//
//   const choosing = useChoosing(view.shown, (code) => code.id, [{ ...deletingChosen(nameOf), reaches, send, refusal }]);
//   <ChosenActions choosing={choosing} />
//   <tr><ChooseHead choosing={choosing} />…</tr>
//   <tr><ChooseRow choosing={choosing} row={code} name={code.code} />…</tr>

import { isFocusFree } from "./arrival.ts";
import { VERBS } from "@maneman/brand/action-icons";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "./Button.tsx";
import { CancelButton } from "./CancelButton.tsx";
import { Checkbox } from "./Field.tsx";
import { InlineMessage } from "./InlineMessage.tsx";
import { Popover } from "./Popover.tsx";
import { useRefreshPage } from "./refresh.ts";
import { SelectionBar } from "./SelectionBar.tsx";
import { CHOOSE, ChooseAll } from "./Table.tsx";
import { Toast } from "./Toast.tsx";
import { useHeldReads } from "./useLoad.ts";
import { useOneAtATime } from "./useOneAtATime.ts";
import { useRowSelection, type RowSelection } from "./useRowSelection.ts";
import { deleting, isChanged, tables } from "./words.ts";
import { typeLook } from "./type.ts";
import styles from "./chosen-actions.module.css";

type Answer = { readonly ok: true } | { readonly ok: false; readonly code: string };

/** One thing done to the rows chosen. */
export interface ChosenAction<Row> {
  readonly icon: string;
  /** Destructive for what cannot be undone; danger for what can be put back. */
  readonly tone: "destructive" | "danger";
  /** The button, "Delete", which says how many it reaches beside it. */
  readonly open: string;
  /** The button while the rows are sent: "Deleting…". */
  readonly sending: string;
  /** What its panel asks of the rows it reaches: "Delete TEST1 and TYPO10?" */
  readonly ask: (rows: readonly Row[]) => string;
  /** After: how many it did, and how many it did not. */
  readonly done: (count: number) => string;
  readonly notDone: (count: number) => string;
  readonly reaches: (row: Row) => boolean;
  readonly send: (row: Row) => Promise<Answer>;
  /** Why the API refused a row, in the page's own words. */
  readonly refusal: (code: string) => string;
  /** The rows done, for the page to take off its list or read again. */
  readonly onDone?: (rows: readonly Row[]) => void | Promise<void>;
}

/** Deleting, in the words every list deletes in; `nameOf` is the row as the page names it. */
export const deletingChosen = <Row,>(nameOf: (row: Row) => string) => ({
  icon: VERBS.delete,
  tone: "destructive" as const,
  open: deleting.open,
  sending: deleting.sending,
  ask: (rows: readonly Row[]) => deleting.several(rows.map(nameOf)),
  done: deleting.done,
  notDone: deleting.notDone,
});

/** Rows chosen with boxes, whatever is done with them. */
export interface ChoosingRows<Row> {
  readonly selection: RowSelection;
  readonly chosen: readonly Row[];
  readonly keyOf: (row: Row) => string;
  /** Whether the row can be chosen: one that cannot has no box. */
  readonly may: (row: Row) => boolean;
  /** How many of the rows shown can be chosen. */
  readonly reached: number;
  /** The columns the boxes take before the table's own, for its total row: none where nothing can be done. */
  readonly columns: 0 | 1;
}

export interface Choosing<Row> extends ChoosingRows<Row> {
  readonly actions: readonly ChosenAction<Row>[];
}

/**
 * Rows chosen for what a page does with them together, as printing their labels from a drawer, with no question asked
 * first. `may`: the rows with a box; null draws none. `first`: those chosen as the table opens.
 */
export function useChoosingRows<Row>(
  rows: readonly Row[],
  keyOf: (row: Row) => string,
  may: ((row: Row) => boolean) | null,
  first?: readonly string[],
): ChoosingRows<Row> {
  const reached = may === null ? [] : rows.filter(may).map(keyOf);
  const selection = useRowSelection(reached, first);
  return {
    selection,
    chosen: rows.filter((row) => selection.selected.has(keyOf(row))),
    keyOf,
    may: may ?? (() => false),
    reached: reached.length,
    columns: may === null ? 0 : 1,
  };
}

/** `rows`: those shown, in the order shown. `actions`: those the person may take; with none, no boxes are drawn. */
export function useChoosing<Row>(
  rows: readonly Row[],
  keyOf: (row: Row) => string,
  actions: readonly ChosenAction<Row>[],
): Choosing<Row> {
  const reaches = (row: Row) => actions.some((action) => action.reaches(row));
  return { ...useChoosingRows(rows, keyOf, actions.length === 0 ? null : reaches), actions };
}

/** The head's box, which takes every row shown that can be chosen. */
export function ChooseHead<Row>({ choosing }: { readonly choosing: ChoosingRows<Row> }) {
  const { selection } = choosing;
  if (choosing.columns === 0) return null;
  return (
    <th scope="col" className={CHOOSE}>
      <ChooseAll
        label={tables.chooseAll}
        checked={selection.all}
        disabled={choosing.reached === 0}
        some={selection.selected.size > 0 && !selection.all}
        onChange={selection.toggleAll}
      />
    </th>
  );
}

/** A row's box, read with its name; ticked with Shift held, the run from the last one ticked. */
export function ChooseBox<Row>(props: {
  readonly choosing: ChoosingRows<Row>;
  readonly row: Row;
  readonly name: string;
}) {
  const { choosing, row, name } = props;
  const key = choosing.keyOf(row);
  if (!choosing.may(row)) return null;
  return (
    <Checkbox
      aria-label={tables.choose(name)}
      checked={choosing.selection.selected.has(key)}
      onChange={(event) => {
        choosing.selection.toggle(key, (event.nativeEvent as { shiftKey?: boolean }).shiftKey === true);
      }}
    />
  );
}

/** The same in a table, in a cell of its own, empty for a row that cannot be chosen. */
export function ChooseRow<Row>(props: {
  readonly choosing: ChoosingRows<Row>;
  readonly row: Row;
  readonly name: string;
}) {
  if (props.choosing.columns === 0) return null;
  return (
    <td className={CHOOSE}>
      <ChooseBox {...props} />
    </td>
  );
}

/** The same at the head of a list's line, what the line says beside it. */
export function ChooseLine<Row>(props: {
  readonly choosing: ChoosingRows<Row>;
  readonly row: Row;
  readonly name: string;
  readonly children: ReactNode;
}) {
  const { children, ...box } = props;
  if (box.choosing.columns === 0) return children;
  return (
    <div className={styles.line}>
      <div className={styles.lineBox}>
        <ChooseBox {...box} />
      </div>
      <div className={styles.lineWords}>{children}</div>
    </div>
  );
}

/** Answers that say the API is out of reach: the rows after would each wait for the same, so the run stops. */
const OUT_OF_REACH: ReadonlySet<string> = new Set(["offline", "unconfirmed"]);

/** Each row sent in turn: those done, and the codes of those refused. */
async function sentOneByOne<Row>(rows: readonly Row[], send: (row: Row) => Promise<Answer>) {
  const done: Row[] = [];
  const refused: string[] = [];
  for (const row of rows) {
    const answer = await send(row);
    if (answer.ok) done.push(row);
    else refused.push(answer.code);
    if (!answer.ok && OUT_OF_REACH.has(answer.code)) break;
  }
  return { done, refused };
}

/** What the last run came to: done, said at the window's foot; or some not, said with why while they stay chosen. */
interface Said {
  readonly words: string;
  readonly refused: boolean;
  readonly nth: number;
}

/** What a run came to in words, and why a row was refused: one whose answer never came is counted as neither. */
function outcome<Row>(
  action: ChosenAction<Row>,
  sent: number,
  { done, refused }: { readonly done: readonly Row[]; readonly refused: readonly string[] },
) {
  const unconfirmed = refused.includes("unconfirmed");
  const why = refused.filter((code) => code !== "unconfirmed").map(action.refusal);
  const reason = why.find(isChanged) ?? why[0];
  const left = sent - done.length - (unconfirmed ? 1 : 0);
  const words = [
    ...(done.length > 0 ? [action.done(done.length)] : []),
    ...(left > 0 ? [action.notDone(left)] : []),
    ...(reason === undefined ? [] : [reason]),
    ...(unconfirmed ? [tables.unconfirmed] : []),
  ].join(" ");
  return { words, reason };
}

/**
 * One run at a time, the reads its writes would start held until it is over. The rows done are let go (`drop`); those
 * refused, and those the action does not reach, stay chosen. Where a row had changed or gone meanwhile, or the API went
 * out of reach with some done, the page is read again, and the frame says the run's words above it: the list, read
 * again after the first, may not come either. `busy` is the button of the action running.
 */
export function useChosenRun<Row>(keyOf: (row: Row) => string, drop: (keys: readonly string[]) => void) {
  const [busy, once] = useOneAtATime();
  const [running, setRunning] = useState<string | null>(null);
  const [said, setSaid] = useState<Said | null>(null);
  const refresh = useRefreshPage();
  const holding = useHeldReads();
  const send = async (action: ChosenAction<Row>, rows: readonly Row[]) => {
    setRunning(action.open);
    const { done, refused } = await sentOneByOne(rows, action.send);
    const { words, reason } = outcome(action, rows.length, { done, refused });
    if (reason !== undefined && isChanged(reason)) {
      refresh(words);
      return;
    }
    if (done.length > 0 && refused.some((code) => OUT_OF_REACH.has(code))) {
      refresh(words);
      return;
    }
    await action.onDone?.(done);
    drop(done.map(keyOf));
    setSaid((last) => ({ words, refused: refused.length > 0, nth: (last?.nth ?? 0) + 1 }));
  };
  const run = (action: ChosenAction<Row>, rows: readonly Row[]) => once(() => holding(() => send(action, rows)));
  return { busy: busy ? running : null, said: busy ? null : said, run };
}

/** An action on the rows it reaches: its button, and the question its panel asks before any goes. */
export function ChosenButton<Row>(props: {
  readonly action: ChosenAction<Row>;
  /** Those it reaches. */
  readonly rows: readonly Row[];
  /** The button of the action running, this one or another; null while none is. */
  readonly busy: string | null;
  readonly onSend: () => void;
}) {
  const { action, rows } = props;
  if (rows.length === 0) return null;
  const sending = props.busy === action.open;
  const words = sending ? action.sending : tables.onChosen(action.open, rows.length);
  return (
    <Popover
      look="field"
      align="start"
      icon={action.icon}
      label={words}
      button={words}
      busy={sending}
      settling={props.busy !== null && !sending}
    >
      {(close) => (
        <div className={styles.ask}>
          <p className={typeLook("body", styles.question)}>{action.ask(rows)}</p>
          <div className={styles.answers}>
            <CancelButton onClick={close} />
            <Button
              words
              variant={action.tone === "danger" ? "secondary" : action.tone}
              tone={action.tone === "danger" ? "danger" : undefined}
              settling={props.busy !== null}
              onClick={() => {
                close();
                props.onSend();
              }}
            >
              {action.open}
            </Button>
          </div>
        </div>
      )}
    </Popover>
  );
}

/** What the last run came to: at the window's foot where all went; else here, with why, until none is chosen. */
export function ChosenSaid({ said, count }: { readonly said: Said | null; readonly count: number }) {
  if (said === null) return null;
  if (!said.refused) return <Toast key={said.nth}>{said.words}</Toast>;
  return <Refused key={said.nth} words={said.words} count={count} />;
}

/** Some not done. Where every row was let go before the answer came, it is said at the window's foot instead. */
function Refused({ words, count }: { readonly words: string; readonly count: number }) {
  const [late] = useState(count === 0);
  if (late) return <Toast tone="failed">{words}</Toast>;
  if (count === 0) return null;
  return (
    <InlineMessage tone="error" className={styles.refused}>
      {words}
    </InlineMessage>
  );
}

/**
 * Where the bar over the rows stands. Drawn at all times, above the table and beside its empty state: once the button
 * pressed in the bar goes, alone or with the whole bar, the keyboard is here, a step from the table, rather than at
 * the top of the page. `count`: how many are chosen.
 */
export function ChosenPlace({ count, children }: { readonly count: number; readonly children: ReactNode }) {
  const place = useRef<HTMLDivElement>(null);
  const inside = useRef(false);
  useEffect(() => {
    if (inside.current && isFocusFree()) place.current?.focus({ preventScroll: true });
  }, [count]);
  return (
    <div
      ref={place}
      tabIndex={-1}
      className={styles.place}
      onFocus={() => {
        inside.current = true;
      }}
      onBlur={({ relatedTarget }) => {
        // With nothing else focused, the button may have gone from under the keyboard.
        if (relatedTarget !== null) inside.current = false;
      }}
    >
      {children}
    </div>
  );
}

/** The bar over the table while rows are chosen, and what became of them. */
export function ChosenActions<Row>({ choosing }: { readonly choosing: Choosing<Row> }) {
  const { actions, chosen, selection } = choosing;
  const { busy, said, run } = useChosenRun(choosing.keyOf, selection.drop);
  if (actions.length === 0) return null;
  return (
    <ChosenPlace count={chosen.length}>
      {chosen.length > 0 && (
        <SelectionBar inPanel count={chosen.length} onClear={selection.clear}>
          {actions.map((action) => {
            const rows = chosen.filter(action.reaches);
            return (
              <ChosenButton
                key={action.open}
                action={action}
                rows={rows}
                busy={busy}
                onSend={() => void run(action, rows)}
              />
            );
          })}
        </SelectionBar>
      )}
      <ChosenSaid said={said} count={chosen.length} />
    </ChosenPlace>
  );
}

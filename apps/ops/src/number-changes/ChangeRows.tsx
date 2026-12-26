// The number changes waiting, a row each, approved or declined from the row (./NumberChangesScreen.tsx).

import { VERBS } from "@maneman/brand/action-icons";
import { Button, RowButton } from "@maneman/ui/Button";
import { classes } from "@maneman/ui/classes";
import { Refusal } from "@maneman/ui/Refusal";
import { RowHead } from "@maneman/ui/RowHead";
import {
  ACTIONS,
  CellDetail,
  columnWidth,
  type ColumnWidth,
  givesWay,
  type GivesWay,
  RowActions,
  Table,
  TableScroll,
} from "@maneman/ui/Table";
import { Narrowing, TableEnd } from "@maneman/ui/TableTools";
import { rowId } from "@maneman/ui/target";
import { TextButton } from "@maneman/ui/TextLink";
import { useTableView } from "@maneman/ui/useTableView";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { indiaDate } from "@maneman/web-kit/dates";
import { plainDay } from "@maneman/web-kit/plain-date";
import { type NumberChange } from "../api.ts";
import { numberChanges } from "../content.ts";
import { Left } from "../lib/Left.tsx";
import { phoneWords } from "../lib/phone.ts";
import styles from "./number-changes.module.css";

const copy = numberChanges.queue;

/** The requests' columns by what each holds: the client, the old number and the new, the day asked, the check, and the
 * day to answer by. */
const WIDTHS: readonly (ColumnWidth | undefined)[] = [undefined, "amount", "amount", "amount", undefined, "amount"];

/** As the table narrows: when it was asked beneath the client, the new number beneath the one it leaves, and the days
 * left beneath its check. */
const ASKED = "first";
const TO = "second";
const ANSWER_BY = "third";
const GIVE_WAY: readonly (GivesWay | undefined)[] = [undefined, undefined, TO, ASKED, undefined, ANSWER_BY];
/** A row's kind in its id, as a task's link names it: "change-…". */
export const ROW = "change";
/** A row's check cell, which says why its Approve is off. */
const HELD = "number-check";
/** The row's check: both numbers proven by code, or the new one on another record. */
function checkOf(change: NumberChange): string {
  const held = change.new_number_held_by;
  if (held === null) return copy.checked;
  return held.client ? copy.heldByClient(held.name) : copy.heldShort(held.name);
}

/** An Approve from a row the API refused: whose, and why. */
export interface Refused {
  readonly id: string;
  readonly said: string;
}

interface RowsProps {
  readonly changes: readonly NumberChange[];
  readonly now: Date;
  readonly mayDecide: boolean;
  readonly busy: string | null;
  readonly refused: Refused | null;
  readonly onOpen: (id: string, asking: boolean) => void;
  readonly onConfirm: (change: NumberChange) => void;
}

/**
 * Approve and Decline at a row's end, for those who may decide; an Approve refused is said in its row. Approve is off
 * where the new number is another client's, which the change can't take while they hold it.
 */
function RowDecision({
  change,
  busy,
  refused,
  onOpen,
  onConfirm,
}: Omit<RowsProps, "changes" | "now" | "mayDecide"> & {
  readonly change: NumberChange;
}) {
  const heldByClient = change.new_number_held_by?.client === true;
  return (
    <td className={ACTIONS}>
      <RowActions>
        <Button
          variant="primary"
          size="small"
          inRow
          aria-label={copy.confirmLabel(change.name)}
          aria-describedby={heldByClient ? rowId(HELD, change.id) : undefined}
          busy={busy === change.id}
          settling={busy !== null && busy !== change.id && !heldByClient}
          disabled={heldByClient}
          onClick={() => {
            onConfirm(change);
          }}
        >
          {copy.confirm}
        </Button>
        <RowButton
          icon={VERBS.decline}
          aria-label={copy.rejectLabel(change.name)}
          disabled={busy !== null}
          onClick={() => {
            onOpen(change.id, true);
          }}
        >
          {copy.reject}
        </RowButton>
      </RowActions>
      {refused?.id === change.id && <Refusal className={styles.rowRefusal} said={refused.said} />}
    </td>
  );
}

/** The changes waiting, a row each: whose, from which number to which, when, its check, and its decision. */
function ChangeRows({ changes, now, mayDecide, busy, refused, onOpen, onConfirm }: RowsProps) {
  return (
    <TableScroll labelledBy="number-changes">
      <Table>
        <thead>
          <tr>
            {copy.columns.map((column, at) => (
              <th key={column} scope="col" className={classes(columnWidth(WIDTHS[at]), givesWay(GIVE_WAY[at]))}>
                {column}
              </th>
            ))}
            {mayDecide && (
              <th scope="col" className={columnWidth("fit")}>
                <VisuallyHidden>{copy.actions}</VisuallyHidden>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {changes.map((change) => (
            <tr key={change.id} id={rowId(ROW, change.id)} tabIndex={-1}>
              <RowHead>
                <TextButton
                  compact
                  aria-label={copy.openLabel(change.name)}
                  onClick={() => {
                    onOpen(change.id, false);
                  }}
                >
                  {change.name}
                </TextButton>
                <CellDetail once={ASKED} name={copy.columns[3]}>
                  {plainDay(indiaDate(change.requested_at))}
                </CellDetail>
              </RowHead>
              <td className={styles.number}>
                {phoneWords(change.old_mobile)}
                <CellDetail once={TO} name={copy.columns[2]}>
                  <span className={styles.number}>{phoneWords(change.new_mobile)}</span>
                </CellDetail>
              </td>
              <td className={classes(styles.number, givesWay(TO))}>{phoneWords(change.new_mobile)}</td>
              <td className={givesWay(ASKED)}>{plainDay(indiaDate(change.requested_at))}</td>
              <td>
                <span id={rowId(HELD, change.id)}>{checkOf(change)}</span>
                <CellDetail once={ANSWER_BY} name={copy.columns[5]}>
                  <Left due={change.due} now={now} beneath />
                </CellDetail>
              </td>
              <td className={givesWay(ANSWER_BY)}>
                <Left due={change.due} now={now} />
              </td>
              {mayDecide && (
                <RowDecision change={change} busy={busy} refused={refused} onOpen={onOpen} onConfirm={onConfirm} />
              )}
            </tr>
          ))}
        </tbody>
      </Table>
    </TableScroll>
  );
}

/** Those rows, narrowed to when they were asked. */
export function Changes(props: RowsProps) {
  // Every row is drawn, however many: a task's link names one of them.
  const view = useTableView(
    props.changes,
    [{ label: copy.columns[3], day: (change) => indiaDate(change.requested_at) }],
    { page: Infinity },
  );
  return (
    <>
      <Narrowing view={view} label={copy.narrow} />
      <ChangeRows {...props} changes={view.shown} />
      <TableEnd view={view} />
    </>
  );
}
